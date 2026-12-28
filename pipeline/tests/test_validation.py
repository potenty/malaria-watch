"""Tests for the retrospective validation machinery.

These check the integrity of the experiment itself — that it cannot credit a
strategy with data that does not exist, that revealed observations come from
real held-out results, and that the holdout always leaves something to reveal.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from malariawatch import config, sampling, validation


def surveys_frame() -> pd.DataFrame:
    """Two regions: one with three surveys, one with a single survey."""
    rows = []
    for index, (region, n, k, year) in enumerate(
        [
            ("AAA.one", 100, 20, 2015),
            ("AAA.one", 120, 30, 2018),
            ("AAA.one", 80, 10, 2012),
            ("BBB.two", 60, 1, 2016),
        ]
    ):
        rows.append(
            {
                "survey_id": f"S{index}",
                "gene": "pfhrp2",
                "region_id": region,
                "n_tested": n,
                "n_deleted": k,
                "year_end": year,
                "site_name": f"site-{index}",
                "include_in_prevalence": True,
            }
        )
    return pd.DataFrame(rows)


def regions_frame() -> pd.DataFrame:
    return pd.DataFrame(
        [
            {"region_id": "AAA.one", "country": "Aland", "admin1": "One"},
            {"region_id": "BBB.two", "country": "Bland", "admin1": "Two"},
        ]
    )


# --- candidate universe ----------------------------------------------------

def test_universe_requires_enough_surveys_to_hold_one_out():
    universe = validation.build_universe(surveys_frame(), regions_frame())
    assert [r.region_id for r in universe] == ["AAA.one"]


def test_universe_excludes_surveys_below_the_minimum_size():
    frame = surveys_frame()
    frame.loc[frame.index[0], "n_tested"] = config.MIN_SURVEY_N - 1
    universe = validation.build_universe(frame, regions_frame())
    # Only two surveys now clear the size floor, so the region still qualifies.
    assert len(universe) == 1
    assert len(universe[0]) == 2


def test_universe_excludes_bias_excluded_surveys():
    frame = surveys_frame()
    frame["include_in_prevalence"] = False
    assert validation.build_universe(frame, regions_frame()) == []


# --- holdout split ---------------------------------------------------------

@pytest.mark.parametrize("seed", range(25))
def test_split_always_leaves_something_known_and_something_hidden(seed):
    universe = validation.build_universe(surveys_frame(), regions_frame())
    region = universe[0]
    known, hidden = validation.split_surveys(
        region, np.random.default_rng(seed)
    )
    assert known and hidden
    assert sorted(known + hidden) == list(range(len(region)))
    assert not set(known) & set(hidden)


def test_split_is_reproducible_from_its_seed():
    universe = validation.build_universe(surveys_frame(), regions_frame())
    region = universe[0]
    first = validation.split_surveys(region, np.random.default_rng(7))
    second = validation.split_surveys(region, np.random.default_rng(7))
    assert first == second


# --- revealing held-out data ----------------------------------------------

def test_reveal_never_returns_more_deletions_than_were_hidden():
    rng = np.random.default_rng(0)
    for _ in range(200):
        found = validation.reveal(5.0, 50.0, 50, rng)
        assert 0 <= found <= 5


def test_reveal_cannot_exceed_the_hidden_sample_size():
    rng = np.random.default_rng(1)
    # Asking for more than exists returns at most what exists.
    found = validation.reveal(10.0, 20.0, 500, rng)
    assert found <= 10


def test_revealing_everything_returns_exactly_the_hidden_deletions():
    rng = np.random.default_rng(2)
    assert validation.reveal(7.0, 30.0, 30, rng) == 7.0


def test_reveal_with_no_allocation_returns_nothing():
    rng = np.random.default_rng(3)
    assert validation.reveal(7.0, 30.0, 0, rng) == 0.0


def test_reveal_is_hypergeometric_in_expectation():
    """Expected deletions = m * (k_hidden / n_hidden), as sampling without
    replacement from a finite bag of real results requires."""
    rng = np.random.default_rng(4)
    draws = [validation.reveal(20.0, 100.0, 25, rng) for _ in range(4000)]
    assert np.mean(draws) == pytest.approx(25 * 0.2, rel=0.05)


# --- allocation caps -------------------------------------------------------

def test_per_region_caps_prevent_crediting_nonexistent_data():
    """The core integrity property: a strategy cannot be rewarded for sampling
    more held-out data than a region actually has."""
    candidates = [
        sampling.Candidate(
            region_id=f"R{i}",
            country="C",
            admin1=f"A{i}",
            alpha=1.0,
            beta=19.0,
            n_existing=10,
            n_genomic_samples=0,
            priority_score=0.5,
            gap_type="both_streams",
            posterior_mean=0.05,
            p_above_threshold=0.5,
        )
        for i in range(6)
    ]
    caps = {f"R{i}": 30 for i in range(6)}
    for strategy in (
        "adaptive",
        "random",
        "prevalence_proportional",
        "coverage_based",
        "uniform",
    ):
        allocation = sampling.allocate(
            candidates, 6000, strategy=strategy, region_caps=caps
        )
        assert allocation
        for region_id, allocated in allocation.items():
            assert allocated <= caps[region_id], (strategy, region_id, allocated)


def test_a_zero_cap_region_receives_nothing():
    candidates = [
        sampling.Candidate(
            region_id=rid,
            country="C",
            admin1=rid,
            alpha=1.0,
            beta=19.0,
            n_existing=10,
            n_genomic_samples=0,
            priority_score=0.5,
            gap_type="both_streams",
            posterior_mean=0.05,
            p_above_threshold=0.5,
        )
        for rid in ("open", "closed")
    ]
    allocation = sampling.allocate(
        candidates, 600, strategy="uniform", region_caps={"open": 300, "closed": 0}
    )
    assert allocation.get("closed", 0) == 0


# --- ground truth ----------------------------------------------------------

def test_ground_truth_uses_every_survey_in_the_region():
    universe = validation.build_universe(surveys_frame(), regions_frame())
    truth = validation.ground_truth(universe)
    row = truth["AAA.one"]
    # 60 deletions of 300 tests is far above 5%, whatever the discounting.
    assert row["above_threshold"] is True
    assert 0.0 < float(row["posterior_mean"]) < 1.0
    assert row["n_total"] == 300.0


def test_ground_truth_marks_whether_the_full_data_resolves_the_question():
    universe = validation.build_universe(surveys_frame(), regions_frame())
    truth = validation.ground_truth(universe)
    assert isinstance(truth["AAA.one"]["resolved_at_95"], bool)


# --- replicate integrity ---------------------------------------------------

def test_replicate_scores_every_strategy_on_the_same_split():
    universe = validation.build_universe(surveys_frame(), regions_frame())
    truth = validation.ground_truth(universe)
    rows = validation.run_replicate(universe, truth, seed=0, budget=300)
    assert len(rows) == len(validation.STRATEGIES)
    assert {row["strategy"] for row in rows} == {
        name for name, _ in validation.STRATEGIES
    }
    for row in rows:
        assert 0.0 <= row["decision_error_rate"] <= 1.0
        assert row["samples_allocated"] <= 300


def test_replicate_is_reproducible_from_its_seed():
    universe = validation.build_universe(surveys_frame(), regions_frame())
    truth = validation.ground_truth(universe)
    first = validation.run_replicate(universe, truth, seed=11, budget=300)
    second = validation.run_replicate(universe, truth, seed=11, budget=300)
    assert first == second


def test_scoring_subset_restricts_scoring_but_not_allocation():
    universe = validation.build_universe(surveys_frame(), regions_frame())
    truth = validation.ground_truth(universe)
    rows = validation.run_replicate(
        universe, truth, seed=0, budget=300, score_subset=set()
    )
    # An empty scoring subset scores nothing, but allocation still happened.
    assert all(row["decision_error_rate"] == 0.0 for row in rows)


# --- bootstrap -------------------------------------------------------------

def test_bootstrap_detects_a_real_difference():
    rng = np.random.default_rng(0)
    worse = rng.normal(0.20, 0.02, 200)
    better = rng.normal(0.10, 0.02, 200)
    result = validation.paired_bootstrap(better, worse)
    assert result["mean"] > 0
    assert result["favours_a"] is True


def test_bootstrap_reports_no_difference_when_there_is_none():
    rng = np.random.default_rng(1)
    values = rng.normal(0.15, 0.02, 200)
    result = validation.paired_bootstrap(values, values.copy())
    assert result["mean"] == pytest.approx(0.0)
    assert result["favours_a"] is False


def test_bootstrap_ci_brackets_the_point_estimate():
    rng = np.random.default_rng(2)
    a = rng.normal(0.10, 0.03, 200)
    b = rng.normal(0.14, 0.03, 200)
    result = validation.paired_bootstrap(a, b)
    assert result["ci_lower"] <= result["mean"] <= result["ci_upper"]


# --- pre-registered parameters are what the document says ------------------

def test_preregistered_parameters_are_unchanged():
    """A guard against quietly retuning the experiment after seeing results."""
    assert validation.N_SEEDS == 200
    assert validation.BUDGET_GRID == (300, 900, 1500, 3000)
    assert validation.PRIMARY_BUDGET == 900
    assert validation.HOLDOUT_FRACTION == 0.5
    assert validation.MIN_SURVEYS_PER_REGION == 2
    assert validation.BOOTSTRAP_RESAMPLES == 10_000
    assert len(validation.STRATEGIES) == 7


def test_replicate_is_reproducible_across_processes():
    """Guards a bug that silently changed the headline result.

    The reveal RNG was once keyed by `hash(strategy_name)`. Python randomises
    string hashing per process, so re-running the experiment produced different
    held-out draws and selected a different default objective. The stream must
    be keyed by a fixed index instead.
    """
    import subprocess
    import sys

    script = (
        "import pandas as pd;"
        "from malariawatch import validation as V;"
        "s=pd.read_parquet('../data/processed/surveys.parquet');"
        "r=pd.read_parquet('../data/processed/regions.parquet');"
        "u=V.build_universe(s,r);t=V.ground_truth(u);"
        "rows=V.run_replicate(u,t,3,900);"
        "print(round(sum(x['decision_error_rate'] for x in rows),10))"
    )
    outputs = set()
    for hash_seed in ("0", "1", "random"):
        result = subprocess.run(
            [sys.executable, "-c", script],
            capture_output=True,
            text=True,
            env={"PYTHONHASHSEED": hash_seed, "PATH": "/usr/bin:/bin"},
        )
        assert result.returncode == 0, result.stderr
        outputs.add(result.stdout.strip())
    assert len(outputs) == 1, f"not reproducible across hash seeds: {outputs}"


def test_strategy_index_is_stable_and_complete():
    assert set(validation.STRATEGY_INDEX) == {n for n, _ in validation.STRATEGIES}
    assert sorted(validation.STRATEGY_INDEX.values()) == list(
        range(len(validation.STRATEGIES))
    )
