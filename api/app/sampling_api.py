"""Adaptive sampling endpoints: candidate construction and response assembly."""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

PIPELINE = Path(__file__).resolve().parents[2] / "pipeline"
if str(PIPELINE) not in sys.path:
    sys.path.insert(0, str(PIPELINE))

from malariawatch import config as pconfig  # noqa: E402
from malariawatch import prioritise, sampling  # noqa: E402

from .gaps import build_gaps  # noqa: E402
from .models import (  # noqa: E402
    AllocationResponse,
    Recommendation,
    ScenarioComparison,
    ScenarioConfig,
    ScenarioOutcome,
    StrategyOutcome,
)
from .store import store  # noqa: E402

DEFAULT_OBJECTIVE_NOTE = (
    "The default objective is 'entropy'. It was not chosen on judgement: the "
    "pre-registered retrospective validation selected it by a rule fixed before "
    "the experiment ran, because it produced the lowest held-out threshold-error "
    "rate at the primary budget. See docs/PREREGISTRATION.md and /api/validation."
)

ASSUMPTIONS = [
    "Additional samples are assumed to be drawn from the same population as the existing "
    "evidence in that region, with the same assay performance.",
    f"Each region's current state is its Beta posterior under a Jeffreys prior, "
    f"cluster-adjusted at ICC {pconfig.ICC} and recency-discounted at a "
    f"{pconfig.RECENCY_HALF_LIFE_YEARS:.0f}-year half-life.",
    f"Allocation proceeds in batches of {sampling.BATCH_SIZE}. A region receives either "
    f"nothing or at least {sampling.MIN_BATCH_PER_REGION} samples, WHO's per-facility "
    "figure of 30 confirmed cases, since a smaller deployment is not operationally "
    "meaningful.",
    f"Per-region cap defaults to {sampling.DEFAULT_REGION_CAP} samples — one full WHO "
    "sampling domain of 10 facilities x 30 cases.",
    "Expected gains are exact under the Beta-Binomial predictive distribution, not "
    "simulated. The expectation is over what the new samples might show, given current "
    "belief.",
]

CAVEATS = [
    DEFAULT_OBJECTIVE_NOTE,
    "These are model-based expectations under the assumptions above, not predictions of "
    "field outcomes. Actual yield depends on case availability, consent, assay success "
    "and logistics, none of which are modelled.",
    "Expected information gain is computed from the current posterior. Where that "
    "posterior rests on old or thin evidence, the expectation inherits that weakness.",
    "A region absent from the candidate list is not thereby low priority: candidates are "
    "limited to regions the dataset reaches at all.",
    "Comparisons between strategies are expectations under one shared model. They are not "
    "a retrospective validation — see the Evidence Centre for that.",
]

TRADEOFFS = [
    "Decision objective concentrates effort where the 5% threshold question is close to "
    "being settled, which resolves more regions but leaves very uncertain regions "
    "untouched for longer.",
    "Variance and entropy objectives spread effort toward the least-constrained regions, "
    "narrowing intervals broadly without necessarily answering any specific policy "
    "question.",
    "Coverage-based allocation equalises sampling geographically but ignores where "
    "evidence is weakest, so it can spend heavily on regions that are already resolved.",
    "Prevalence-proportional allocation reinforces what is already known, and by "
    "construction cannot discover deletions where none have yet been looked for.",
    "A larger per-region cap concentrates the budget and resolves fewer regions more "
    "firmly; a smaller cap spreads it and resolves more regions less firmly.",
]


def _candidates(
    gene: str = "pfhrp2",
    country: str | None = None,
    gap_type: str | None = None,
) -> tuple[list[sampling.Candidate], dict[str, dict]]:
    """Build sampling candidates from the current posteriors and gap scores."""
    gaps = build_gaps(gene=gene)
    regions = store.regions.set_index("region_id")
    estimates = store.estimates
    mtm = estimates[(estimates["stream"] == "who_mtm") & (estimates["gene"] == gene)]
    est_by_region = {r["region_id"]: r for _, r in mtm.iterrows()}
    pf7 = store.pf7_calls[store.pf7_calls["gene"] == gene]
    pf7_by_region = {r["region_id"]: r for _, r in pf7.iterrows()}

    candidates: list[sampling.Candidate] = []
    meta: dict[str, dict] = {}

    for region in gaps.regions:
        if gap_type and region.gap_type != gap_type:
            continue
        if region.region_id not in regions.index:
            continue
        row = regions.loc[region.region_id]
        if country and str(row["country"]).casefold() != country.casefold():
            continue

        est = est_by_region.get(region.region_id)
        pf7_row = pf7_by_region.get(region.region_id)

        # Effective counts define the current posterior. A region with no usable
        # evidence starts from the prior, which is exactly why it is a candidate.
        if est is not None and pd.notna(est.get("n_effective")):
            n_eff = float(est["n_effective"])
            mean = float(est["posterior_mean"]) if pd.notna(est.get("posterior_mean")) else 0.5
            k_eff = n_eff * (float(est["observed_frequency"]) if pd.notna(est.get("observed_frequency")) else 0.0)
        else:
            n_eff, k_eff, mean = 0.0, 0.0, pconfig.PRIOR_ALPHA / (
                pconfig.PRIOR_ALPHA + pconfig.PRIOR_BETA
            )

        alpha = pconfig.PRIOR_ALPHA + k_eff
        beta = pconfig.PRIOR_BETA + max(0.0, n_eff - k_eff)

        candidate = sampling.Candidate(
            region_id=region.region_id,
            country=str(row["country"]),
            admin1=str(row["admin1"]),
            alpha=alpha,
            beta=beta,
            n_existing=n_eff,
            n_genomic_samples=int(pf7_row["n_samples"]) if pf7_row is not None else 0,
            priority_score=region.priority_score,
            gap_type=region.gap_type,
            posterior_mean=alpha / (alpha + beta),
            p_above_threshold=next(
                (
                    c.value
                    for c in region.components
                    if c.key == "signal" and c.value is not None
                ),
                0.0,
            ),
        )
        candidates.append(candidate)
        meta[region.region_id] = {
            "centroid_lat": float(row["centroid_lat"]),
            "centroid_lon": float(row["centroid_lon"]),
            "posterior_mean": float(est["posterior_mean"])
            if est is not None and pd.notna(est.get("posterior_mean"))
            else None,
            "p_above_threshold": float(est["p_above_threshold"])
            if est is not None and pd.notna(est.get("p_above_threshold"))
            else None,
            "gap_type_explanation": region.gap_type_explanation,
        }

    return candidates, meta


def _reason(
    candidate: sampling.Candidate,
    samples: int,
    gain: float,
    narrowing: float,
    objective: str,
    meta: dict,
) -> str:
    parts: list[str] = []
    if candidate.n_existing <= 0:
        parts.append(
            "no usable prevalence evidence at all, so sampling starts from the prior"
        )
    else:
        parts.append(
            f"current evidence is an effective sample size of {candidate.n_existing:.0f}"
        )
    p = meta.get("p_above_threshold")
    if p is not None:
        if 1 - prioritise.DECISION_CUTOFF < p < prioritise.DECISION_CUTOFF:
            parts.append(
                f"the 5% threshold question is unresolved here (P = {p:.2f})"
            )
        else:
            parts.append(f"threshold question already resolved (P = {p:.2f})")
    parts.append(
        f"{samples} samples are expected to narrow the 95% credible interval by "
        f"{narrowing * 100:.1f} percentage points"
    )
    if candidate.gap_type == prioritise.GAP_GENOMIC_ONLY:
        parts.append("genomic sampling already reaches this region, so a deletion survey could reuse it")
    return "; ".join(parts).capitalize() + "."


def _recommendations(
    candidates: list[sampling.Candidate],
    allocation: dict[str, int],
    meta: dict[str, dict],
    objective: str,
    limit: int | None = None,
) -> list[Recommendation]:
    by_id = {c.region_id: c for c in candidates}
    rows: list[tuple[float, Recommendation]] = []

    for region_id, samples in allocation.items():
        candidate = by_id.get(region_id)
        if candidate is None or samples <= 0:
            continue
        info = meta.get(region_id, {})
        gain = sampling.expected_information_gain(
            candidate.alpha, candidate.beta, samples, objective
        )
        before = sampling.expected_ci_width(candidate.alpha, candidate.beta, 0)
        after = sampling.expected_ci_width(candidate.alpha, candidate.beta, samples)
        risk_before = sampling.misclassification_probability(candidate.alpha, candidate.beta)
        risk_after = max(
            0.0,
            risk_before
            - sampling.expected_information_gain(
                candidate.alpha, candidate.beta, samples, "decision"
            ),
        )
        rows.append(
            (
                gain,
                Recommendation(
                    region_id=region_id,
                    country=candidate.country,
                    admin1=candidate.admin1,
                    centroid_lat=info.get("centroid_lat", 0.0),
                    centroid_lon=info.get("centroid_lon", 0.0),
                    samples_allocated=samples,
                    gap_type=candidate.gap_type,
                    expected_information_gain=round(gain, 6),
                    expected_ci_width_before=round(before, 4),
                    expected_ci_width_after=round(after, 4),
                    expected_ci_narrowing=round(before - after, 4),
                    misclassification_before=round(risk_before, 4),
                    expected_misclassification_after=round(risk_after, 4),
                    posterior_mean=info.get("posterior_mean"),
                    p_above_threshold=info.get("p_above_threshold"),
                    n_existing_tested=round(candidate.n_existing, 1),
                    n_genomic_samples=candidate.n_genomic_samples,
                    priority_score=candidate.priority_score,
                    reason=_reason(
                        candidate, samples, gain, before - after, objective, info
                    ),
                ),
            )
        )

    rows.sort(key=lambda item: item[0], reverse=True)
    out = [rec for _, rec in rows]
    return out[:limit] if limit else out


def build_allocation(
    budget: int,
    gene: str = "pfhrp2",
    strategy: str = "adaptive",
    objective: str = "decision",
    country: str | None = None,
    gap_type: str | None = None,
    min_batch: int | None = None,
    region_cap: int | None = None,
    seed: int = 0,
) -> AllocationResponse:
    candidates, meta = _candidates(gene=gene, country=country, gap_type=gap_type)
    kwargs = {
        "min_batch": min_batch or sampling.MIN_BATCH_PER_REGION,
        "region_cap": region_cap or sampling.DEFAULT_REGION_CAP,
    }

    allocation = sampling.allocate(
        candidates, budget, strategy=strategy, objective=objective, seed=seed, **kwargs
    )
    comparison = sampling.compare_strategies(
        candidates, budget, objective=objective, seed=seed, **kwargs
    )

    adaptive = next((c for c in comparison if c["strategy"] == "adaptive"), None)
    baselines = [c for c in comparison if c["strategy"] != "adaptive"]
    advantage: dict[str, float] = {}
    if adaptive and baselines:
        best_baseline = max(baselines, key=lambda c: c["total_expected_gain"])
        advantage = {
            "vs_best_baseline_gain_ratio": round(
                adaptive["total_expected_gain"]
                / max(1e-12, best_baseline["total_expected_gain"]),
                3,
            ),
            "vs_best_baseline_extra_regions_resolved": round(
                adaptive["expected_regions_resolved"]
                - best_baseline["expected_regions_resolved"],
                2,
            ),
            "vs_random_gain_ratio": round(
                adaptive["total_expected_gain"]
                / max(
                    1e-12,
                    next(c["total_expected_gain"] for c in comparison if c["strategy"] == "random"),
                ),
                3,
            ),
        }

    return AllocationResponse(
        gene=gene,
        budget=budget,
        objective=objective,
        objective_label=sampling.OBJECTIVE_LABELS[objective],
        strategy=strategy,
        min_batch_per_region=kwargs["min_batch"],
        region_cap=kwargs["region_cap"],
        batch_size=sampling.BATCH_SIZE,
        candidates_considered=len(candidates),
        recommendations=_recommendations(candidates, allocation, meta, objective),
        comparison=[
            StrategyOutcome(
                strategy=c["strategy"],
                label=c["label"],
                description=c["description"],
                total_expected_gain=round(c["total_expected_gain"], 6),
                mean_ci_width_before=round(c["mean_ci_width_before"], 4),
                mean_ci_width_after=round(c["mean_ci_width_after"], 4),
                mean_ci_narrowing=round(c["mean_ci_narrowing"], 4),
                mean_misclassification_before=round(c["mean_misclassification_before"], 4),
                mean_misclassification_after=round(c["mean_misclassification_after"], 4),
                expected_regions_resolved=c["expected_regions_resolved"],
                regions_already_resolved=c["regions_already_resolved"],
                regions_sampled=c["regions_sampled"],
                samples_allocated=c["samples_allocated"],
            )
            for c in comparison
        ],
        adaptive_advantage=advantage,
        assumptions=ASSUMPTIONS,
        caveats=CAVEATS,
    )


def build_scenarios(configs: list[ScenarioConfig]) -> ScenarioComparison:
    outcomes: list[ScenarioOutcome] = []
    for index, cfg in enumerate(configs, start=1):
        candidates, meta = _candidates(
            gene=cfg.gene, country=cfg.country, gap_type=cfg.gap_type
        )
        kwargs = {
            "min_batch": cfg.min_batch_per_region or sampling.MIN_BATCH_PER_REGION,
            "region_cap": cfg.region_cap or sampling.DEFAULT_REGION_CAP,
        }
        allocation = sampling.allocate(
            candidates,
            cfg.budget,
            strategy=cfg.strategy,
            objective=cfg.objective,
            **kwargs,
        )
        metrics = sampling.evaluate(candidates, allocation, cfg.objective)
        outcomes.append(
            ScenarioOutcome(
                name=cfg.name or f"Scenario {index}",
                config=cfg,
                outcome=StrategyOutcome(
                    strategy=cfg.strategy,
                    label=sampling.STRATEGY_LABELS[cfg.strategy],
                    description=sampling.STRATEGY_DESCRIPTIONS[cfg.strategy],
                    total_expected_gain=round(metrics["total_expected_gain"], 6),
                    mean_ci_width_before=round(metrics["mean_ci_width_before"], 4),
                    mean_ci_width_after=round(metrics["mean_ci_width_after"], 4),
                    mean_ci_narrowing=round(metrics["mean_ci_narrowing"], 4),
                    mean_misclassification_before=round(
                        metrics["mean_misclassification_before"], 4
                    ),
                    mean_misclassification_after=round(
                        metrics["mean_misclassification_after"], 4
                    ),
                    expected_regions_resolved=metrics["expected_regions_resolved"],
                    regions_already_resolved=metrics["regions_already_resolved"],
                    regions_sampled=metrics["regions_sampled"],
                    samples_allocated=metrics["samples_allocated"],
                ),
                top_regions=_recommendations(
                    candidates, allocation, meta, cfg.objective, limit=5
                ),
            )
        )

    return ScenarioComparison(scenarios=outcomes, tradeoffs=TRADEOFFS, caveats=CAVEATS)
