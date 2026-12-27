"""Adaptive sampling: where additional genomic sampling buys the most information.

Everything here is computed exactly, not simulated. Under a Beta posterior the
predictive distribution of new deletions among ``m`` additional samples is
Beta-Binomial(m, a, b), which is a finite sum — so the expected posterior state
after sampling can be evaluated in closed form rather than by Monte Carlo.

Three objectives are offered, because "most informative" is not one thing:

* ``variance`` — expected reduction in posterior variance. The general-purpose
  information measure.
* ``entropy`` — expected reduction in differential entropy, in bits.
* ``decision`` — expected reduction in the probability of misclassifying the
  region against the WHO 5% threshold. The most defensible objective for a
  programme that has to make an RDT policy decision, since it optimises for
  answering the question rather than for narrowing an interval.

Outputs are model-based expectations under the stated assumptions. They are not
predictions of field outcomes.
"""

from __future__ import annotations

import heapq
import math
from dataclasses import dataclass
from typing import Literal

import numpy as np
from scipy import special, stats

from . import config, prioritise

Objective = Literal["variance", "entropy", "decision"]
Strategy = Literal[
    "adaptive", "random", "prevalence_proportional", "coverage_based", "uniform"
]

STRATEGY_LABELS: dict[str, str] = {
    "adaptive": "Uncertainty-aware adaptive",
    "random": "Random allocation",
    "prevalence_proportional": "Prevalence-proportional",
    "coverage_based": "Coverage-based (inverse existing samples)",
    "uniform": "Uniform across candidates",
}

STRATEGY_DESCRIPTIONS: dict[str, str] = {
    "adaptive": (
        "Greedy marginal-gain allocation: each batch goes to whichever region "
        "currently offers the largest expected information gain under the chosen "
        "objective, recomputed after every batch."
    ),
    "random": (
        "Batches assigned to candidate regions uniformly at random. The baseline "
        "that any targeting strategy must beat to justify itself."
    ),
    "prevalence_proportional": (
        "Allocation proportional to estimated deletion prevalence, which "
        "concentrates effort where deletions are already known to be common."
    ),
    "coverage_based": (
        "Allocation proportional to how little genomic sampling a region already "
        "has, which equalises coverage without regard to what is uncertain."
    ),
    "uniform": (
        "Budget split equally across all eligible regions, ignoring both signal "
        "and uncertainty."
    ),
}

OBJECTIVE_LABELS: dict[str, str] = {
    "variance": "Expected variance reduction",
    "entropy": "Expected entropy reduction (bits)",
    "decision": "Expected reduction in threshold misclassification",
}

#: Samples per allocation batch: one health facility's caseload, from WHO's
#: per-site figure of 30 confirmed P. falciparum cases. Deliberately equal to
#: MIN_BATCH_PER_REGION, so a single batch is always an operationally viable
#: deployment and no strategy can be forced to collapse its allocation by the
#: minimum-batch rule.
BATCH_SIZE = prioritise.WHO_CASES_PER_SITE

#: Minimum viable deployment to a region.
MIN_BATCH_PER_REGION = prioritise.WHO_CASES_PER_SITE

#: Default cap per region: one full WHO sampling domain (10 facilities x 30).
DEFAULT_REGION_CAP = int(prioritise.WHO_DOMAIN_SAMPLE_SIZE)


@dataclass(frozen=True)
class Candidate:
    """A region eligible for additional sampling, with its current posterior."""

    region_id: str
    country: str
    admin1: str
    alpha: float
    beta: float
    n_existing: float
    n_genomic_samples: int
    priority_score: float
    gap_type: str
    posterior_mean: float
    p_above_threshold: float

    @property
    def variance(self) -> float:
        return beta_variance(self.alpha, self.beta)


# --- posterior summaries ---------------------------------------------------


def beta_variance(alpha: float, beta: float) -> float:
    total = alpha + beta
    return (alpha * beta) / (total * total * (total + 1.0))


def beta_entropy(alpha: float, beta: float) -> float:
    """Differential entropy of Beta(alpha, beta), in bits."""
    nats = (
        special.betaln(alpha, beta)
        - (alpha - 1.0) * special.digamma(alpha)
        - (beta - 1.0) * special.digamma(beta)
        + (alpha + beta - 2.0) * special.digamma(alpha + beta)
    )
    return float(nats / math.log(2.0))


def prob_above_threshold(
    alpha, beta, threshold: float = config.PREVALENCE_THRESHOLD
):
    """P(prevalence > threshold) under Beta(alpha, beta).

    Uses the regularised incomplete beta function directly, which is vectorised
    and avoids constructing a frozen distribution per evaluation — the greedy
    allocator calls this tens of thousands of times.
    """
    return 1.0 - special.betainc(alpha, beta, threshold)


def misclassification_probability(
    alpha, beta, threshold: float = config.PREVALENCE_THRESHOLD
):
    """Probability of calling the threshold question wrongly, under the posterior.

    The decision is whichever side the posterior favours; the risk is the
    posterior mass on the other side. Zero only when the posterior is certain.
    """
    p_above = prob_above_threshold(alpha, beta, threshold)
    return np.minimum(p_above, 1.0 - p_above)


# --- exact predictive expectations -----------------------------------------


def _predictive_probabilities(alpha: float, beta: float, m: int) -> np.ndarray:
    """Beta-Binomial(m, alpha, beta) pmf over k = 0..m, computed in log space."""
    k = np.arange(m + 1)
    log_pmf = (
        special.gammaln(m + 1)
        - special.gammaln(k + 1)
        - special.gammaln(m - k + 1)
        + special.betaln(k + alpha, m - k + beta)
        - special.betaln(alpha, beta)
    )
    pmf = np.exp(log_pmf)
    return pmf / pmf.sum()


def expected_information_gain(
    alpha: float,
    beta: float,
    m: int,
    objective: Objective = "variance",
    threshold: float = config.PREVALENCE_THRESHOLD,
) -> float:
    """Expected gain from ``m`` additional samples, in closed form.

    Averages the post-sampling posterior state over the exact Beta-Binomial
    predictive distribution of new deletion counts. Never negative in
    expectation for variance and decision risk; entropy gain is also
    non-negative here because additional observations cannot widen a Beta
    posterior in expectation.
    """
    if m <= 0:
        return 0.0

    weights = _predictive_probabilities(alpha, beta, m)
    k = np.arange(m + 1)
    post_alpha = alpha + k
    post_beta = beta + (m - k)

    if objective == "variance":
        current = beta_variance(alpha, beta)
        expected = float(
            np.sum(weights * (post_alpha * post_beta)
                   / ((post_alpha + post_beta) ** 2 * (post_alpha + post_beta + 1.0)))
        )
        return max(0.0, current - expected)

    if objective == "entropy":
        current = beta_entropy(alpha, beta)
        nats = (
            special.betaln(post_alpha, post_beta)
            - (post_alpha - 1.0) * special.digamma(post_alpha)
            - (post_beta - 1.0) * special.digamma(post_beta)
            + (post_alpha + post_beta - 2.0) * special.digamma(post_alpha + post_beta)
        )
        expected = float(np.sum(weights * nats / math.log(2.0)))
        return max(0.0, current - expected)

    if objective == "decision":
        current = float(misclassification_probability(alpha, beta, threshold))
        expected = float(
            np.sum(weights * misclassification_probability(post_alpha, post_beta, threshold))
        )
        return max(0.0, current - expected)

    raise ValueError(f"Unknown objective {objective!r}")


def expected_ci_width(alpha: float, beta: float, m: int) -> float:
    """Expected 95% credible-interval width after ``m`` additional samples."""
    if m <= 0:
        dist = stats.beta(alpha, beta)
        return float(dist.ppf(0.975) - dist.ppf(0.025))
    weights = _predictive_probabilities(alpha, beta, m)
    k = np.arange(m + 1)
    post_alpha = alpha + k
    post_beta = beta + (m - k)
    widths = special.betaincinv(post_alpha, post_beta, 0.975) - special.betaincinv(
        post_alpha, post_beta, 0.025
    )
    return float(np.sum(weights * widths))


# --- allocation strategies -------------------------------------------------


def _batches(budget: int, batch_size: int = BATCH_SIZE) -> int:
    return max(0, budget // batch_size)


def allocate(
    candidates: list[Candidate],
    budget: int,
    strategy: Strategy = "adaptive",
    objective: Objective = "decision",
    min_batch: int = MIN_BATCH_PER_REGION,
    region_cap: int = DEFAULT_REGION_CAP,
    seed: int = 0,
    region_caps: dict[str, int] | None = None,
) -> dict[str, int]:
    """Allocate ``budget`` samples across candidates under one strategy.

    Returns region_id -> samples allocated. Allocations below ``min_batch`` are
    dropped and their budget redistributed, since deploying fewer samples than a
    single health facility's caseload is not operationally meaningful.

    ``region_caps`` optionally tightens the cap for individual regions. The
    retrospective validation uses it so that no strategy can be credited with
    revealing more held-out data than a region actually has.
    """
    if not candidates or budget <= 0:
        return {}

    n_batches = _batches(budget)
    if n_batches == 0:
        return {}

    caps = {
        c.region_id: min(region_cap, (region_caps or {}).get(c.region_id, region_cap))
        for c in candidates
    }

    if strategy == "adaptive":
        raw = _allocate_adaptive(candidates, n_batches, objective, caps)
    else:
        raw = _allocate_baseline(candidates, n_batches, strategy, caps, seed)

    return _enforce_min_batch(raw, min_batch, budget)


def _allocate_adaptive(
    candidates: list[Candidate],
    n_batches: int,
    objective: Objective,
    caps: dict[str, int],
) -> dict[str, int]:
    """Greedy marginal gain: each batch to the region that gains most now.

    Implemented with a lazy heap. Allocating a batch to one region changes only
    that region's posterior, so every other region's marginal gain is unchanged
    and need not be recomputed. This is exact, not an approximation: stale heap
    entries are detected by version and refreshed before use.
    """
    state = {c.region_id: [c.alpha, c.beta, 0] for c in candidates}
    version = {c.region_id: 0 for c in candidates}

    heap: list[tuple[float, int, str]] = []
    for candidate in candidates:
        if BATCH_SIZE > caps.get(candidate.region_id, 0):
            continue
        gain = expected_information_gain(
            candidate.alpha, candidate.beta, BATCH_SIZE, objective
        )
        heapq.heappush(heap, (-gain, 0, candidate.region_id))

    for _ in range(n_batches):
        chosen = None
        while heap:
            neg_gain, entry_version, region_id = heapq.heappop(heap)
            if entry_version != version[region_id]:
                continue  # stale: this region has been allocated to since
            alpha, beta, allocated = state[region_id]
            if allocated + BATCH_SIZE > caps.get(region_id, 0):
                continue  # at capacity; drop it from consideration
            chosen = (region_id, -neg_gain)
            break
        if chosen is None:
            break

        region_id, _ = chosen
        alpha, beta, allocated = state[region_id]
        # Advance the posterior by its predictive mean, so the next marginal
        # gain is evaluated against the expected state after this batch.
        mean = alpha / (alpha + beta)
        new_alpha = alpha + BATCH_SIZE * mean
        new_beta = beta + BATCH_SIZE * (1.0 - mean)
        state[region_id] = [new_alpha, new_beta, allocated + BATCH_SIZE]
        version[region_id] += 1

        if allocated + 2 * BATCH_SIZE <= caps.get(region_id, 0):
            next_gain = expected_information_gain(
                new_alpha, new_beta, BATCH_SIZE, objective
            )
            heapq.heappush(heap, (-next_gain, version[region_id], region_id))

    return {
        region_id: allocated
        for region_id, (_, _, allocated) in state.items()
        if allocated > 0
    }


def _allocate_baseline(
    candidates: list[Candidate],
    n_batches: int,
    strategy: Strategy,
    caps: dict[str, int],
    seed: int,
) -> dict[str, int]:
    rng = np.random.default_rng(seed)

    if strategy == "random":
        picks = rng.integers(0, len(candidates), size=n_batches)
        weights = np.bincount(picks, minlength=len(candidates)).astype(float)
    elif strategy == "prevalence_proportional":
        weights = np.array([max(1e-9, c.posterior_mean) for c in candidates])
    elif strategy == "coverage_based":
        weights = np.array([1.0 / (1.0 + c.n_genomic_samples) for c in candidates])
    elif strategy == "uniform":
        weights = np.ones(len(candidates))
    else:
        raise ValueError(f"Unknown strategy {strategy!r}")

    if weights.sum() <= 0:
        weights = np.ones(len(candidates))
    share = weights / weights.sum()

    allocation: dict[str, int] = {}
    remaining = n_batches
    # Largest-remainder apportionment keeps the total exact.
    exact = share * n_batches
    floors = np.floor(exact).astype(int)
    for candidate, count in zip(candidates, floors):
        capped = min(int(count) * BATCH_SIZE, caps.get(candidate.region_id, 0))
        if capped > 0:
            allocation[candidate.region_id] = capped
        remaining -= int(count)

    order = np.argsort(-(exact - floors))
    for index in order:
        if remaining <= 0:
            break
        candidate = candidates[index]
        current = allocation.get(candidate.region_id, 0)
        if current + BATCH_SIZE <= caps.get(candidate.region_id, 0):
            allocation[candidate.region_id] = current + BATCH_SIZE
            remaining -= 1

    return allocation


def _enforce_min_batch(
    allocation: dict[str, int], min_batch: int, budget: int
) -> dict[str, int]:
    """Drop sub-viable allocations and give their budget to the largest sites."""
    kept = {r: n for r, n in allocation.items() if n >= min_batch}
    if not kept:
        # Everything was sub-viable: concentrate the budget on the top region.
        if allocation:
            top = max(allocation, key=lambda r: allocation[r])
            return {top: min(budget, max(min_batch, allocation[top]))}
        return {}

    freed = sum(n for r, n in allocation.items() if n < min_batch)
    if freed:
        order = sorted(kept, key=lambda r: kept[r], reverse=True)
        for region_id in order:
            if freed < BATCH_SIZE:
                break
            kept[region_id] += BATCH_SIZE
            freed -= BATCH_SIZE
    return kept


# --- evaluating an allocation ----------------------------------------------


def evaluate(
    candidates: list[Candidate],
    allocation: dict[str, int],
    objective: Objective = "decision",
) -> dict[str, float]:
    """Expected outcome of an allocation, aggregated across regions."""
    by_id = {c.region_id: c for c in candidates}

    total_gain = 0.0
    width_before = 0.0
    width_after = 0.0
    risk_before = 0.0
    risk_after = 0.0
    resolved_before = 0
    resolved_after = 0

    for candidate in candidates:
        m = allocation.get(candidate.region_id, 0)
        total_gain += expected_information_gain(
            candidate.alpha, candidate.beta, m, objective
        )
        width_before += expected_ci_width(candidate.alpha, candidate.beta, 0)
        width_after += expected_ci_width(candidate.alpha, candidate.beta, m)

        before = misclassification_probability(candidate.alpha, candidate.beta)
        risk_before += before
        if m > 0:
            weights = _predictive_probabilities(candidate.alpha, candidate.beta, m)
            k = np.arange(m + 1)
            after = float(
                np.sum(
                    weights
                    * misclassification_probability(
                        candidate.alpha + k, candidate.beta + (m - k)
                    )
                )
            )
        else:
            after = before
        risk_after += after
        # Counted as a delta: how many regions this allocation is expected to
        # *move* into a resolved state. The absolute count is dominated by
        # regions that were already resolved before any sampling, which would
        # make every strategy look alike.
        if before <= 1.0 - prioritise.DECISION_CUTOFF:
            resolved_before += 1
        if after <= 1.0 - prioritise.DECISION_CUTOFF:
            resolved_after += 1

    n = max(1, len(candidates))
    return {
        "total_expected_gain": total_gain,
        "mean_ci_width_before": width_before / n,
        "mean_ci_width_after": width_after / n,
        "mean_ci_narrowing": (width_before - width_after) / n,
        "mean_misclassification_before": risk_before / n,
        "mean_misclassification_after": risk_after / n,
        "expected_regions_resolved": float(resolved_after - resolved_before),
        "regions_already_resolved": float(resolved_before),
        "regions_sampled": float(len([m for m in allocation.values() if m > 0])),
        "samples_allocated": float(sum(allocation.values())),
        "unused_budget_regions": float(len(candidates) - len(allocation)),
    }


def compare_strategies(
    candidates: list[Candidate],
    budget: int,
    objective: Objective = "decision",
    strategies: tuple[Strategy, ...] = (
        "adaptive",
        "random",
        "prevalence_proportional",
        "coverage_based",
        "uniform",
    ),
    seed: int = 0,
    **kwargs,
) -> list[dict[str, object]]:
    """Run every strategy at one budget and report expected outcomes side by side."""
    results: list[dict[str, object]] = []
    for strategy in strategies:
        allocation = allocate(
            candidates, budget, strategy=strategy, objective=objective, seed=seed, **kwargs
        )
        metrics = evaluate(candidates, allocation, objective)
        results.append(
            {
                "strategy": strategy,
                "label": STRATEGY_LABELS[strategy],
                "description": STRATEGY_DESCRIPTIONS[strategy],
                "allocation": allocation,
                **metrics,
            }
        )
    return results
