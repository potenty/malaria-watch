"""Map layers and rule-based alerts.

The central rendering rule lives here: a region whose evidence is insufficient
is never placed on the prevalence colour ramp, so it cannot be read as low risk.
"""

from __future__ import annotations

import pandas as pd

from .gaps import build_gaps
from .models import (
    Alert,
    EvidenceDetail,
    Gene,
    MapFeatureValue,
    MapLayer,
    MapLayerResponse,
)
from .store import GENES, clean, clean_int, store

# The gap typology is a 2x2 of two independent evidence streams, so it is
# encoded compositionally rather than as four arbitrary hues: fill carries
# whether a prevalence survey reaches the region, texture carries whether
# genomic sampling does. Four hues in this palette could not be made
# colourblind-safe without borrowing the amber->red signal ramp, which is
# reserved for credible evidence above threshold.
SURVEY_FILL = "#14b8a6"
NO_SURVEY_FILL = "#334155"

GAP_TYPE_ENCODING = {
    "both_streams": (SURVEY_FILL, "dots"),
    "survey_only": (SURVEY_FILL, "none"),
    "genomic_only": (NO_SURVEY_FILL, "dots"),
    "no_evidence": (NO_SURVEY_FILL, "none"),
}

GAP_TYPE_COLOURS = {k: v[0] for k, v in GAP_TYPE_ENCODING.items()}

GAP_TYPE_SHORT = {
    "genomic_only": "Sequenced, never surveyed",
    "survey_only": "Surveyed, no genomics",
    "no_evidence": "Neither stream",
    "both_streams": "Both streams",
}

GAP_TYPE_READING = {
    "both_streams": "Prevalence survey and genomic sampling both reach it",
    "survey_only": "A prevalence survey reaches it; no genomic sampling",
    "genomic_only": "Genomic sampling reaches it; no usable prevalence survey",
    "no_evidence": "Neither stream reaches it — not low risk, simply unmeasured",
}

GENE_LABELS = {"pfhrp2": "pfhrp2", "pfhrp3": "pfhrp3", "dual": "pfhrp2 + pfhrp3"}

OFF_RAMP_CLASSES = {"insufficient_evidence", "detection_only"}

HATCH_NOTE = (
    "Regions shown in neutral hatch have insufficient evidence — this is not a "
    "finding of low risk."
)


def _on_ramp(evidence_class: str | None) -> bool:
    return evidence_class is not None and evidence_class not in OFF_RAMP_CLASSES


def _evidence_index(gene: str) -> dict[str, dict]:
    """Per-region evidence summary used for hover detail and the gap layers."""
    gaps = build_gaps(gene=gene)
    regions = store.regions.set_index("region_id")
    pf7 = store.pf7_calls[store.pf7_calls["gene"] == gene].set_index("region_id")
    mtm = store.estimates[
        (store.estimates["stream"] == "who_mtm") & (store.estimates["gene"] == gene)
    ].set_index("region_id")

    index: dict[str, dict] = {}
    for region in gaps.regions:
        rid = region.region_id
        row = regions.loc[rid] if rid in regions.index else None
        est = mtm.loc[rid] if rid in mtm.index else None
        calls = pf7.loc[rid] if rid in pf7.index else None
        drivers = [
            c for c in region.components if c.contribution not in (None, 0)
        ]
        drivers.sort(key=lambda c: c.contribution or 0, reverse=True)
        index[rid] = {
            "gap_type": region.gap_type,
            "gap_type_label": region.gap_type_label,
            "priority_score": region.priority_score,
            "evidence_class": region.evidence_class,
            "last_evidence_year": region.last_evidence_year,
            "top_driver": (
                f"{drivers[0].label}: {drivers[0].basis}" if drivers else None
            ),
            "detail": EvidenceDetail(
                country=str(row["country"]) if row is not None else "",
                admin1=str(row["admin1"]) if row is not None else "",
                gap_type=region.gap_type,
                gap_type_label=region.gap_type_label,
                observed_frequency=clean(est["observed_frequency"]) if est is not None else None,
                posterior_mean=clean(est["posterior_mean"]) if est is not None else None,
                ci_lower=clean(est["ci_lower"]) if est is not None else None,
                ci_upper=clean(est["ci_upper"]) if est is not None else None,
                n_tested=clean(est["n"]) if est is not None else None,
                n_effective=clean(est["n_effective"]) if est is not None else None,
                n_genomic_samples=clean_int(calls["n_samples"]) if calls is not None else None,
                n_uncallable=clean_int(calls["n_uncallable"]) if calls is not None else None,
                callability_rate=clean(calls["callability_rate"]) if calls is not None else None,
                last_evidence_year=region.last_evidence_year,
                priority_score=region.priority_score,
                evidence_class=region.evidence_class,
                top_driver=(
                    f"{drivers[0].label}: {drivers[0].basis}" if drivers else None
                ),
            ),
        }
    return index


def build_layer(layer: MapLayer, gene: Gene) -> MapLayerResponse:
    regions = store.regions
    values: list[MapFeatureValue] = []
    evidence = _evidence_index(gene if layer not in GENES else layer)

    def detail_for(region_id: str):
        return evidence.get(region_id, {}).get("detail")

    if layer == "gap_type":
        for _, row in regions.iterrows():
            info = evidence.get(row["region_id"], {})
            gap_type = info.get("gap_type", "no_evidence")
            values.append(
                MapFeatureValue(
                    region_id=row["region_id"],
                    value=None,
                    evidence_class=info.get("evidence_class"),
                    kind="observed",
                    label=GAP_TYPE_SHORT.get(gap_type, "Unknown"),
                    on_colour_ramp=True,
                    category=gap_type,
                    detail=detail_for(row["region_id"]),
                )
            )
        counts: dict[str, int] = {}
        for v in values:
            counts[v.category or "no_evidence"] = counts.get(v.category or "no_evidence", 0) + 1
        return MapLayerResponse(
            layer="gap_type",
            gene=gene,
            title="Which evidence streams reach each region",
            description=(
                "Prevalence surveys and genomic surveillance are concentrated in "
                "different places. A region that is sequenced but never surveyed is a "
                "specific and differently-actionable gap from one that is neither. "
                "Fill shows whether a prevalence survey reaches the region; the dot "
                "overlay shows whether genomic sampling does."
            ),
            unit="evidence streams present",
            kind="observed",
            values=values,
            categorical=True,
            legend=[
                {
                    "category": key,
                    "colour": GAP_TYPE_ENCODING[key][0],
                    "texture": GAP_TYPE_ENCODING[key][1],
                    "label": GAP_TYPE_SHORT[key],
                    "reading": GAP_TYPE_READING[key],
                    "count": str(counts.get(key, 0)),
                }
                for key in ("both_streams", "genomic_only", "survey_only", "no_evidence")
            ],
            legend_note=(
                f"Only {counts.get('both_streams', 0)} regions carry both streams."
            ),
        )

    if layer == "priority":
        for _, row in regions.iterrows():
            info = evidence.get(row["region_id"], {})
            score = info.get("priority_score")
            values.append(
                MapFeatureValue(
                    region_id=row["region_id"],
                    value=score,
                    evidence_class=info.get("evidence_class"),
                    kind="estimate",
                    label=(
                        f"Priority {score:.3f} — {info.get('top_driver', '')}"
                        if score is not None
                        else "Not scored"
                    ),
                    on_colour_ramp=score is not None,
                    detail=detail_for(row["region_id"]),
                )
            )
        return MapLayerResponse(
            layer="priority",
            gene=gene,
            title="Surveillance priority",
            description=(
                "Weighted mean of the gap-score components under the default framework. "
                "Ranks regions against one another; not a prevalence estimate."
            ),
            unit="priority score",
            kind="estimate",
            values=values,
            legend_note=HATCH_NOTE,
        )

    if layer in GENES:
        gene = layer  # type: ignore[assignment]
        for _, row in regions.iterrows():
            est = store.estimate_for(row["region_id"], gene, "who_mtm")
            if est is None:
                values.append(
                    MapFeatureValue(
                        region_id=row["region_id"],
                        value=None,
                        evidence_class="insufficient_evidence",
                        kind="estimate",
                        label="No usable prevalence survey",
                        on_colour_ramp=False,
                        detail=detail_for(row["region_id"]),
                    )
                )
                continue
            evidence_class = est["evidence_class"]
            posterior = clean(est["posterior_mean"])
            on_ramp = _on_ramp(evidence_class) and posterior is not None
            if posterior is None:
                label = (
                    "Deletions confirmed, but no usable denominator"
                    if clean_int(est["k"]) > 0
                    else "Insufficient evidence"
                )
            else:
                label = f"{posterior * 100:.1f}% estimated (95% CrI {clean(est['ci_lower']) * 100:.1f}–{clean(est['ci_upper']) * 100:.1f}%)"
            values.append(
                MapFeatureValue(
                    region_id=row["region_id"],
                    value=posterior,
                    evidence_class=evidence_class,
                    kind="estimate",
                    label=label,
                    on_colour_ramp=on_ramp,
                    detail=detail_for(row["region_id"]),
                )
            )
        return MapLayerResponse(
            layer=layer,
            gene=gene,
            title=f"{GENE_LABELS[gene]} deletion prevalence",
            description=(
                "Beta-Binomial posterior mean from WHO Malaria Threats Map surveys, "
                "cluster-adjusted and recency-discounted. An estimate, not a measurement."
            ),
            unit="proportion of tested samples",
            kind="estimate",
            values=values,
            legend_note=HATCH_NOTE,
        )

    if layer == "sample_density":
        for _, row in regions.iterrows():
            pf7 = store.pf7_for(row["region_id"], gene)
            n = clean_int(pf7["n_samples"]) if pf7 is not None else 0
            values.append(
                MapFeatureValue(
                    region_id=row["region_id"],
                    value=float(n) if n else None,
                    evidence_class=None,
                    kind="observed",
                    label=f"{n} genomic samples",
                    on_colour_ramp=n > 0,
                    detail=detail_for(row["region_id"]),
                )
            )
        return MapLayerResponse(
            layer=layer,
            gene=gene,
            title="Genomic sample density",
            description="Analysis-set MalariaGEN Pf7 samples per admin-1 region.",
            unit="samples",
            kind="observed",
            values=values,
            legend_note="Sample count is not evidence of deletion prevalence.",
        )

    if layer == "coverage":
        for _, row in regions.iterrows():
            pf7 = store.pf7_for(row["region_id"], gene)
            rate = clean(pf7["callability_rate"]) if pf7 is not None else None
            label = (
                f"{rate * 100:.0f}% of calls resolved"
                if rate is not None
                else "No genomic samples"
            )
            values.append(
                MapFeatureValue(
                    region_id=row["region_id"],
                    value=rate,
                    evidence_class=None,
                    kind="observed",
                    label=label,
                    on_colour_ramp=rate is not None,
                    detail=detail_for(row["region_id"]),
                )
            )
        return MapLayerResponse(
            layer=layer,
            gene=gene,
            title=f"{GENE_LABELS[gene]} genotype callability",
            description=(
                "Share of Pf7 samples that produced a genotype call. Uncallable samples "
                "are not evidence of an intact gene."
            ),
            unit="proportion of samples called",
            kind="observed",
            values=values,
            legend_note="Low callability means unresolved data, not absence of deletions.",
        )

    if layer == "uncertainty":
        for _, row in regions.iterrows():
            est = store.estimate_for(row["region_id"], gene, "who_mtm")
            width = clean(est["ci_width"]) if est is not None else None
            label = (
                f"95% CrI spans {width * 100:.1f} percentage points"
                if width is not None
                else "No usable prevalence survey"
            )
            values.append(
                MapFeatureValue(
                    region_id=row["region_id"],
                    value=width,
                    evidence_class=est["evidence_class"] if est is not None else "insufficient_evidence",
                    kind="estimate",
                    label=label,
                    on_colour_ramp=width is not None,
                    detail=detail_for(row["region_id"]),
                )
            )
        return MapLayerResponse(
            layer=layer,
            gene=gene,
            title=f"{GENE_LABELS[gene]} estimate uncertainty",
            description=(
                "Width of the 95% credible interval. Wider means the available evidence "
                "constrains prevalence less."
            ),
            unit="credible-interval width",
            kind="estimate",
            values=values,
            legend_note=HATCH_NOTE,
        )

    # coverage_mismatch
    for _, row in regions.iterrows():
        has_survey = bool(row["has_mtm_survey"])
        has_genomic = bool(row["has_pf7_samples"])
        if has_survey and has_genomic:
            value, label = 3.0, "Both prevalence survey and genomic sampling"
        elif has_survey:
            value, label = 2.0, "Prevalence survey only — no genomic surveillance"
        elif has_genomic:
            value, label = 1.0, "Genomic sampling only — no usable prevalence survey"
        else:
            value, label = 0.0, "Neither"
        values.append(
            MapFeatureValue(
                region_id=row["region_id"],
                value=value,
                evidence_class=None,
                kind="observed",
                label=label,
                on_colour_ramp=True,
                detail=detail_for(row["region_id"]),
            )
        )
    return MapLayerResponse(
        layer="coverage_mismatch",
        gene=gene,
        title="Evidence-stream coverage mismatch",
        description=(
            "Which evidence streams reach each region. Prevalence surveys and genomic "
            "surveillance are concentrated in different places."
        ),
        unit="category",
        kind="observed",
        values=values,
        legend_note="Only 24 admin-1 regions carry both streams.",
    )


def build_alerts(limit: int) -> list[Alert]:
    """Derive alerts from explicit rules over the processed data."""
    alerts: list[Alert] = []
    regions = store.regions.set_index("region_id")
    threshold = store.manifest["parameters"]["prevalence_threshold"]

    def region_name(region_id: str) -> str:
        if region_id in regions.index:
            row = regions.loc[region_id]
            return f"{row['admin1']}, {row['country']}"
        return region_id

    # Rule 1 — credible signal above the WHO action threshold.
    mtm = store.mtm_estimates
    signal = mtm[
        (mtm["gene"] == "pfhrp2")
        & (mtm["p_above_threshold"].notna())
        & (mtm["p_above_threshold"] >= 0.95)
        & (mtm["evidence_class"].isin(["sufficient", "limited"]))
    ].sort_values("p_above_threshold", ascending=False)
    for _, row in signal.iterrows():
        alerts.append(
            Alert(
                alert_id=f"signal:{row['region_id']}",
                severity="signal",
                region_id=row["region_id"],
                title=f"pfhrp2 deletions credibly above {threshold:.0%} in {region_name(row['region_id'])}",
                detail=(
                    f"Posterior mean {row['posterior_mean']:.1%} "
                    f"(95% CrI {row['ci_lower']:.1%}–{row['ci_upper']:.1%}) from "
                    f"{int(row['n'])} tested across {int(row['n_surveys'])} survey(s). "
                    "Estimated, not observed."
                ),
                rule=f"P(prevalence > {threshold:.0%}) >= 0.95 with usable survey evidence",
                evidence={
                    "p_above_threshold": clean(row["p_above_threshold"]),
                    "posterior_mean": clean(row["posterior_mean"]),
                    "n_tested": clean(row["n"]),
                    "n_deleted": clean(row["k"]),
                    "mean_survey_year": clean(row["mean_survey_year"]),
                },
            )
        )

    # Rule 2 — deletions detected but no usable denominator.
    detection_only = mtm[
        (mtm["gene"] == "pfhrp2")
        & (mtm["evidence_class"] == "detection_only")
        & (mtm["k"] > 0)
    ].sort_values("k", ascending=False)
    for _, row in detection_only.iterrows():
        alerts.append(
            Alert(
                alert_id=f"gap:detection:{row['region_id']}",
                severity="gap",
                region_id=row["region_id"],
                title=f"pfhrp2 deletions confirmed in {region_name(row['region_id'])} without usable prevalence evidence",
                detail=(
                    f"{int(row['k'])} deletion(s) reported, but every survey here is "
                    "excluded from prevalence estimation or below the minimum sample "
                    "size. Prevalence cannot be estimated — this is not a low-risk finding."
                ),
                rule="Confirmed deletions present while all surveys are excluded or under-powered",
                evidence={
                    "n_deleted": clean(row["k"]),
                    "n_tested": clean(row["n"]),
                    "excluded_surveys": clean(row["excluded_surveys"]),
                },
            )
        )

    # Rule 3 — genomic surveillance exists but cannot resolve genotypes.
    pf7 = store.pf7_calls
    poor = pf7[
        (pf7["gene"] == "pfhrp2")
        & (pf7["n_samples"] >= 50)
        & (pf7["callability_rate"] < 0.5)
    ].sort_values("n_samples", ascending=False)
    for _, row in poor.iterrows():
        alerts.append(
            Alert(
                alert_id=f"quality:{row['region_id']}",
                severity="quality",
                region_id=row["region_id"],
                title=f"Majority of pfhrp2 calls unresolved in {region_name(row['region_id'])}",
                detail=(
                    f"{int(row['n_uncallable'])} of {int(row['n_samples'])} samples produced "
                    f"no pfhrp2 call ({row['callability_rate']:.0%} resolved). Unresolved "
                    "calls are not evidence of intact genes."
                ),
                rule="Pf7 samples >= 50 and callability < 50%",
                evidence={
                    "n_samples": clean_int(row["n_samples"]),
                    "n_uncallable": clean_int(row["n_uncallable"]),
                    "callability_rate": clean(row["callability_rate"]),
                    "last_year": clean(row["last_year"]),
                },
            )
        )

    # Rule 4 — genomic sampling with no prevalence survey at all.
    orphan = store.regions[
        store.regions["has_pf7_samples"].astype(bool)
        & ~store.regions["has_mtm_survey"].astype(bool)
    ]
    counts = (
        store.pf7_calls[store.pf7_calls["gene"] == "pfhrp2"]
        .set_index("region_id")["n_samples"]
        .to_dict()
    )
    orphan = sorted(
        orphan["region_id"], key=lambda r: counts.get(r, 0), reverse=True
    )
    for region_id in orphan:
        alerts.append(
            Alert(
                alert_id=f"gap:nosurvey:{region_id}",
                severity="gap",
                region_id=region_id,
                title=f"No usable deletion survey in {region_name(region_id)}",
                detail=(
                    f"{counts.get(region_id, 0)} genomic samples exist here, but no survey "
                    "can support a prevalence estimate. Deletion prevalence is unknown."
                ),
                rule="Genomic samples present and no survey usable for prevalence",
                evidence={"n_genomic_samples": counts.get(region_id, 0)},
            )
        )

    severity_rank = {"signal": 0, "gap": 1, "quality": 2}
    alerts.sort(key=lambda a: severity_rank[a.severity])
    return alerts[:limit]
