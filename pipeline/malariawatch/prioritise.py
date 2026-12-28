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

import pandas as pd

from . import config, estimate, vocab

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
        label="Decision uncertainty",
        formula=(
            "1 − |P(prevalence > 5%) − 0.5| ÷ 0.45, clipped to [0, 1]; "
            "1.0 when there is no usable estimate"
        ),
        rationale=(
            "How far the evidence sits from a confident call in either direction against "
            "the 5% threshold at which WHO's surveillance template protocol has "
            "programmes consider switching away from HRP2-only RDTs. DRpower recommends "
            "a posterior cutoff of 0.95 for concluding prevalence is above the threshold; "
            "symmetrically, 0.05 resolves it as below. A region sitting between those "
            "anchors has not yet answered the question the surveillance exists to answer, "
            "and one with no usable estimate scores the maximum — absence of data is a "
            "reason to look, never a reason to relax."
        ),
        default_weight=0.2,
    ),
    ComponentSpec(
        key="staleness",
        label="Evidence age",
        formula=(
            "1 − exp(−ln2 × age ÷ 10), the complement of the recency weight applied "
            "inside the likelihood (10-year half-life)"
        ),
        rationale=(
            "Deletion prevalence is not static, so old evidence may no longer describe "
            "the present. This is deliberately the same decay constant that discounts the "
            "likelihood, serving two complementary roles: inside the estimate it weakens "
            "what old evidence tells us, and here it states that nothing has been looked "
            "at recently. One constant governs evidence ageing everywhere in the system."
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

#: Fallback per-domain sample-size anchor, used only where a raw sample-size
#: target is still needed (notably the adaptive sampling engine).
#:
#: 300 confirmed P. falciparum cases per sampling domain, as 10 health facilities
#: x 30 cases, from WHO's *Surveillance template protocol for pfhrp2/pfhrp3 gene
#: deletions*, second edition (2024). DRpower's own power analysis independently
#: arrives at the same figure: 30 per site across 10 sites for 80% power at an
#: assumed 10% prevalence and ICC 0.05.
#:
#: Deliberately **not** 370. That figure came from the original 2020 Master
#: Protocol and was withdrawn: WHO's January 2023 corrigenda replaced it after
#: numerical errors were found in its derivation, and DRpower shows that even the
#: replacement of 600 reaches only ~0.61 power under WHO's CI-based rule.
WHO_DOMAIN_SAMPLE_SIZE = 300.0
WHO_SITES_PER_DOMAIN = 10
WHO_CASES_PER_SITE = 30

#: Posterior probability at which the 5% threshold question is treated as
#: resolved. DRpower: "By default we recommend using a cutoff of 0.95 when
#: turning this into a hypothesis test." Applied symmetrically, so 0.05 resolves
#: the question as 'below threshold'.
DECISION_CUTOFF = 0.95

#: Decay applied to a neighbour's signal before it counts here.
NEIGHBOUR_DECAY = 0.8


def decision_deficit(p_above_threshold: float | None) -> float:
    """How far the evidence sits from a confident call against the 5% threshold.

    Returns 0.0 when the posterior resolves the question in either direction
    (``p >= 0.95`` or ``p <= 0.05``), rising to 1.0 at maximal ambiguity
    (``p = 0.5``). A region with no usable estimate is maximally unresolved.
    """
    if p_above_threshold is None or pd.isna(p_above_threshold):
        return 1.0
    reach = DECISION_CUTOFF - 0.5
    return max(0.0, min(1.0, 1.0 - abs(float(p_above_threshold) - 0.5) / reach))


def staleness_score(
    last_year: int | None,
    reference_year: int = config.REFERENCE_YEAR,
    half_life: float = config.RECENCY_HALF_LIFE_YEARS,
) -> float:
    """Complement of the recency weight used inside the likelihood.

    Intentionally the same decay constant as
    :func:`malariawatch.estimate.recency_weight`, so a single constant governs
    evidence ageing in both the estimate and the priority score.
    """
    if last_year is None:
        return 1.0
    return 1.0 - estimate.recency_weight(last_year, reference_year, half_life)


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


def build_adjacency(admin1, region_ids: set[str]) -> dict[str, list[str]]:
    """Regions sharing a border, for the neighbourhood component."""
    subset = admin1[admin1["region_id"].isin(region_ids)][
        ["region_id", "geometry"]
    ].reset_index(drop=True)
    # Imported here, not at module scope: the API imports this module for its
    # scoring functions and must not require the geospatial stack, which is an
    # order of magnitude heavier and only needed to build the graph offline.
    import geopandas as gpd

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

        # --- decision uncertainty against the 5% threshold
        n_eff = (
            float(est["n_effective"])
            if est is not None and pd.notna(est.get("n_effective"))
            else 0.0
        )
        evidence_deficit = decision_deficit(p_above)
        if p_above is None:
            evidence_basis = (
                "no usable estimate, so the 5% threshold question is entirely unresolved"
            )
        elif p_above >= DECISION_CUTOFF:
            evidence_basis = (
                f"resolved above the threshold: P(prevalence > 5%) = {p_above:.3f} "
                f"exceeds the {DECISION_CUTOFF:.2f} cutoff"
            )
        elif p_above <= 1 - DECISION_CUTOFF:
            evidence_basis = (
                f"resolved below the threshold: P(prevalence > 5%) = {p_above:.3f} "
                f"is under {1 - DECISION_CUTOFF:.2f}"
            )
        else:
            evidence_basis = (
                f"unresolved against the 5% threshold: P(prevalence > 5%) = {p_above:.3f} "
                f"sits between the {1 - DECISION_CUTOFF:.2f} and {DECISION_CUTOFF:.2f} "
                f"cutoffs, on an effective sample size of {n_eff:.1f}"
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
        staleness = staleness_score(last_year)
        if last_year is None:
            staleness_basis = "no dated evidence of any kind"
        else:
            age = max(0, config.REFERENCE_YEAR - last_year)
            retained = 1.0 - staleness
            staleness_basis = (
                f"most recent evidence is from {last_year}, {age} years ago; "
                f"a {config.RECENCY_HALF_LIFE_YEARS:.0f}-year half-life retains "
                f"{retained * 100:.0f}% of its weight"
            )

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
