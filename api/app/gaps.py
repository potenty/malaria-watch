"""Surveillance gap prioritisation endpoint logic.

Weights are applied here, at request time, over the pipeline's stored
weight-independent components — so the interface can re-rank instantly and the
stored dataset never bakes in one weighting.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

PIPELINE = Path(__file__).resolve().parents[2] / "pipeline"
if str(PIPELINE) not in sys.path:
    sys.path.insert(0, str(PIPELINE))

from malariawatch import prioritise  # noqa: E402

from .models import (  # noqa: E402
    ComponentContribution,
    ComponentDefinition,
    GapRegion,
    GapsResponse,
    GapTypeSummary,
)
from .store import clean, store  # noqa: E402

UNAVAILABLE_REASONS = {
    "burden": (
        "Child-burden rasters are not yet wired up. When added, the layer will be MAP "
        "PfPR₂₋₁₀ — the P. falciparum parasite rate in children aged 2–10 — which is not "
        "under-5 mortality, and will be used as a relative ranking signal only."
    )
}

NOTES = [
    "Priority is a weighted mean of named components, each in [0, 1] with a published "
    "formula. Every component reports the specific data that produced it.",
    "A region with no usable evidence scores the maximum evidence deficit, not the "
    "minimum. Absence of data is a reason to look, never a reason to relax.",
    "Gap type is a categorical finding, not a score: whether each evidence stream "
    "reaches a region is stated directly, because a region that is sequenced but never "
    "surveyed is a specific and differently-actionable gap from one that is neither.",
    "Child-burden weighting defaults to zero, so the unweighted ranking is the reference "
    "view. Components without data contribute nothing and the remaining weights "
    "renormalise.",
    "Scores rank regions against one another. They are not probabilities of deletion, "
    "and they are not forecasts.",
]


def build_gaps(
    gene: str = "pfhrp2",
    overrides: dict[str, float] | None = None,
    limit: int | None = None,
    gap_type: str | None = None,
) -> GapsResponse:
    components = store.gap_components
    components = components[components["gene"] == gene]
    regions = store.regions.set_index("region_id")

    weights = prioritise.Weights.default()
    if overrides:
        weights = weights.with_overrides(overrides)
    is_default = weights.values == prioritise.Weights.default().values

    scored_rows: list[tuple[float, pd.Series, dict]] = []
    for _, row in components.iterrows():
        scored = prioritise.score(row, weights)
        scored_rows.append((scored["priority_score"], row, scored))

    scored_rows.sort(key=lambda item: item[0], reverse=True)

    out: list[GapRegion] = []
    for rank, (priority, row, scored) in enumerate(scored_rows, start=1):
        if gap_type and row["gap_type"] != gap_type:
            continue
        region_id = row["region_id"]
        region = regions.loc[region_id] if region_id in regions.index else None
        out.append(
            GapRegion(
                region_id=region_id,
                country=str(region["country"]) if region is not None else "",
                admin1=str(region["admin1"]) if region is not None else "",
                centroid_lat=float(region["centroid_lat"]) if region is not None else 0.0,
                centroid_lon=float(region["centroid_lon"]) if region is not None else 0.0,
                gap_type=row["gap_type"],
                gap_type_label=prioritise.GAP_TYPE_LABELS[row["gap_type"]],
                gap_type_explanation=prioritise.GAP_TYPE_EXPLANATIONS[row["gap_type"]],
                has_survey_evidence=bool(row["has_survey_evidence"]),
                has_genomic_samples=bool(row["has_genomic_samples"]),
                evidence_class=row["evidence_class"],
                priority_score=priority,
                rank=rank,
                effective_weight_total=scored["effective_weight_total"],
                components=[
                    ComponentContribution(
                        **{
                            k: v
                            for k, v in c.items()
                            if k not in ("formula", "rationale")
                        }
                    )
                    for c in scored["components"]
                ],
                rationale=prioritise.rationale(row, scored),
                n_effective=clean(row["n_effective"]),
                last_evidence_year=clean(row["last_evidence_year"]),
                n_neighbours=int(row["n_neighbours"]),
                neighbourhood_top_region=clean(row["neighbourhood_top_region"]),
                neighbours=store.adjacency.get(row["region_id"], []),
            )
        )
        if limit and len(out) >= limit:
            break

    type_counts = components["gap_type"].value_counts().to_dict()
    gap_types = [
        GapTypeSummary(
            gap_type=key,
            label=prioritise.GAP_TYPE_LABELS[key],
            explanation=prioritise.GAP_TYPE_EXPLANATIONS[key],
            count=int(type_counts.get(key, 0)),
        )
        for key in (
            prioritise.GAP_GENOMIC_ONLY,
            prioritise.GAP_SURVEY_ONLY,
            prioritise.GAP_NO_EVIDENCE,
            prioritise.GAP_BOTH_STREAMS,
        )
    ]

    return GapsResponse(
        gene=gene,
        weights=weights.values,
        weights_are_default=is_default,
        definitions=[
            ComponentDefinition(
                key=c.key,
                label=c.label,
                formula=c.formula,
                rationale=c.rationale,
                default_weight=c.default_weight,
                available=c.available,
                unavailable_reason=UNAVAILABLE_REASONS.get(c.key),
            )
            for c in prioritise.COMPONENTS
        ],
        gap_types=gap_types,
        regions=out,
        notes=NOTES,
    )
