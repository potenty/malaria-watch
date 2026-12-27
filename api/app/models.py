"""Typed API responses.

Every numeric payload carries a ``kind`` so the frontend cannot render a model
output as a measurement, and a ``provenance`` block so every number on screen
traces to its source and snapshot.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

Gene = Literal["pfhrp2", "pfhrp3", "dual"]
Stream = Literal["who_mtm", "pf7"]
ValueKind = Literal["observed", "estimate", "projection"]
EvidenceClass = Literal[
    "sufficient", "limited", "insufficient_evidence", "detection_only"
]
MapLayer = Literal[
    "gap_type",
    "pfhrp2",
    "pfhrp3",
    "dual",
    "sample_density",
    "coverage",
    "uncertainty",
    "coverage_mismatch",
    "priority",
]


class Provenance(BaseModel):
    """Where a figure came from."""

    stream: Stream
    source: str
    snapshot: str
    citation_url: str | None = None


class SourceSummary(BaseModel):
    stream: Stream
    label: str
    snapshot: str
    role: str
    note: str | None = None


class Meta(BaseModel):
    """Dataset inventory and the counters behind the dashboard headline."""

    generated_at: str
    pipeline_git_sha: str | None
    sources: list[SourceSummary]
    parameters: dict[str, float | int | str]

    total_genomic_samples: int
    total_callable_calls: dict[Gene, int]
    total_uncallable_calls: dict[Gene, int]
    total_survey_tests: int
    total_survey_deletions: int

    regions_total: int
    regions_with_survey_evidence: int
    regions_with_genomic_samples: int
    regions_with_both: int
    regions_insufficient_evidence: int

    regions_with_detections: dict[Gene, int]

    usable_surveys: int
    excluded_surveys: int
    median_survey_year: float | None
    surveys_since_2021: int

    limitations: list[str]


class Estimate(BaseModel):
    """A prevalence estimate, or an explicit absence of one."""

    gene: Gene
    stream: Stream
    kind: ValueKind

    n: float
    k: float
    observed_frequency: float | None = Field(
        None, description="k/n as measured. Observed, never a model output."
    )

    n_sites: int | None = None
    n_surveys: int = 0
    n_effective: float | None = Field(
        None, description="Sample size after cluster and recency adjustment."
    )
    mean_survey_year: float | None = None

    posterior_mean: float | None = Field(
        None, description="Beta posterior mean. An estimate, not a measurement."
    )
    ci_lower: float | None = None
    ci_upper: float | None = None
    ci_width: float | None = None
    p_above_threshold: float | None = Field(
        None, description="P(prevalence > 5%), the WHO RDT-switch threshold."
    )

    posterior_mean_undiscounted: float | None = None
    ci_lower_undiscounted: float | None = None
    ci_upper_undiscounted: float | None = None

    evidence_class: EvidenceClass
    excluded_surveys: int = 0
    exclusion_reason: str | None = None


class Pf7Calls(BaseModel):
    """Genomic surveillance coverage and callability. Never a prevalence."""

    gene: Gene
    n_samples: int
    n_callable: int
    n_nodel: int
    n_del: int
    n_uncallable: int
    callability_rate: float | None
    first_year: int | None
    last_year: int | None
    n_studies: int
    ascertainment_caveat: str


class Survey(BaseModel):
    survey_id: str
    study_id: str
    gene: Gene
    site_name: str | None
    lat: float | None
    lon: float | None
    year_start: int | None
    year_end: int | None
    n_tested: int
    n_deleted: int
    observed_frequency: float | None
    survey_type: str
    patient_type: str
    deletion_status: str
    ascertainment_bias: str
    include_in_prevalence: bool
    exclusion_reason: str | None
    citation: str | None
    citation_url: str | None


class RegionSummary(BaseModel):
    region_id: str
    iso3: str
    country: str
    admin1: str
    centroid_lat: float
    centroid_lon: float
    has_survey_evidence: bool
    has_genomic_samples: bool
    estimate: Estimate | None = None
    pf7: Pf7Calls | None = None


class EvidenceTimelinePoint(BaseModel):
    year: int
    survey_tests: int
    survey_deletions: int
    genomic_samples: int
    genomic_callable: int


class RegionDetail(BaseModel):
    region_id: str
    iso3: str
    country: str
    admin1: str
    centroid_lat: float
    centroid_lon: float
    area_km2: float

    estimates: list[Estimate]
    pf7: list[Pf7Calls]
    surveys: list[Survey]
    timeline: list[EvidenceTimelinePoint]
    provenance: list[Provenance]
    limitations: list[str]


class EvidenceDetail(BaseModel):
    """Compact evidence summary shown on region hover."""

    country: str
    admin1: str
    gap_type: str | None = None
    gap_type_label: str | None = None
    observed_frequency: float | None = None
    posterior_mean: float | None = None
    ci_lower: float | None = None
    ci_upper: float | None = None
    n_tested: float | None = None
    n_effective: float | None = None
    n_genomic_samples: int | None = None
    n_uncallable: int | None = None
    callability_rate: float | None = None
    last_evidence_year: int | None = None
    priority_score: float | None = None
    evidence_class: EvidenceClass | None = None
    top_driver: str | None = None


class MapFeatureValue(BaseModel):
    region_id: str
    value: float | None
    evidence_class: EvidenceClass | None
    kind: ValueKind
    label: str
    on_colour_ramp: bool = Field(
        description=(
            "False for insufficient-evidence and detection-only regions, which "
            "must render as a neutral hatch rather than on the signal ramp."
        )
    )
    category: str | None = Field(
        None, description="Categorical class for discrete layers such as gap_type."
    )
    detail: EvidenceDetail | None = None


class MapLayerResponse(BaseModel):
    layer: MapLayer
    gene: Gene | None
    title: str
    description: str
    unit: str
    kind: ValueKind
    values: list[MapFeatureValue]
    legend_note: str
    categorical: bool = False
    legend: list[dict[str, str]] = Field(default_factory=list)


class Alert(BaseModel):
    """A rule-based alert. Never a fabricated or decorative notification."""

    alert_id: str
    severity: Literal["signal", "gap", "quality"]
    region_id: str | None
    title: str
    detail: str
    rule: str = Field(description="The rule that fired, stated explicitly.")
    evidence: dict[str, float | int | str | None]


# --- surveillance gap prioritisation -------------------------------------

GapType = Literal["both_streams", "genomic_only", "survey_only", "no_evidence"]


class ComponentContribution(BaseModel):
    """One scoring component, with everything needed to audit it."""

    key: str
    label: str
    value: float | None = Field(
        None, description="Component value in [0, 1]. Null when unavailable."
    )
    weight: float
    contribution: float | None = Field(
        None, description="weight x value, before renormalisation."
    )
    normalised_contribution: float | None = Field(
        None, description="Share of the final score this component accounts for."
    )
    available: bool = Field(
        description=(
            "False when the underlying data are not wired up. Unavailable "
            "components contribute nothing and the weights renormalise."
        )
    )
    basis: str | None = Field(
        None, description="The specific data that produced this value."
    )
    # formula and rationale are deliberately NOT repeated here: they are
    # identical for every region and are served once in `definitions`, keyed by
    # `key`. Repeating them per region added ~500 KB to the response.


class GapRegion(BaseModel):
    region_id: str
    country: str
    admin1: str
    centroid_lat: float
    centroid_lon: float

    gap_type: GapType
    gap_type_label: str
    gap_type_explanation: str

    has_survey_evidence: bool
    has_genomic_samples: bool
    evidence_class: EvidenceClass

    priority_score: float = Field(
        description="Weighted mean of the available components, in [0, 1]."
    )
    rank: int
    effective_weight_total: float
    components: list[ComponentContribution]
    rationale: str

    n_effective: float | None
    last_evidence_year: int | None
    n_neighbours: int
    neighbourhood_top_region: str | None
    neighbours: list[str] = Field(
        default_factory=list,
        description="region_ids sharing a land border, for the neighbourhood component.",
    )


class ComponentDefinition(BaseModel):
    key: str
    label: str
    formula: str
    rationale: str
    default_weight: float
    available: bool
    unavailable_reason: str | None = None


class GapTypeSummary(BaseModel):
    gap_type: GapType
    label: str
    explanation: str
    count: int


class GapsResponse(BaseModel):
    gene: Gene
    kind: ValueKind = "estimate"
    weights: dict[str, float]
    weights_are_default: bool
    definitions: list[ComponentDefinition]
    gap_types: list[GapTypeSummary]
    regions: list[GapRegion]
    notes: list[str]


# --- adaptive sampling ----------------------------------------------------

SamplingStrategy = Literal[
    "adaptive", "random", "prevalence_proportional", "coverage_based", "uniform"
]
SamplingObjective = Literal["variance", "entropy", "decision"]


class Recommendation(BaseModel):
    """One recommended sampling location, with its full justification."""

    region_id: str
    country: str
    admin1: str
    centroid_lat: float
    centroid_lon: float
    samples_allocated: int
    gap_type: GapType

    expected_information_gain: float = Field(
        description="Expected gain under the chosen objective. A model-based expectation."
    )
    expected_ci_width_before: float
    expected_ci_width_after: float
    expected_ci_narrowing: float
    misclassification_before: float
    expected_misclassification_after: float

    posterior_mean: float | None
    p_above_threshold: float | None
    n_existing_tested: float
    n_genomic_samples: int
    priority_score: float
    reason: str


class StrategyOutcome(BaseModel):
    strategy: SamplingStrategy
    label: str
    description: str
    total_expected_gain: float
    mean_ci_width_before: float
    mean_ci_width_after: float
    mean_ci_narrowing: float
    mean_misclassification_before: float
    mean_misclassification_after: float
    expected_regions_resolved: float = Field(
        description=(
            "Expected number of regions this allocation MOVES into a resolved state "
            "against the 5% threshold, relative to no additional sampling."
        )
    )
    regions_already_resolved: float = 0.0
    regions_sampled: float
    samples_allocated: float


class AllocationResponse(BaseModel):
    kind: ValueKind = "projection"
    hypothetical: bool = True
    gene: Gene
    budget: int
    objective: SamplingObjective
    objective_label: str
    strategy: SamplingStrategy
    min_batch_per_region: int
    region_cap: int
    batch_size: int
    candidates_considered: int

    recommendations: list[Recommendation]
    comparison: list[StrategyOutcome]
    adaptive_advantage: dict[str, float]
    assumptions: list[str]
    caveats: list[str]


class ScenarioConfig(BaseModel):
    name: str | None = None
    budget: int = Field(500, ge=0, le=50_000)
    gene: Gene = "pfhrp2"
    strategy: SamplingStrategy = "adaptive"
    objective: SamplingObjective = "decision"
    country: str | None = None
    gap_type: GapType | None = None
    min_batch_per_region: int | None = None
    region_cap: int | None = None


class ScenarioOutcome(BaseModel):
    name: str
    config: ScenarioConfig
    outcome: StrategyOutcome
    top_regions: list[Recommendation]


class ScenarioComparison(BaseModel):
    kind: ValueKind = "projection"
    hypothetical: bool = True
    scenarios: list[ScenarioOutcome]
    tradeoffs: list[str]
    caveats: list[str]
