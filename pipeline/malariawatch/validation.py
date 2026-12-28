"""Retrospective validation of the adaptive sampling strategy.

Implements the plan in `docs/PREREGISTRATION.md` exactly. Read that first: the
primary endpoint, the falsification criteria and the decision rules were fixed
and committed before this file existed.

The essential property of the design is that revealed observations are drawn
**without replacement from real held-out survey results**, never simulated from
the model the strategy optimises. A strategy cannot be rewarded here for being
self-consistent.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from . import config, estimate, sampling

# --- pre-registered parameters -------------------------------------------
# These mirror docs/PREREGISTRATION.md sections 4-6 and must not be tuned.

MIN_SURVEYS_PER_REGION = 2
N_SEEDS = 200
BUDGET_GRID = (300, 900, 1500, 3000)
PRIMARY_BUDGET = 900
BOOTSTRAP_RESAMPLES = 10_000
HOLDOUT_FRACTION = 0.5

STRATEGIES: tuple[tuple[str, str], ...] = (
    ("adaptive_decision", "decision"),
    ("adaptive_variance", "variance"),
    ("adaptive_entropy", "entropy"),
    ("random", ""),
    ("prevalence_proportional", ""),
    ("coverage_based", ""),
    ("uniform", ""),
)

# Fixed, order-stable index per strategy, used to key RNG streams.
STRATEGY_INDEX = {name: index for index, (name, _) in enumerate(STRATEGIES)}

STRATEGY_LABELS = {
    "adaptive_decision": "Adaptive — resolve the 5% question",
    "adaptive_variance": "Adaptive — narrow intervals",
    "adaptive_entropy": "Adaptive — maximise information",
    "random": "Random allocation",
    "prevalence_proportional": "Prevalence-proportional",
    "coverage_based": "Coverage-based (inverse existing samples)",
    "uniform": "Uniform across candidates",
}

ROBUSTNESS_ICC = (0.0, 0.05, 0.10)
ROBUSTNESS_HALF_LIFE = (5.0, 10.0, 20.0)


@dataclass
class RegionSurveys:
    """One region's usable surveys, as (k, n, year, site) tuples."""

    region_id: str
    country: str
    admin1: str
    k: list[float] = field(default_factory=list)
    n: list[float] = field(default_factory=list)
    year: list[float] = field(default_factory=list)
    site: list[str] = field(default_factory=list)

    def __len__(self) -> int:
        return len(self.n)


def build_universe(
    surveys: pd.DataFrame,
    regions: pd.DataFrame,
    gene: str = "pfhrp2",
    min_surveys: int = MIN_SURVEYS_PER_REGION,
) -> list[RegionSurveys]:
    """The candidate universe: regions with enough surveys to hold one out.

    This restriction is the design's main limitation, recorded in the
    pre-registration and surfaced in the interface: regions with thin evidence
    are exactly where the strategy is meant to be used and exactly what a
    holdout cannot contain.
    """
    usable = surveys[
        (surveys["gene"] == gene)
        & (surveys["include_in_prevalence"].astype(bool))
        & (surveys["n_tested"] >= config.MIN_SURVEY_N)
    ]
    names = regions.set_index("region_id")

    out: list[RegionSurveys] = []
    for region_id, group in usable.groupby("region_id"):
        if len(group) < min_surveys:
            continue
        row = names.loc[region_id] if region_id in names.index else None
        out.append(
            RegionSurveys(
                region_id=str(region_id),
                country=str(row["country"]) if row is not None else "",
                admin1=str(row["admin1"]) if row is not None else str(region_id),
                k=[float(v) for v in group["n_deleted"]],
                n=[float(v) for v in group["n_tested"]],
                year=[float(v) for v in group["year_end"]],
                site=[str(v) for v in group["site_name"]],
            )
        )
    out.sort(key=lambda r: r.region_id)
    return out


def _posterior_from(
    k: list[float],
    n: list[float],
    year: list[float],
    site: list[str],
    icc: float = config.ICC,
    half_life: float = config.RECENCY_HALF_LIFE_YEARS,
) -> estimate.Posterior:
    """Pipeline-identical posterior: recency discount then cluster adjustment."""
    if not n:
        return estimate.beta_posterior(0.0, 0.0)
    weights = [
        estimate.recency_weight(y, config.REFERENCE_YEAR, half_life) for y in year
    ]
    n_weighted = sum(ni * w for ni, w in zip(n, weights))
    k_weighted = sum(ki * w for ki, w in zip(k, weights))
    deff = estimate.design_effect(len(set(site)), icc)
    return estimate.beta_posterior(k_weighted / deff, n_weighted / deff)


def ground_truth(
    universe: list[RegionSurveys],
    icc: float = config.ICC,
    half_life: float = config.RECENCY_HALF_LIFE_YEARS,
) -> dict[str, dict[str, float | bool]]:
    """Full-data posterior per region.

    Not a gold standard: there is no independent measurement of true regional
    prevalence. This is the best estimate available from all the data there is,
    and the interface says so.
    """
    truth: dict[str, dict[str, float | bool]] = {}
    for region in universe:
        post = _posterior_from(
            region.k, region.n, region.year, region.site, icc, half_life
        )
        truth[region.region_id] = {
            "posterior_mean": post.mean,
            "above_threshold": bool(post.mean > config.PREVALENCE_THRESHOLD),
            "p_above_threshold": post.p_above_threshold,
            "resolved_at_95": bool(
                post.p_above_threshold >= 0.95 or post.p_above_threshold <= 0.05
            ),
            "n_total": float(sum(region.n)),
        }
    return truth


def split_surveys(
    region: RegionSurveys, rng: np.random.Generator, fraction: float = HOLDOUT_FRACTION
) -> tuple[list[int], list[int]]:
    """Split one region's surveys into known and hidden, at least one each."""
    count = len(region)
    n_hidden = int(round(count * fraction))
    n_hidden = max(1, min(count - 1, n_hidden))
    order = rng.permutation(count)
    hidden = sorted(int(i) for i in order[:n_hidden])
    known = sorted(int(i) for i in order[n_hidden:])
    return known, hidden


def reveal(
    k_hidden: float,
    n_hidden: float,
    m: int,
    rng: np.random.Generator,
) -> float:
    """Draw ``m`` real held-out tests without replacement; return deletions found.

    Hypergeometric, not binomial: the hidden results are a finite bag of actual
    observations, and sampling them without replacement is what a field team
    collecting from that region would do.
    """
    m = int(min(m, n_hidden))
    if m <= 0 or n_hidden <= 0:
        return 0.0
    return float(
        rng.hypergeometric(
            ngood=int(round(k_hidden)),
            nbad=int(round(n_hidden - k_hidden)),
            nsample=m,
        )
    )


def run_replicate(
    universe: list[RegionSurveys],
    truth: dict[str, dict[str, float | bool]],
    seed: int,
    budget: int,
    icc: float = config.ICC,
    half_life: float = config.RECENCY_HALF_LIFE_YEARS,
    score_subset: set[str] | None = None,
) -> list[dict[str, float | str | int]]:
    """One seed: hide, allocate under each strategy, reveal, score.

    ``score_subset`` restricts *scoring* only, never allocation: in reality a
    programme does not know in advance which regions will turn out to be
    resolvable, so the allocator must still face the whole universe.
    """
    rng = np.random.default_rng(seed)

    known_state: dict[str, dict[str, float]] = {}
    hidden_state: dict[str, dict[str, float]] = {}

    for region in universe:
        known_idx, hidden_idx = split_surveys(region, rng)
        post = _posterior_from(
            [region.k[i] for i in known_idx],
            [region.n[i] for i in known_idx],
            [region.year[i] for i in known_idx],
            [region.site[i] for i in known_idx],
            icc,
            half_life,
        )
        known_state[region.region_id] = {
            "alpha": config.PRIOR_ALPHA + post.k,
            "beta": config.PRIOR_BETA + (post.n - post.k),
            "n_effective": post.n,
            "mean": post.mean,
            "p_above": post.p_above_threshold,
        }
        hidden_state[region.region_id] = {
            "k": sum(region.k[i] for i in hidden_idx),
            "n": sum(region.n[i] for i in hidden_idx),
            # Mean year and site count of the hidden surveys, so revealed data
            # is discounted and cluster-adjusted the same way real data is.
            "year": float(np.mean([region.year[i] for i in hidden_idx])),
            "n_sites": float(len({region.site[i] for i in hidden_idx})),
        }

    candidates = [
        sampling.Candidate(
            region_id=region.region_id,
            country=region.country,
            admin1=region.admin1,
            alpha=known_state[region.region_id]["alpha"],
            beta=known_state[region.region_id]["beta"],
            n_existing=known_state[region.region_id]["n_effective"],
            n_genomic_samples=0,
            priority_score=0.5,
            gap_type="both_streams",
            posterior_mean=known_state[region.region_id]["mean"],
            p_above_threshold=known_state[region.region_id]["p_above"],
        )
        for region in universe
    ]

    # No strategy may be credited with revealing data that does not exist.
    caps = {
        region.region_id: int(hidden_state[region.region_id]["n"])
        for region in universe
    }

    rows: list[dict[str, float | str | int]] = []
    for name, objective in STRATEGIES:
        strategy = "adaptive" if name.startswith("adaptive") else name
        allocation = sampling.allocate(
            candidates,
            budget,
            strategy=strategy,
            objective=objective or "decision",
            seed=seed,
            region_caps=caps,
        )

        # Reveal with a strategy-specific stream so allocations are scored on
        # independent draws, then score every region in the universe.
        #
        # The stream is keyed by the strategy's FIXED INDEX, never by hash():
        # Python randomises string hashing per process, so hash() here made the
        # whole experiment unreproducible across runs and silently changed which
        # objective the decision rule selected.
        reveal_rng = np.random.default_rng([seed, STRATEGY_INDEX[name]])
        errors = 0
        abs_error = 0.0
        ci_width = 0.0
        resolved_before = 0
        resolved_after = 0
        allocated_total = 0

        scored = 0
        for region in universe:
            rid = region.region_id
            state = known_state[rid]
            hidden = hidden_state[rid]
            m = int(allocation.get(rid, 0))
            allocated_total += m

            k_new = reveal(hidden["k"], hidden["n"], m, reveal_rng) if m else 0.0
            if m:
                weight = estimate.recency_weight(
                    hidden["year"], config.REFERENCE_YEAR, half_life
                )
                deff = estimate.design_effect(max(1, int(hidden["n_sites"])), icc)
                alpha = state["alpha"] + (k_new * weight) / deff
                beta = state["beta"] + ((m - k_new) * weight) / deff
            else:
                alpha, beta = state["alpha"], state["beta"]

            if score_subset is not None and rid not in score_subset:
                continue

            mean_after = alpha / (alpha + beta)
            p_after = float(sampling.prob_above_threshold(alpha, beta))
            truth_row = truth[rid]
            scored += 1

            if bool(mean_after > config.PREVALENCE_THRESHOLD) != truth_row["above_threshold"]:
                errors += 1
            abs_error += abs(mean_after - float(truth_row["posterior_mean"]))
            ci_width += sampling.expected_ci_width(alpha, beta, 0)

            if state["p_above"] >= 0.95 or state["p_above"] <= 0.05:
                resolved_before += 1
            if p_after >= 0.95 or p_after <= 0.05:
                resolved_after += 1

        size = max(1, scored)
        rows.append(
            {
                "seed": seed,
                "budget": budget,
                "strategy": name,
                "decision_error_rate": errors / size,
                "estimation_error": abs_error / size,
                "mean_ci_width": ci_width / size,
                "regions_newly_resolved": resolved_after - resolved_before,
                "regions_sampled": len(allocation),
                "samples_allocated": allocated_total,
            }
        )

    return rows


def paired_bootstrap(
    values_a: np.ndarray,
    values_b: np.ndarray,
    resamples: int = BOOTSTRAP_RESAMPLES,
    seed: int = 12345,
) -> dict[str, float]:
    """95% CI on the paired mean difference (b - a), lower being better for a."""
    rng = np.random.default_rng(seed)
    diff = np.asarray(values_b, dtype=float) - np.asarray(values_a, dtype=float)
    n = len(diff)
    if n == 0:
        return {"mean": math.nan, "ci_lower": math.nan, "ci_upper": math.nan}
    idx = rng.integers(0, n, size=(resamples, n))
    means = diff[idx].mean(axis=1)
    return {
        "mean": float(diff.mean()),
        "ci_lower": float(np.percentile(means, 2.5)),
        "ci_upper": float(np.percentile(means, 97.5)),
        "favours_a": bool(np.percentile(means, 2.5) > 0),
    }


def run_experiment(
    universe: list[RegionSurveys],
    seeds: int = N_SEEDS,
    budgets: tuple[int, ...] = BUDGET_GRID,
    icc: float = config.ICC,
    half_life: float = config.RECENCY_HALF_LIFE_YEARS,
    score_subset: set[str] | None = None,
) -> pd.DataFrame:
    """Every seed x budget x strategy cell. Reported in full, whatever it says."""
    truth = ground_truth(universe, icc, half_life)
    records: list[dict[str, float | str | int]] = []
    for budget in budgets:
        for seed in range(seeds):
            records.extend(
                run_replicate(
                    universe, truth, seed, budget, icc, half_life, score_subset
                )
            )
    return pd.DataFrame.from_records(records)
