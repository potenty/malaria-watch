"""Run the pre-registered retrospective validation and write the artefact.

Executes docs/PREREGISTRATION.md: primary endpoint, six falsification criteria,
decision rules. Every cell is written out whatever the direction of the result.

    python scripts/run_validation.py
"""

from __future__ import annotations

import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from malariawatch import config, sources, validation as V  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
PROCESSED = ROOT / "data" / "processed"
PRIMARY = "adaptive_decision"
METRICS = (
    "decision_error_rate",
    "estimation_error",
    "mean_ci_width",
    "regions_newly_resolved",
)
# Metrics where a smaller value is better.
LOWER_IS_BETTER = {"decision_error_rate", "estimation_error", "mean_ci_width"}


def git_commit() -> str:
    try:
        return subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
    except Exception:
        return "unknown"


def summarise(frame: pd.DataFrame) -> list[dict]:
    out = []
    for (budget, strategy), group in frame.groupby(["budget", "strategy"]):
        row = {
            "budget": int(budget),
            "strategy": strategy,
            "label": V.STRATEGY_LABELS[strategy],
            "seeds": int(len(group)),
        }
        for metric in METRICS:
            row[metric] = float(group[metric].mean())
            row[f"{metric}_sd"] = float(group[metric].std(ddof=1))
        row["regions_sampled"] = float(group["regions_sampled"].mean())
        row["samples_allocated"] = float(group["samples_allocated"].mean())
        out.append(row)
    return sorted(out, key=lambda r: (r["budget"], r["strategy"]))


def compare(
    frame: pd.DataFrame, budget: int, strategy: str, comparator: str, metric: str
) -> dict:
    """Paired bootstrap of comparator minus strategy, on matched seeds."""
    a = frame[(frame.budget == budget) & (frame.strategy == strategy)].sort_values("seed")
    b = frame[(frame.budget == budget) & (frame.strategy == comparator)].sort_values("seed")
    merged = a.merge(b, on="seed", suffixes=("_a", "_b"))
    result = V.paired_bootstrap(
        merged[f"{metric}_a"].to_numpy(), merged[f"{metric}_b"].to_numpy()
    )
    return {
        "strategy": strategy,
        "comparator": comparator,
        "metric": metric,
        "budget": int(budget),
        "mean_difference": result["mean"],
        "ci_lower": result["ci_lower"],
        "ci_upper": result["ci_upper"],
        # For a lower-is-better metric, comparator - strategy > 0 favours the
        # strategy. The CI must lie entirely above 0 to clear the criterion.
        "favours_strategy": bool(result["ci_lower"] > 0),
        "strategy_mean": float(merged[f"{metric}_a"].mean()),
        "comparator_mean": float(merged[f"{metric}_b"].mean()),
    }


def main() -> None:
    surveys = pd.read_parquet(PROCESSED / "surveys.parquet")
    regions = pd.read_parquet(PROCESSED / "regions.parquet")
    universe = V.build_universe(surveys, regions)
    truth = V.ground_truth(universe)

    print(f"Universe: {len(universe)} regions, "
          f"{sum(len(r) for r in universe)} surveys, "
          f"{int(sum(sum(r.n) for r in universe))} tests")

    # --- main experiment -------------------------------------------------
    print(f"Running {V.N_SEEDS} seeds x {len(V.BUDGET_GRID)} budgets ...")
    main_frame = V.run_experiment(universe)
    summary = summarise(main_frame)

    # --- F1 / F2: primary endpoint at the primary budget ------------------
    comparisons = []
    for strategy in ("adaptive_decision", "adaptive_variance", "adaptive_entropy"):
        for comparator in ("random", "prevalence_proportional"):
            for metric in METRICS:
                comparisons.append(
                    compare(main_frame, V.PRIMARY_BUDGET, strategy, comparator, metric)
                )

    def primary(strategy: str, comparator: str) -> dict:
        return next(
            c
            for c in comparisons
            if c["strategy"] == strategy
            and c["comparator"] == comparator
            and c["metric"] == "decision_error_rate"
        )

    f1 = primary(PRIMARY, "random")
    f2 = primary(PRIMARY, "prevalence_proportional")

    # --- F3: does any single strategy win every metric? -------------------
    at_primary = [s for s in summary if s["budget"] == V.PRIMARY_BUDGET]
    winners = {}
    for metric in METRICS:
        if metric in LOWER_IS_BETTER:
            best = min(at_primary, key=lambda r: r[metric])
        else:
            best = max(at_primary, key=lambda r: r[metric])
        winners[metric] = best["strategy"]
    single_winner = len(set(winners.values())) == 1

    # --- F4: exclude Loreto ----------------------------------------------
    without_loreto = [r for r in universe if r.region_id != "PER.loreto"]
    frame_no_loreto = V.run_experiment(
        without_loreto, seeds=V.N_SEEDS, budgets=(V.PRIMARY_BUDGET,)
    )
    f4 = {
        "random": compare(
            frame_no_loreto, V.PRIMARY_BUDGET, PRIMARY, "random", "decision_error_rate"
        ),
        "prevalence_proportional": compare(
            frame_no_loreto,
            V.PRIMARY_BUDGET,
            PRIMARY,
            "prevalence_proportional",
            "decision_error_rate",
        ),
    }
    f4_sign_flipped = (f4["random"]["mean_difference"] < 0) != (
        f1["mean_difference"] < 0
    )

    # --- F5: nuisance-parameter sweeps -----------------------------------
    robustness = []
    for icc in V.ROBUSTNESS_ICC:
        frame = V.run_experiment(
            universe, seeds=50, budgets=(V.PRIMARY_BUDGET,), icc=icc
        )
        cmp = compare(
            frame, V.PRIMARY_BUDGET, PRIMARY, "random", "decision_error_rate"
        )
        robustness.append({"parameter": "icc", "value": icc, **cmp})
    for half_life in V.ROBUSTNESS_HALF_LIFE:
        frame = V.run_experiment(
            universe, seeds=50, budgets=(V.PRIMARY_BUDGET,), half_life=half_life
        )
        cmp = compare(
            frame, V.PRIMARY_BUDGET, PRIMARY, "random", "decision_error_rate"
        )
        robustness.append(
            {"parameter": "recency_half_life_years", "value": half_life, **cmp}
        )
    f5_sign_flipped = any(
        (r["mean_difference"] < 0) != (f1["mean_difference"] < 0) for r in robustness
    )

    # --- F6: restrict scoring to regions the full data resolves ----------
    resolved = {k for k, v in truth.items() if v["resolved_at_95"]}
    frame_resolved = V.run_experiment(
        universe, seeds=V.N_SEEDS, budgets=(V.PRIMARY_BUDGET,), score_subset=resolved
    )
    f6 = compare(
        frame_resolved, V.PRIMARY_BUDGET, PRIMARY, "random", "decision_error_rate"
    )
    f6_sign_flipped = (f6["mean_difference"] < 0) != (f1["mean_difference"] < 0)

    # --- decision rules, applied mechanically ----------------------------
    qualifying = [
        strategy
        for strategy in ("adaptive_decision", "adaptive_variance", "adaptive_entropy")
        if primary(strategy, "random")["favours_strategy"]
        and primary(strategy, "prevalence_proportional")["favours_strategy"]
    ]
    if qualifying:
        best_default = min(
            qualifying,
            key=lambda s: next(
                r[("decision_error_rate")]
                for r in at_primary
                if r["strategy"] == s
            ),
        )
        default_validated = True
    else:
        best_default = "adaptive_decision"
        default_validated = False

    criteria = [
        {
            "id": "F1",
            "statement": "Adaptive(decision) does not beat random on decision-error rate.",
            "fired": not f1["favours_strategy"],
            "evidence": f1,
            "consequence": (
                "The adaptive strategy is not justified as a default on this "
                "evidence and the interface must say it failed."
            ),
        },
        {
            "id": "F2",
            "statement": (
                "Adaptive(decision) does not beat prevalence-proportional on "
                "decision-error rate."
            ),
            "fired": not f2["favours_strategy"],
            "evidence": f2,
            "consequence": (
                "The strongest simple heuristic is not demonstrably beaten."
            ),
        },
        {
            "id": "F3",
            "statement": "The objective does not matter: one strategy wins every metric.",
            "fired": single_winner,
            "evidence": {"metric_winners": winners},
            "consequence": (
                "The objective selector would be demoted from a headline choice, "
                "because presenting a choice that does not matter misleads."
            ),
        },
        {
            "id": "F4",
            "statement": "The result is driven by Loreto.",
            "fired": f4_sign_flipped,
            "evidence": f4,
            "consequence": "One region would be driving the headline finding.",
        },
        {
            "id": "F5",
            "statement": "The result is an artefact of ICC or the recency half-life.",
            "fired": f5_sign_flipped,
            "evidence": {"sweeps": robustness},
            "consequence": "The finding would depend on a nuisance parameter.",
        },
        {
            "id": "F6",
            "statement": "The result depends on the soft truth label.",
            "fired": f6_sign_flipped,
            "evidence": f6,
            "consequence": (
                "The finding would not hold on regions the full data actually "
                "resolves."
            ),
        },
    ]

    # --- EXPLORATORY, not pre-registered --------------------------------
    # The budget trend was not part of the analysis plan. It is reported
    # separately and labelled exploratory so it cannot be read as confirmatory.
    exploratory = []
    for budget in V.BUDGET_GRID:
        for strategy in (
            "adaptive_decision",
            "adaptive_variance",
            "adaptive_entropy",
        ):
            exploratory.append(
                {
                    **compare(
                        main_frame, budget, strategy, "random", "decision_error_rate"
                    ),
                    "note": "exploratory, not pre-registered",
                }
            )
        exploratory.append(
            {
                **compare(
                    main_frame,
                    budget,
                    "adaptive_decision",
                    "adaptive_entropy",
                    "decision_error_rate",
                ),
                "note": "exploratory, not pre-registered",
            }
        )
        # Baseline against baseline: is the intuitive "sample where prevalence
        # is highest" heuristic actually worse than allocating at random? Not
        # pre-registered - the plan only compared adaptive against baselines.
        exploratory.append(
            {
                **compare(
                    main_frame,
                    budget,
                    "random",
                    "prevalence_proportional",
                    "decision_error_rate",
                ),
                "note": "exploratory, not pre-registered",
            }
        )

    artefact = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "git_commit": git_commit(),
        "preregistration": "docs/PREREGISTRATION.md",
        "gene": "pfhrp2",
        "parameters": {
            "seeds": V.N_SEEDS,
            "budget_grid": list(V.BUDGET_GRID),
            "primary_budget": V.PRIMARY_BUDGET,
            "holdout_fraction": V.HOLDOUT_FRACTION,
            "bootstrap_resamples": V.BOOTSTRAP_RESAMPLES,
            "min_surveys_per_region": V.MIN_SURVEYS_PER_REGION,
            "icc": config.ICC,
            "recency_half_life_years": config.RECENCY_HALF_LIFE_YEARS,
            "prevalence_threshold": config.PREVALENCE_THRESHOLD,
            "decision_cutoff": 0.95,
        },
        "input_hashes": sources.input_hashes(),
        "universe": {
            "n_regions": len(universe),
            "n_surveys": sum(len(r) for r in universe),
            "n_tests": int(sum(sum(r.n) for r in universe)),
            "n_countries": len({r.country for r in universe}),
            "regions": [
                {
                    "region_id": r.region_id,
                    "country": r.country,
                    "admin1": r.admin1,
                    "n_surveys": len(r),
                    "n_tests": int(sum(r.n)),
                    "full_data_posterior_mean": truth[r.region_id]["posterior_mean"],
                    "full_data_above_threshold": truth[r.region_id]["above_threshold"],
                    "full_data_resolved_at_95": truth[r.region_id]["resolved_at_95"],
                }
                for r in universe
            ],
            "n_above_threshold": sum(
                1 for v in truth.values() if v["above_threshold"]
            ),
            "n_resolved_at_95": len(resolved),
        },
        "summary": summary,
        "comparisons": comparisons,
        "criteria": criteria,
        "metric_winners": winners,
        "exploratory_budget_trend": exploratory,
        "exploratory_warning": (
            "The budget-dependence of the best objective was not pre-registered. "
            "It is reported as exploratory and must not be read as a confirmatory "
            "test."
        ),
        "decision": {
            "qualifying_objectives": qualifying,
            "default_objective": best_default,
            "default_is_validated": default_validated,
            "rule": (
                "An objective becomes the default only if it beats BOTH random "
                "and prevalence-proportional on decision-error rate with a 95% "
                "bootstrap CI excluding zero. Otherwise the default stays "
                "'decision' and is labelled not validated."
            ),
        },
        "limitations": [
            "The universe is the 39 admin-1 regions with at least two usable "
            "pfhrp2 surveys. The strategy's intended use is largely in regions "
            "with thin or no evidence, which by construction cannot appear in a "
            "holdout. This is evidence about the allocation rule, not proof "
            "about the deployment setting.",
            "Ground truth is the full-data posterior, not an independent "
            "measurement. No gold standard for regional deletion prevalence "
            "exists. 'Truth' here means the best estimate from all available data.",
            "Revealed observations are drawn without replacement from each "
            "region's real held-out surveys, so they inherit whatever biases "
            "those surveys carry.",
            "Hidden surveys are re-dated to the mean year of the hidden set, so "
            "recency discounting of revealed data is approximate.",
            "Decision-error rate is coarse on 39 regions: one region is 2.6 "
            "percentage points, which limits the power of the primary endpoint.",
        ],
    }

    out = PROCESSED / "validation.json"
    out.write_text(json.dumps(artefact, indent=2, default=float))
    print(f"\nWrote {out} ({out.stat().st_size / 1024:.0f} KB)")

    main_frame.to_parquet(PROCESSED / "validation_runs.parquet", index=False)

    print("\n--- Falsification criteria ---")
    for criterion in criteria:
        print(f"  {criterion['id']}: {'FIRED' if criterion['fired'] else 'not fired'}"
              f"  — {criterion['statement']}")
    print(f"\nDefault objective: {best_default} "
          f"(validated: {default_validated})")
    print(f"Metric winners: {winners}")


if __name__ == "__main__":
    main()
