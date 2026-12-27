"""Tests for the adaptive sampling engine.

The expectations here are exact under the Beta-Binomial predictive
distribution, so they are checked against closed-form identities and against
independent Monte Carlo rather than against remembered numbers.
"""

from __future__ import annotations

import numpy as np
import pytest
from scipy import stats

from malariawatch import config, sampling


def candidates(n: int = 12) -> list[sampling.Candidate]:
    return [
        sampling.Candidate(
            region_id=f"R{i}",
            country="Country",
            admin1=f"Admin{i}",
            alpha=0.5 + (i % 5),
            beta=0.5 + ((i * 7) % 40),
            n_existing=float(i * 3),
            n_genomic_samples=i * 10,
            priority_score=0.5,
            gap_type="both_streams",
            posterior_mean=0.1,
            p_above_threshold=0.5,
        )
        for i in range(n)
    ]


# --- exactness of the predictive machinery --------------------------------

def test_predictive_distribution_is_a_proper_pmf():
    for m in (1, 5, 30):
        pmf = sampling._predictive_probabilities(2.0, 18.0, m)
        assert len(pmf) == m + 1
        assert pmf.sum() == pytest.approx(1.0)
        assert (pmf >= 0).all()


def test_predictive_mean_matches_the_beta_binomial_identity():
    """E[k] = m * alpha / (alpha + beta)."""
    alpha, beta, m = 3.0, 17.0, 30
    pmf = sampling._predictive_probabilities(alpha, beta, m)
    expected = float(np.sum(pmf * np.arange(m + 1)))
    assert expected == pytest.approx(m * alpha / (alpha + beta))


def test_threshold_probability_matches_scipy():
    for alpha, beta in ((2.0, 18.0), (0.5, 0.5), (50.0, 300.0), (1.0, 1.0)):
        assert float(sampling.prob_above_threshold(alpha, beta)) == pytest.approx(
            float(stats.beta(alpha, beta).sf(config.PREVALENCE_THRESHOLD)), abs=1e-12
        )


def test_beta_variance_matches_the_closed_form():
    alpha, beta = 4.0, 21.0
    assert sampling.beta_variance(alpha, beta) == pytest.approx(
        float(stats.beta(alpha, beta).var())
    )


def test_ci_width_with_no_samples_matches_the_current_posterior():
    alpha, beta = 2.0, 18.0
    dist = stats.beta(alpha, beta)
    assert sampling.expected_ci_width(alpha, beta, 0) == pytest.approx(
        float(dist.ppf(0.975) - dist.ppf(0.025))
    )


@pytest.mark.parametrize("objective", ["variance", "entropy", "decision"])
def test_expected_gain_matches_monte_carlo(objective):
    """Closed form must agree with sampling from the predictive distribution."""
    alpha, beta, m = 2.0, 18.0, 30
    exact = sampling.expected_information_gain(alpha, beta, m, objective)

    rng = np.random.default_rng(12345)
    theta = stats.beta(alpha, beta).rvs(40_000, random_state=rng)
    k = rng.binomial(m, theta)

    if objective == "variance":
        current = sampling.beta_variance(alpha, beta)
        after = np.mean([sampling.beta_variance(alpha + ki, beta + m - ki) for ki in k])
    elif objective == "entropy":
        current = sampling.beta_entropy(alpha, beta)
        after = np.mean([sampling.beta_entropy(alpha + ki, beta + m - ki) for ki in k])
    else:
        current = float(sampling.misclassification_probability(alpha, beta))
        after = np.mean(
            [
                float(sampling.misclassification_probability(alpha + ki, beta + m - ki))
                for ki in k
            ]
        )

    assert exact == pytest.approx(current - after, rel=0.08)


# --- gain behaviour --------------------------------------------------------

@pytest.mark.parametrize("objective", ["variance", "entropy", "decision"])
def test_zero_samples_yield_zero_gain(objective):
    assert sampling.expected_information_gain(2.0, 18.0, 0, objective) == 0.0


@pytest.mark.parametrize("objective", ["variance", "entropy", "decision"])
def test_gain_is_non_negative_and_non_decreasing_in_sample_size(objective):
    gains = [
        sampling.expected_information_gain(2.0, 18.0, m, objective)
        for m in (0, 30, 60, 120, 300)
    ]
    assert all(g >= 0 for g in gains)
    assert gains == sorted(gains)


def test_additional_samples_narrow_the_interval_in_expectation():
    widths = [sampling.expected_ci_width(2.0, 18.0, m) for m in (0, 30, 90, 300)]
    assert widths == sorted(widths, reverse=True)


def test_a_well_resolved_region_gains_less_than_an_unresolved_one():
    """The engine must prefer where the threshold question is still open."""
    unresolved = sampling.expected_information_gain(1.0, 19.0, 30, "decision")
    resolved_high = sampling.expected_information_gain(300.0, 100.0, 30, "decision")
    resolved_low = sampling.expected_information_gain(1.0, 5000.0, 30, "decision")
    assert unresolved > resolved_high
    assert unresolved > resolved_low


def test_misclassification_is_bounded_by_one_half():
    for alpha, beta in ((1.0, 1.0), (2.0, 18.0), (500.0, 10.0)):
        assert 0.0 <= float(sampling.misclassification_probability(alpha, beta)) <= 0.5


# --- allocation ------------------------------------------------------------

def test_batch_size_is_operationally_viable_by_construction():
    """A single batch must never be below the minimum viable deployment,
    otherwise spread-out strategies collapse under the minimum-batch rule."""
    assert sampling.BATCH_SIZE >= sampling.MIN_BATCH_PER_REGION


def test_allocation_respects_the_budget():
    cands = candidates()
    for budget in (0, 30, 300, 1500):
        allocation = sampling.allocate(cands, budget, strategy="adaptive")
        assert sum(allocation.values()) <= budget


def test_allocation_respects_the_per_region_cap():
    cands = candidates(4)
    allocation = sampling.allocate(cands, 5000, strategy="adaptive", region_cap=90)
    assert allocation
    assert all(n <= 90 for n in allocation.values())


def test_allocation_respects_the_minimum_batch():
    cands = candidates()
    allocation = sampling.allocate(cands, 600, strategy="uniform", min_batch=60)
    assert all(n >= 60 for n in allocation.values())


def test_zero_budget_allocates_nothing():
    assert sampling.allocate(candidates(), 0) == {}


def test_no_candidates_allocates_nothing():
    assert sampling.allocate([], 1000) == {}


@pytest.mark.parametrize(
    "strategy",
    ["adaptive", "random", "prevalence_proportional", "coverage_based", "uniform"],
)
def test_every_strategy_produces_a_valid_allocation(strategy):
    allocation = sampling.allocate(candidates(), 900, strategy=strategy)
    assert allocation
    assert sum(allocation.values()) <= 900
    assert all(n > 0 for n in allocation.values())


def test_random_allocation_is_reproducible_from_its_seed():
    cands = candidates()
    first = sampling.allocate(cands, 900, strategy="random", seed=7)
    second = sampling.allocate(cands, 900, strategy="random", seed=7)
    third = sampling.allocate(cands, 900, strategy="random", seed=8)
    assert first == second
    assert first != third or len(cands) == 1


def test_coverage_based_favours_the_least_sampled_region():
    cands = [
        sampling.Candidate(
            region_id="sparse", country="C", admin1="Sparse", alpha=1.0, beta=19.0,
            n_existing=10, n_genomic_samples=0, priority_score=0.5,
            gap_type="both_streams", posterior_mean=0.05, p_above_threshold=0.5,
        ),
        sampling.Candidate(
            region_id="dense", country="C", admin1="Dense", alpha=1.0, beta=19.0,
            n_existing=10, n_genomic_samples=5000, priority_score=0.5,
            gap_type="both_streams", posterior_mean=0.05, p_above_threshold=0.5,
        ),
    ]
    allocation = sampling.allocate(cands, 600, strategy="coverage_based")
    assert allocation.get("sparse", 0) > allocation.get("dense", 0)


def test_adaptive_beats_baselines_on_its_own_objective():
    """A targeting strategy that cannot beat random does not justify itself."""
    cands = candidates(20)
    results = {
        r["strategy"]: r["total_expected_gain"]
        for r in sampling.compare_strategies(cands, 900, objective="decision")
    }
    assert results["adaptive"] > results["random"]
    assert results["adaptive"] >= max(
        v for k, v in results.items() if k != "adaptive"
    )


# --- evaluation metrics ----------------------------------------------------

def test_resolved_count_is_reported_as_a_delta_not_an_absolute():
    """The absolute count is dominated by already-resolved regions, which would
    make every strategy look identical."""
    cands = candidates(20)
    metrics = sampling.evaluate(cands, {}, "decision")
    # With no allocation nothing can move, whatever was already resolved.
    assert metrics["expected_regions_resolved"] == 0.0
    assert "regions_already_resolved" in metrics


def test_empty_allocation_leaves_the_posterior_untouched():
    cands = candidates(5)
    metrics = sampling.evaluate(cands, {}, "decision")
    assert metrics["mean_ci_width_before"] == pytest.approx(
        metrics["mean_ci_width_after"]
    )
    assert metrics["mean_misclassification_before"] == pytest.approx(
        metrics["mean_misclassification_after"]
    )
    assert metrics["total_expected_gain"] == 0.0


def test_sampling_never_increases_expected_uncertainty():
    cands = candidates(10)
    allocation = sampling.allocate(cands, 900, strategy="adaptive")
    metrics = sampling.evaluate(cands, allocation, "decision")
    assert metrics["mean_ci_width_after"] <= metrics["mean_ci_width_before"]
    assert (
        metrics["mean_misclassification_after"]
        <= metrics["mean_misclassification_before"] + 1e-12
    )


def test_comparison_covers_every_strategy_with_its_description():
    results = sampling.compare_strategies(candidates(), 600)
    assert len(results) == 5
    for result in results:
        assert result["label"]
        assert len(result["description"]) > 40
