"""Tests for the non-negotiable analytic rules in CLAUDE.md.

These exist to make the integrity rules fail loudly rather than silently, which
is the whole point of the project: the failure mode being guarded against is a
pipeline that quietly turns missing data into reassuring numbers.
"""

from __future__ import annotations

import math

import pandas as pd
import pytest

from malariawatch import config, estimate, vocab


# --- Rule 4: unknown genotype calls are never intact genes ---------------

def test_uncallable_is_not_callable():
    assert vocab.is_callable("nodel")
    assert vocab.is_callable("del")
    assert not vocab.is_callable("uncallable")


def test_callable_calls_exclude_uncallable():
    assert vocab.CALL_UNCALLABLE not in vocab.CALLABLE_CALLS


def test_pf7_aggregate_excludes_uncallable_from_denominator():
    from malariawatch.ingest import _aggregate_pf7

    slim = pd.DataFrame(
        {
            "region_id": ["X.a"] * 4,
            "year": pd.array([2015, 2015, 2016, 2016], dtype="Int64"),
            "study": ["s1", "s1", "s2", "s2"],
            "pct_callable": [80.0, 80.0, 70.0, 70.0],
            "pfhrp2_call": ["nodel", "del", "uncallable", "uncallable"],
            "pfhrp3_call": ["nodel", "nodel", "nodel", "uncallable"],
            "dual_call": ["nodel", "nodel", "nodel", "nodel"],
        }
    )
    agg = _aggregate_pf7(slim).set_index("gene")

    pfhrp2 = agg.loc["pfhrp2"]
    assert pfhrp2["n_samples"] == 4
    # Two uncallable samples must not inflate the denominator.
    assert pfhrp2["n_callable"] == 2
    assert pfhrp2["n_uncallable"] == 2
    assert pfhrp2["n_nodel"] == 1
    assert pfhrp2["callability_rate"] == pytest.approx(0.5)


# --- Rule 5: no-data is never low-risk -----------------------------------

def test_no_evidence_is_insufficient_not_low_risk():
    assert estimate.classify_evidence(0.0, 1.0, 0.0) == vocab.EVIDENCE_INSUFFICIENT
    assert vocab.EVIDENCE_INSUFFICIENT in vocab.EVIDENCE_OFF_RAMP


def test_sparse_evidence_with_a_detection_is_detection_only():
    assert estimate.classify_evidence(3.0, 0.9, 2.0) == vocab.EVIDENCE_DETECTION_ONLY
    assert vocab.EVIDENCE_DETECTION_ONLY in vocab.EVIDENCE_OFF_RAMP


def test_evidence_class_requires_both_sample_size_and_precision():
    # Large n but a wide interval is not "sufficient".
    assert estimate.classify_evidence(200.0, 0.4, 20.0) == vocab.EVIDENCE_LIMITED
    assert estimate.classify_evidence(200.0, 0.05, 20.0) == vocab.EVIDENCE_SUFFICIENT


# --- Beta-Binomial estimation --------------------------------------------

def test_single_case_report_does_not_yield_a_point_estimate_of_one():
    """An n=1, k=1 case report must not read as 100% prevalence."""
    post = estimate.beta_posterior(k=1, n=1)
    assert post.mean < 0.9
    assert post.ci_lower < 0.2  # interval must remain genuinely wide
    assert post.ci_width > 0.5


def test_posterior_mean_matches_closed_form():
    post = estimate.beta_posterior(k=5, n=20)
    expected = (config.PRIOR_ALPHA + 5) / (config.PRIOR_ALPHA + config.PRIOR_BETA + 20)
    assert post.mean == pytest.approx(expected)


def test_credible_interval_contains_the_mean_and_narrows_with_n():
    small = estimate.beta_posterior(k=5, n=20)
    large = estimate.beta_posterior(k=50, n=200)
    assert small.ci_lower < small.mean < small.ci_upper
    assert large.ci_width < small.ci_width


def test_probability_above_threshold_is_monotone_in_observed_frequency():
    low = estimate.beta_posterior(k=1, n=100)
    high = estimate.beta_posterior(k=30, n=100)
    assert low.p_above_threshold < high.p_above_threshold
    assert high.p_above_threshold > 0.99


# --- Cluster adjustment ---------------------------------------------------

def test_design_effect_is_one_for_a_single_site():
    assert estimate.design_effect(1) == 1.0
    assert estimate.design_effect(0) == 1.0


def test_design_effect_grows_with_cluster_count():
    assert estimate.design_effect(5) == pytest.approx(1 + 4 * config.ICC)
    assert estimate.design_effect(10) > estimate.design_effect(5)


def test_clustering_widens_the_interval():
    """Pooling sites as independent trials must not overstate precision."""
    independent = estimate.beta_posterior(k=20, n=200)
    clustered = estimate.beta_posterior(
        k=20 / estimate.design_effect(10), n=200 / estimate.design_effect(10)
    )
    assert clustered.ci_width > independent.ci_width


# --- Recency discounting --------------------------------------------------

def test_recency_weight_halves_at_one_half_life():
    w = estimate.recency_weight(
        config.REFERENCE_YEAR - config.RECENCY_HALF_LIFE_YEARS
    )
    assert w == pytest.approx(0.5)


def test_recency_weight_is_one_for_the_current_year_and_decays():
    assert estimate.recency_weight(config.REFERENCE_YEAR) == pytest.approx(1.0)
    assert estimate.recency_weight(1996) < estimate.recency_weight(2024)
    assert 0.0 < estimate.recency_weight(1996) < 0.2


def test_unknown_year_is_not_silently_discarded():
    assert estimate.recency_weight(None) == 1.0
    assert estimate.recency_weight(float("nan")) == 1.0


def test_old_evidence_widens_the_interval_relative_to_recent():
    """Equal counts, different vintages: the older must be less certain."""

    def frame(year: int) -> pd.DataFrame:
        return pd.DataFrame(
            {
                "n_tested": [100],
                "n_deleted": [10],
                "year_end": [year],
                "site_name": ["site-a"],
                "include_in_prevalence": [True],
            }
        )

    recent = estimate.estimate_region_gene(frame(2024))
    old = estimate.estimate_region_gene(frame(1996))
    assert old["ci_width"] > recent["ci_width"]
    assert old["n_effective"] < recent["n_effective"]
    # The undiscounted view must still be available for comparison.
    assert old["posterior_mean_undiscounted"] == pytest.approx(
        recent["posterior_mean_undiscounted"]
    )


def test_recency_discount_never_erases_a_confirmed_detection():
    """Rule 8: discounting weakens an estimate, it does not delete a finding."""
    old = estimate.estimate_region_gene(
        pd.DataFrame(
            {
                "n_tested": [40],
                "n_deleted": [12],
                "year_end": [1996],
                "site_name": ["site-a"],
                "include_in_prevalence": [True],
            }
        )
    )
    assert old["k"] == 12  # the observed detections survive intact
    assert old["observed_frequency"] == pytest.approx(0.3)
    assert old["posterior_mean"] > 0


# --- Ascertainment bias ---------------------------------------------------

def test_discordant_only_is_excluded_from_prevalence():
    bias = vocab.classify_ascertainment("Discordant only.", None)
    assert bias == vocab.BIAS_DISCORDANT_ONLY
    assert not vocab.includes_in_prevalence(bias)
    assert "upward-biased" in vocab.exclusion_reason(bias)


def test_traveller_origin_is_excluded_from_prevalence():
    bias = vocab.classify_ascertainment(
        "All samples.", "Samples taken from travellers returning from Nigeria."
    )
    assert bias == vocab.BIAS_TRAVELLER_ORIGIN
    assert not vocab.includes_in_prevalence(bias)


def test_representative_sampling_is_included():
    bias = vocab.classify_ascertainment("All samples.", None)
    assert bias == vocab.BIAS_REPRESENTATIVE
    assert vocab.includes_in_prevalence(bias)
    assert vocab.exclusion_reason(bias) is None


def test_blank_ascertainment_is_unknown_but_usable():
    """Most MTM rows leave the field blank; they are flagged, not discarded."""
    bias = vocab.classify_ascertainment(None, None)
    assert bias == vocab.BIAS_UNKNOWN
    assert vocab.includes_in_prevalence(bias)


def test_pf7_rdt_frame_is_excluded_from_prevalence():
    assert not vocab.includes_in_prevalence(vocab.BIAS_RDT_POSITIVE_FRAME)
    assert "lower bound" in vocab.exclusion_reason(vocab.BIAS_RDT_POSITIVE_FRAME)


def test_nan_cells_do_not_crash_classification():
    assert vocab.classify_ascertainment(float("nan"), float("nan")) == vocab.BIAS_UNKNOWN


# --- Excluded-only regions keep their detections --------------------------

def test_region_with_only_biased_surveys_yields_no_prevalence():
    result = estimate.estimate_region_gene(
        pd.DataFrame(
            {
                "n_tested": [50],
                "n_deleted": [25],
                "year_end": [2018],
                "site_name": ["site-a"],
                "include_in_prevalence": [False],
            }
        )
    )
    assert result["posterior_mean"] is None
    assert result["evidence_class"] == vocab.EVIDENCE_DETECTION_ONLY
    assert result["excluded_surveys"] == 1
