"""Surveillance gap identification: transparent, decomposable prioritisation.

Two separate things live here, and they are deliberately not conflated:

1. **Gap type** — a categorical, explainable statement of *what kind* of gap a
   region has. A region with genomic sampling but no usable prevalence survey is
   a specific, nameable gap, not merely a region with a middling score.
2. **Priority score** — a weighted sum of named components, each in [0, 1] with
   a published formula.

The pipeline stores only the **component values**, which are weight-independent.
Weights are applied at request time, so the interface can re-rank instantly and
the stored dataset never bakes in one particular weighting.

No component is a black box: every one returns its value, the inputs that
produced it, and a sentence explaining itself.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace

import geopandas as gpd
import pandas as pd

from . import config, vocab

# --- gap typology ---------------------------------------------------------

#: Which evidence streams reach a region. The 24-of-97 overlap finding is
#: represented here as a first-class category rather than an emergent score.
GAP_BOTH_STREAMS = "both_streams"
GAP_GENOMIC_ONLY = "genomic_only"
GAP_SURVEY_ONLY = "survey_only"
GAP_NO_EVIDENCE = "no_evidence"

GAP_TYPE_LABELS = {
    GAP_BOTH_STREAMS: "Both evidence streams present",
    GAP_GENOMIC_ONLY: "Genomic sampling only — deletion prevalence never surveyed",
    GAP_SURVEY_ONLY: "Prevalence survey only — no genomic surveillance",
    GAP_NO_EVIDENCE: "No usable evidence from either stream",
}

GAP_TYPE_EXPLANATIONS = {
    GAP_BOTH_STREAMS: (
        "Both a usable prevalence survey and genomic sampling reach this region, so "
        "deletion frequency and surveillance capacity can be assessed together."
    ),
    GAP_GENOMIC_ONLY: (
        "Parasites from this region have been sequenced, but no survey here can support "
        "a deletion-prevalence estimate. Sequencing effort already exists and could be "
        "paired with a targeted deletion survey at comparatively low marginal cost."
    ),
    GAP_SURVEY_ONLY: (
        "Deletion prevalence has been surveyed here, but no genomic surveillance reaches "
        "the region, so the survey finding cannot be corroborated or characterised "
        "genomically, and emerging change would not be detected."
    ),
    GAP_NO_EVIDENCE: (
        "Neither a usable prevalence survey nor genomic sampling reaches this region. "
        "Deletion prevalence here is unknown, which is not the same as low."
    ),
}


def classify_gap_type(has_survey: bool, has_genomic: bool) -> str:
    if has_survey and has_genomic:
        return GAP_BOTH_STREAMS
    if has_genomic:
        return GAP_GENOMIC_ONLY
    if has_survey:
        return GAP_SURVEY_ONLY
    return GAP_NO_EVIDENCE


# --- component definitions -------------------------------------------------


@dataclass(frozen=True)
class ComponentSpec:
    """A scoring component: what it measures and how it is computed."""

    key: str
    label: str
    formula: str
    rationale: str
    default_weight: float
    #: False when the underlying data are not wired up yet. An unavailable
    #: component contributes nothing and the weights renormalise over the rest.
    available: bool = True


COMPONENTS: tuple[ComponentSpec, ...] = (
    ComponentSpec(
        key="uncertainty",
        label="Estimate uncertainty",
        formula="95% credible-interval width, divided by 1.0 and clipped to [0, 1]",
        rationale=(
            "A wide interval means the available evidence barely constrains prevalence, "
            "so additional samples buy a lot of information."
        ),
        default_weight=0.25,
    ),
    ComponentSpec(
        key="signal",
        label="Deletion signal",
        formula="P(prevalence > 5%) from the posterior",
        rationale=(
            "The credible probability that this region is above the WHO threshold at "
            "which switching away from HRP2-only RDTs is considered."
        ),
        default_weight=0.25,
    ),
    ComponentSpec(
        key="evidence_deficit",
        label="Evidence deficit",
        formula="1 − min(1, effective sample size ÷ 100); 1.0 when there is no usable survey",
        rationale=(
            "How far the region falls short of a sample size that could support a "
            "confident estimate. Regions with no usable evidence score the maximum — "
            "absence of data is a reason to look, never a reason to relax."
        ),
        default_weight=0.2,
    ),
    ComponentSpec(
        key="staleness",
        label="Evidence age",
        formula="(reference year − most recent evidence year) ÷ 20, clipped to [0, 1]",
        rationale=(
            "Deletion prevalence is not static, so old evidence may no longer describe "
            "the present. Complements the recency discount applied inside the estimate: "
            "this term captures 'nothing has been looked at recently', the discount "
            "captures 'what we found is no longer strong evidence'."
        ),
        default_weight=0.15,
    ),
    ComponentSpec(
        key="neighbourhood",
        label="Neighbouring signal",
        formula="0.8 × max P(prevalence > 5%) among regions sharing a border",
        rationale=(
            "Deletions spread spatially, so a credible signal next door raises the value "
            "of looking here, particularly where this region has little evidence of its own."
        ),
        default_weight=0.1,
    ),
    ComponentSpec(
        key="callability_deficit",
        label="Unresolved genotype calls",
        formula="Share of genomic samples that produced no genotype call",
        rationale=(
            "Sequencing that cannot resolve the locus yields no evidence either way. A "
            "region can look well-sampled while producing almost no usable calls."
        ),
        default_weight=0.05,
    ),
    ComponentSpec(
        key="burden",
        label="Child malaria burden",
        formula=(
            "Normalised rank of the region's child-burden indicator "
            "(MAP PfPR₂₋₁₀: parasite rate in children aged 2–10)"
        ),
        rationale=(
            "A false-negative RDT is most consequential where many children are at risk, "
            "so a moderate deletion signal among many at-risk children may warrant more "
            "attention than a stronger signal among few. Relative ranking only."
        ),
        default_weight=0.0,
        available=False,
    ),
)

COMPONENTS_BY_KEY = {c.key: c for c in COMPONENTS}

#: Effective sample size treated as adequate for a confident estimate.
EVIDENCE_TARGET_N = 100.0

#: Years over which evidence age saturates the staleness component.
STALENESS_SATURATION_YEARS = 20.0

#: Decay applied to a neighbour's signal before it counts here.
NEIGHBOUR_DECAY = 0.8


@dataclass(frozen=True)
class Weights:
    """A weighting over the components.

    ``burden`` defaults to 0.0 so the unweighted view is the reference and the
    layer can be wired up later without changing any ranking by default.
    """

    values: dict[str, float] = field(
        default_factory=lambda: {c.key: c.default_weight for c in COMPONENTS}
    )

    @classmethod
    def default(cls) -> "Weights":
        return cls()

    def with_overrides(self, overrides: dict[str, float]) -> "Weights":
        merged = dict(self.values)
        for key, value in overrides.items():
            if key in COMPONENTS_BY_KEY and value is not None:
                merged[key] = max(0.0, float(value))
        return replace(self, values=merged)


# --- adjacency -------------------------------------------------------------


def build_adjacency(admin1: gpd.GeoDataFrame, region_ids: set[str]) -> dict[str, list[str]]:
    """Regions sharing a border, for the neighbourhood component."""
    subset = admin1[admin1["region_id"].isin(region_ids)][
        ["region_id", "geometry"]
    ].reset_index(drop=True)
    joined = gpd.sjoin(
        subset, subset, how="inner", predicate="touches", lsuffix="a", rsuffix="b"
    )
    adjacency: dict[str, list[str]] = {rid: [] for rid in subset["region_id"]}
    for _, row in joined.iterrows():
        a, b = row["region_id_a"], row["region_id_b"]
        if a != b and b not in adjacency[a]:
            adjacency[a].append(b)
    return adjacency


# --- component computation -------------------------------------------------


def build_components(
    regions: pd.DataFrame,
    estimates: pd.DataFrame,
    pf7_calls: pd.DataFrame,
    adjacency: dict[str, list[str]],
    gene: str = "pfhrp2",
) -> pd.DataFrame:
    """Weight-independent component values, one row per region.

    Stored by the pipeline; weights are applied at request time.
    """
    mtm = estimates[(estimates["stream"] == "who_mtm") & (estimates["gene"] == gene)]
    mtm_by_region = {r["region_id"]: r for _, r in mtm.iterrows()}
    pf7_by_region = {
        r["region_id"]: r
        for _, r in pf7_calls[pf7_calls["gene"] == gene].iterrows()
    }

    # Neighbour signal needs every region's own signal first.
    own_signal = {
        rid: float(row["p_above_threshold"])
        for rid, row in mtm_by_region.items()
        if pd.notna(row.get("p_above_threshold"))
    }

    rows: list[dict] = []
    for _, region in regions.iterrows():
        region_id = region["region_id"]
        est = mtm_by_region.get(region_id)
        pf7 = pf7_by_region.get(region_id)

        has_survey = bool(region["has_mtm_survey"])
        has_genomic = bool(region["has_pf7_samples"])
        gap_type = classify_gap_type(has_survey, has_genomic)

        # --- uncertainty
        ci_width = (
            float(est["ci_width"])
            if est is not None and pd.notna(est.get("ci_width"))
            else None
        )
        if ci_width is None:
            # No estimate at all: prevalence is entirely unconstrained here.
            uncertainty = 1.0
            uncertainty_basis = "no usable prevalence estimate, so prevalence is unconstrained"
        else:
            uncertainty = min(1.0, ci_width)
            uncertainty_basis = f"95% credible interval spans {ci_width * 100:.1f} percentage points"

        # --- signal
        p_above = own_signal.get(region_id)
        signal = p_above if p_above is not None else 0.0
        signal_basis = (
            f"P(prevalence > 5%) = {p_above:.3f}"
            if p_above is not None
            else "no usable estimate, so no signal can be computed"
        )

        # --- evidence deficit
        n_eff = (
            float(est["n_effective"])
            if est is not None and pd.notna(est.get("n_effective"))
            else 0.0
        )
        evidence_deficit = 1.0 - min(1.0, n_eff / EVIDENCE_TARGET_N)
        evidence_basis = (
            f"effective sample size {n_eff:.1f} against a target of {EVIDENCE_TARGET_N:.0f}"
            if n_eff > 0
            else "no survey evidence usable for prevalence estimation"
        )

        # --- staleness
        last_years = [
            int(y)
            for y in (
                est["mean_survey_year"] if est is not None else None,
                pf7["last_year"] if pf7 is not None else None,
            )
            if y is not None and pd.notna(y)
        ]
        last_year = max(last_years) if last_years else None
        if last_year is None:
            staleness = 1.0
            staleness_basis = "no dated evidence of any kind"
        else:
            age = max(0, config.REFERENCE_YEAR - last_year)
            staleness = min(1.0, age / STALENESS_SATURATION_YEARS)
            staleness_basis = f"most recent evidence is from {last_year}, {age} years ago"

        # --- neighbourhood
        neighbours = adjacency.get(region_id, [])
        neighbour_signals = {n: own_signal[n] for n in neighbours if n in own_signal}
        if neighbour_signals:
            top_neighbour = max(neighbour_signals, key=lambda k: neighbour_signals[k])
            neighbourhood = NEIGHBOUR_DECAY * neighbour_signals[top_neighbour]
            neighbourhood_basis = (
                f"bordering region with the strongest signal has "
                f"P(prevalence > 5%) = {neighbour_signals[top_neighbour]:.2f}"
            )
        else:
            neighbourhood = 0.0
            top_neighbour = None
            neighbourhood_basis = (
                f"{len(neighbours)} bordering region(s), none with a usable estimate"
                if neighbours
                else "no bordering region in the dataset"
            )

        # --- callability deficit
        if pf7 is not None and pd.notna(pf7.get("callability_rate")):
            callability_deficit = 1.0 - float(pf7["callability_rate"])
            callability_basis = (
                f"{int(pf7['n_uncallable'])} of {int(pf7['n_samples'])} genomic samples "
                f"produced no genotype call"
            )
        else:
            callability_deficit = 0.0
            callability_basis = "no genomic samples, so callability does not apply"

        rows.append(
            {
                "region_id": region_id,
                "gene": gene,
                "gap_type": gap_type,
                "has_survey_evidence": has_survey,
                "has_genomic_samples": has_genomic,
                "evidence_class": (
                    est["evidence_class"] if est is not None else vocab.EVIDENCE_INSUFFICIENT
                ),
                "uncertainty": uncertainty,
                "uncertainty_basis": uncertainty_basis,
                "signal": signal,
                "signal_basis": signal_basis,
                "evidence_deficit": evidence_deficit,
                "evidence_deficit_basis": evidence_basis,
                "staleness": staleness,
                "staleness_basis": staleness_basis,
                "neighbourhood": neighbourhood,
                "neighbourhood_basis": neighbourhood_basis,
                "neighbourhood_top_region": top_neighbour,
                "callability_deficit": callability_deficit,
                "callability_deficit_basis": callability_basis,
                # Not yet wired: the rasters are a later phase. Null rather than
                # zero, so an unavailable component is distinguishable from a
                # genuinely zero one.
                "burden": None,
                "burden_basis": "child-burden layer not yet wired up",
                "n_effective": n_eff,
                "last_evidence_year": last_year,
                "n_neighbours": len(neighbours),
            }
        )

    return pd.DataFrame.from_records(rows)


def score(components: pd.Series, weights: Weights) -> dict[str, object]:
    """Apply weights to one region's components.

    Components whose value is null are unavailable and are excluded; the
    remaining weights renormalise, so wiring up a component later cannot
    silently rescale every score.
    """
    contributions: list[dict[str, object]] = []
    usable_weight = 0.0
    total = 0.0

    for spec in COMPONENTS:
        value = components.get(spec.key)
        weight = weights.values.get(spec.key, spec.default_weight)
        unavailable = value is None or pd.isna(value)
        if not unavailable and weight > 0:
            usable_weight += weight
            total += weight * float(value)
        contributions.append(
            {
                "key": spec.key,
                "label": spec.label,
                "value": None if unavailable else round(float(value), 4),
                "weight": round(weight, 4),
                "contribution": (
                    None if unavailable or weight <= 0 else round(weight * float(value), 4)
                ),
                "available": not unavailable,
                "basis": components.get(f"{spec.key}_basis"),
                "formula": spec.formula,
                "rationale": spec.rationale,
            }
        )

    priority = total / usable_weight if usable_weight > 0 else 0.0
    for contribution in contributions:
        raw = contribution["contribution"]
        contribution["normalised_contribution"] = (
            None if raw is None or usable_weight <= 0 else round(raw / usable_weight, 4)
        )

    return {
        "priority_score": round(priority, 4),
        "effective_weight_total": round(usable_weight, 4),
        "components": contributions,
    }


def rationale(components: pd.Series, scored: dict[str, object]) -> str:
    """A plain-sentence explanation naming the data that drove the score."""
    ranked = sorted(
        (c for c in scored["components"] if c["contribution"]),
        key=lambda c: c["contribution"],
        reverse=True,
    )[:3]
    gap_type = components["gap_type"]
    opening = GAP_TYPE_EXPLANATIONS[gap_type]
    if not ranked:
        return opening
    drivers = "; ".join(f"{c['label'].lower()} ({c['basis']})" for c in ranked)
    return f"{opening} Ranked primarily on {drivers}."
