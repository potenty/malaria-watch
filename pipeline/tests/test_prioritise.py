"""Tests for surveillance gap prioritisation.

The properties guarded here are the ones that would silently invert the
product's meaning if they broke: that absent data raises priority rather than
lowering it, and that an unwired component cannot perturb the ranking.
"""

from __future__ import annotations

import pandas as pd
import pytest

from malariawatch import prioritise


def components(**overrides) -> pd.Series:
    base = {
        "region_id": "X.a",
        "gene": "pfhrp2",
        "gap_type": prioritise.GAP_BOTH_STREAMS,
        "uncertainty": 0.2,
        "uncertainty_basis": "ci",
        "signal": 0.3,
        "signal_basis": "p",
        "evidence_deficit": 0.4,
        "evidence_deficit_basis": "n",
        "staleness": 0.5,
        "staleness_basis": "year",
        "neighbourhood": 0.1,
        "neighbourhood_basis": "nb",
        "callability_deficit": 0.0,
        "callability_deficit_basis": "call",
        "burden": None,
        "burden_basis": "not wired",
    }
    base.update(overrides)
    return pd.Series(base)


# --- gap typology ---------------------------------------------------------

def test_gap_type_distinguishes_the_two_one_sided_cases():
    """The 24-of-97 overlap finding is categorical, not an emergent score."""
    assert (
        prioritise.classify_gap_type(has_survey=False, has_genomic=True)
        == prioritise.GAP_GENOMIC_ONLY
    )
    assert (
        prioritise.classify_gap_type(has_survey=True, has_genomic=False)
        == prioritise.GAP_SURVEY_ONLY
    )
    assert (
        prioritise.classify_gap_type(has_survey=True, has_genomic=True)
        == prioritise.GAP_BOTH_STREAMS
    )
    assert (
        prioritise.classify_gap_type(has_survey=False, has_genomic=False)
        == prioritise.GAP_NO_EVIDENCE
    )


def test_every_gap_type_has_a_label_and_an_explanation():
    for gap_type in (
        prioritise.GAP_BOTH_STREAMS,
        prioritise.GAP_GENOMIC_ONLY,
        prioritise.GAP_SURVEY_ONLY,
        prioritise.GAP_NO_EVIDENCE,
    ):
        assert prioritise.GAP_TYPE_LABELS[gap_type]
        assert len(prioritise.GAP_TYPE_EXPLANATIONS[gap_type]) > 40


def test_one_sided_gaps_are_explained_as_distinct_situations():
    genomic = prioritise.GAP_TYPE_EXPLANATIONS[prioritise.GAP_GENOMIC_ONLY]
    survey = prioritise.GAP_TYPE_EXPLANATIONS[prioritise.GAP_SURVEY_ONLY]
    assert genomic != survey
    assert "sequenced" in genomic
    assert "no genomic surveillance" in survey


# --- the burden component is pluggable ------------------------------------

def test_burden_defaults_to_zero_weight():
    assert prioritise.COMPONENTS_BY_KEY["burden"].default_weight == 0.0
    assert prioritise.Weights.default().values["burden"] == 0.0


def test_burden_is_marked_unavailable_until_wired():
    assert prioritise.COMPONENTS_BY_KEY["burden"].available is False


def test_weighting_an_unavailable_component_changes_nothing():
    """Wiring the rasters later must need no rework, and must not silently
    rescale scores before the data exist."""
    row = components()
    without = prioritise.score(row, prioritise.Weights.default())
    with_weight = prioritise.score(
        row, prioritise.Weights.default().with_overrides({"burden": 0.5})
    )
    assert without["priority_score"] == with_weight["priority_score"]
    assert without["effective_weight_total"] == with_weight["effective_weight_total"]


def test_unavailable_component_is_reported_but_contributes_nothing():
    scored = prioritise.score(components(), prioritise.Weights.default())
    burden = next(c for c in scored["components"] if c["key"] == "burden")
    assert burden["available"] is False
    assert burden["value"] is None
    assert burden["contribution"] is None


def test_burden_participates_once_a_value_is_present():
    """The plug-in path works: supplying a value makes the component live."""
    row = components(burden=1.0)
    scored = prioritise.score(
        row, prioritise.Weights.default().with_overrides({"burden": 1.0})
    )
    burden = next(c for c in scored["components"] if c["key"] == "burden")
    assert burden["available"] is True
    assert burden["contribution"] == pytest.approx(1.0)
    baseline = prioritise.score(components(), prioritise.Weights.default())
    assert scored["priority_score"] > baseline["priority_score"]


# --- scoring behaviour ----------------------------------------------------

def test_score_is_a_weighted_mean_over_available_components():
    scored = prioritise.score(components(), prioritise.Weights.default())
    expected = (
        0.25 * 0.2 + 0.25 * 0.3 + 0.2 * 0.4 + 0.15 * 0.5 + 0.1 * 0.1 + 0.05 * 0.0
    ) / 1.0
    assert scored["priority_score"] == pytest.approx(expected, abs=1e-4)
    assert 0.0 <= scored["priority_score"] <= 1.0


def test_weights_renormalise_so_scores_stay_comparable():
    row = components()
    zeroed = prioritise.Weights.default().with_overrides(
        {"uncertainty": 0, "evidence_deficit": 0, "staleness": 0,
         "neighbourhood": 0, "callability_deficit": 0, "signal": 1}
    )
    scored = prioritise.score(row, zeroed)
    assert scored["priority_score"] == pytest.approx(row["signal"])
    assert scored["effective_weight_total"] == pytest.approx(1.0)


def test_all_zero_weights_do_not_divide_by_zero():
    zeroed = prioritise.Weights.default().with_overrides(
        {c.key: 0 for c in prioritise.COMPONENTS}
    )
    assert prioritise.score(components(), zeroed)["priority_score"] == 0.0


def test_negative_weights_are_rejected():
    weights = prioritise.Weights.default().with_overrides({"signal": -5})
    assert weights.values["signal"] == 0.0


# --- absence of data must raise priority, never lower it -------------------

def test_no_evidence_scores_higher_than_abundant_reassuring_evidence():
    """The central inversion risk: a blank region must not outrank as 'safe'."""
    blank = components(
        gap_type=prioritise.GAP_NO_EVIDENCE,
        uncertainty=1.0,
        signal=0.0,
        evidence_deficit=prioritise.decision_deficit(None),
        staleness=prioritise.staleness_score(None),
        neighbourhood=0.0,
        callability_deficit=0.0,
    )
    well_surveyed = components(
        uncertainty=0.05,
        signal=0.01,
        evidence_deficit=prioritise.decision_deficit(0.01),
        staleness=prioritise.staleness_score(2025),
        neighbourhood=0.0,
        callability_deficit=0.0,
    )
    blank_score = prioritise.score(blank, prioritise.Weights.default())
    surveyed_score = prioritise.score(well_surveyed, prioritise.Weights.default())
    assert blank_score["priority_score"] > surveyed_score["priority_score"]


def test_decision_deficit_is_maximal_with_no_estimate():
    """No usable estimate means the threshold question is wholly unresolved."""
    assert prioritise.decision_deficit(None) == 1.0
    assert prioritise.decision_deficit(float("nan")) == 1.0


def test_decision_deficit_resolves_in_either_direction():
    """DRpower's 0.95 cutoff, applied symmetrically, anchors 'resolved'."""
    assert prioritise.decision_deficit(0.95) == pytest.approx(0.0)
    assert prioritise.decision_deficit(0.99) == pytest.approx(0.0)
    assert prioritise.decision_deficit(0.05) == pytest.approx(0.0)
    assert prioritise.decision_deficit(0.001) == pytest.approx(0.0)


def test_decision_deficit_peaks_at_maximal_ambiguity():
    assert prioritise.decision_deficit(0.5) == pytest.approx(1.0)
    assert prioritise.decision_deficit(0.5) > prioritise.decision_deficit(0.8)
    assert prioritise.decision_deficit(0.8) > prioritise.decision_deficit(0.93)


def test_decision_deficit_is_symmetric_about_one_half():
    for offset in (0.1, 0.2, 0.35):
        assert prioritise.decision_deficit(0.5 + offset) == pytest.approx(
            prioritise.decision_deficit(0.5 - offset)
        )


def test_a_confident_low_call_is_not_a_surveillance_gap():
    """Resolved-below must score zero deficit: the question has been answered."""
    assert prioritise.decision_deficit(0.02) == 0.0


def test_staleness_reuses_the_likelihood_half_life():
    """One decay constant governs evidence ageing in both roles."""
    from malariawatch import config, estimate

    year = config.REFERENCE_YEAR - config.RECENCY_HALF_LIFE_YEARS
    assert prioritise.staleness_score(year) == pytest.approx(0.5)
    # Exactly the complement of the weight applied inside the likelihood.
    for year in (1996, 2005, 2013, 2024):
        assert prioritise.staleness_score(year) == pytest.approx(
            1.0 - estimate.recency_weight(year)
        )


def test_staleness_is_bounded_and_monotone():
    assert prioritise.staleness_score(None) == 1.0
    assert prioritise.staleness_score(2026) == pytest.approx(0.0)
    assert 0.0 < prioritise.staleness_score(2013) < 1.0
    assert prioritise.staleness_score(1996) > prioritise.staleness_score(2024)


def test_sample_size_anchor_is_the_current_who_figure_not_the_withdrawn_one():
    """370 was withdrawn after numerical errors; the second edition says 300."""
    assert prioritise.WHO_DOMAIN_SAMPLE_SIZE == 300.0
    assert prioritise.WHO_SITES_PER_DOMAIN * prioritise.WHO_CASES_PER_SITE == 300


# --- explainability -------------------------------------------------------

def test_every_component_carries_a_formula_and_a_rationale():
    for spec in prioritise.COMPONENTS:
        assert spec.formula
        assert len(spec.rationale) > 30


def test_scored_components_carry_the_basis_that_produced_them():
    scored = prioritise.score(components(), prioritise.Weights.default())
    for contribution in scored["components"]:
        assert "basis" in contribution
        assert contribution["formula"]


def test_rationale_names_the_gap_type_and_the_top_drivers():
    row = components(gap_type=prioritise.GAP_GENOMIC_ONLY)
    scored = prioritise.score(row, prioritise.Weights.default())
    text = prioritise.rationale(row, scored)
    assert "sequenced" in text
    assert "Ranked primarily on" in text


def test_burden_rationale_names_the_correct_age_band():
    """PfPR 2-10 is a parasite rate in children aged 2-10, not under-5 mortality."""
    spec = prioritise.COMPONENTS_BY_KEY["burden"]
    assert "2–10" in spec.formula
    assert "mortality" not in spec.formula.lower()
    assert "under-5" not in spec.label.lower()
