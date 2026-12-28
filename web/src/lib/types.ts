/** Mirrors the API's Pydantic models. Regenerate from OpenAPI when the API changes. */

export type Gene = "pfhrp2" | "pfhrp3" | "dual";
export type Stream = "who_mtm" | "pf7";
export type ValueKind = "observed" | "estimate" | "projection";
export type EvidenceClass =
  | "sufficient"
  | "limited"
  | "insufficient_evidence"
  | "detection_only";
export type MapLayerName =
  | "gap_type"
  | "priority"
  | "pfhrp2"
  | "pfhrp3"
  | "dual"
  | "sample_density"
  | "coverage"
  | "uncertainty"
  | "coverage_mismatch";

export interface SourceSummary {
  stream: Stream;
  label: string;
  snapshot: string;
  role: string;
  note: string | null;
}

export interface Meta {
  generated_at: string;
  pipeline_git_sha: string | null;
  sources: SourceSummary[];
  parameters: Record<string, number | string>;
  total_genomic_samples: number;
  total_callable_calls: Record<Gene, number>;
  total_uncallable_calls: Record<Gene, number>;
  total_survey_tests: number;
  total_survey_deletions: number;
  regions_total: number;
  regions_with_survey_evidence: number;
  regions_with_genomic_samples: number;
  regions_with_both: number;
  regions_insufficient_evidence: number;
  regions_with_detections: Record<Gene, number>;
  usable_surveys: number;
  excluded_surveys: number;
  median_survey_year: number | null;
  surveys_since_2021: number;
  limitations: string[];
}

export interface Estimate {
  gene: Gene;
  stream: Stream;
  kind: ValueKind;
  n: number;
  k: number;
  observed_frequency: number | null;
  n_sites: number | null;
  n_surveys: number;
  n_effective: number | null;
  mean_survey_year: number | null;
  posterior_mean: number | null;
  ci_lower: number | null;
  ci_upper: number | null;
  ci_width: number | null;
  p_above_threshold: number | null;
  posterior_mean_undiscounted: number | null;
  ci_lower_undiscounted: number | null;
  ci_upper_undiscounted: number | null;
  evidence_class: EvidenceClass;
  excluded_surveys: number;
  exclusion_reason: string | null;
}

export interface Pf7Calls {
  gene: Gene;
  n_samples: number;
  n_callable: number;
  n_nodel: number;
  n_del: number;
  n_uncallable: number;
  callability_rate: number | null;
  first_year: number | null;
  last_year: number | null;
  n_studies: number;
  ascertainment_caveat: string;
}

export interface Survey {
  survey_id: string;
  study_id: string;
  gene: Gene;
  site_name: string | null;
  lat: number | null;
  lon: number | null;
  year_start: number | null;
  year_end: number | null;
  n_tested: number;
  n_deleted: number;
  observed_frequency: number | null;
  survey_type: string;
  patient_type: string;
  deletion_status: string;
  ascertainment_bias: string;
  include_in_prevalence: boolean;
  exclusion_reason: string | null;
  citation: string | null;
  citation_url: string | null;
}

export interface RegionSummary {
  region_id: string;
  iso3: string;
  country: string;
  admin1: string;
  centroid_lat: number;
  centroid_lon: number;
  has_survey_evidence: boolean;
  has_genomic_samples: boolean;
  estimate: Estimate | null;
  pf7: Pf7Calls | null;
}

export interface EvidenceTimelinePoint {
  year: number;
  survey_tests: number;
  survey_deletions: number;
  genomic_samples: number;
  genomic_callable: number;
}

export interface Provenance {
  stream: Stream;
  source: string;
  snapshot: string;
  citation_url: string | null;
}

export interface RegionDetail {
  region_id: string;
  iso3: string;
  country: string;
  admin1: string;
  centroid_lat: number;
  centroid_lon: number;
  area_km2: number;
  estimates: Estimate[];
  pf7: Pf7Calls[];
  surveys: Survey[];
  timeline: EvidenceTimelinePoint[];
  provenance: Provenance[];
  limitations: string[];
}

export interface EvidenceDetail {
  country: string;
  admin1: string;
  gap_type: string | null;
  gap_type_label: string | null;
  observed_frequency: number | null;
  posterior_mean: number | null;
  ci_lower: number | null;
  ci_upper: number | null;
  n_tested: number | null;
  n_effective: number | null;
  n_genomic_samples: number | null;
  n_uncallable: number | null;
  callability_rate: number | null;
  last_evidence_year: number | null;
  priority_score: number | null;
  evidence_class: EvidenceClass | null;
  top_driver: string | null;
}

export interface MapFeatureValue {
  region_id: string;
  value: number | null;
  evidence_class: EvidenceClass | null;
  kind: ValueKind;
  label: string;
  on_colour_ramp: boolean;
  category: string | null;
  detail: EvidenceDetail | null;
}

export interface MapLayerResponse {
  layer: MapLayerName;
  gene: Gene | null;
  title: string;
  description: string;
  unit: string;
  kind: ValueKind;
  values: MapFeatureValue[];
  legend_note: string;
  categorical: boolean;
  legend: {
    category: string;
    colour: string;
    texture: "dots" | "none";
    label: string;
    reading: string;
    count: string;
  }[];
}

export interface Alert {
  alert_id: string;
  severity: "signal" | "gap" | "quality";
  region_id: string | null;
  title: string;
  detail: string;
  rule: string;
  evidence: Record<string, number | string | null>;
}

export type GapType =
  | "both_streams"
  | "genomic_only"
  | "survey_only"
  | "no_evidence";

export interface ComponentContribution {
  key: string;
  label: string;
  value: number | null;
  weight: number;
  contribution: number | null;
  normalised_contribution: number | null;
  available: boolean;
  basis: string | null;
}

export interface GapRegion {
  region_id: string;
  country: string;
  admin1: string;
  centroid_lat: number;
  centroid_lon: number;
  gap_type: GapType;
  gap_type_label: string;
  gap_type_explanation: string;
  has_survey_evidence: boolean;
  has_genomic_samples: boolean;
  evidence_class: EvidenceClass;
  priority_score: number;
  rank: number;
  effective_weight_total: number;
  components: ComponentContribution[];
  rationale: string;
  n_effective: number | null;
  last_evidence_year: number | null;
  n_neighbours: number;
  neighbourhood_top_region: string | null;
  neighbours: string[];
}

export interface ComponentDefinition {
  key: string;
  label: string;
  formula: string;
  rationale: string;
  default_weight: number;
  available: boolean;
  unavailable_reason: string | null;
}

export interface GapTypeSummary {
  gap_type: GapType;
  label: string;
  explanation: string;
  count: number;
}

export interface GapsResponse {
  gene: Gene;
  kind: ValueKind;
  weights: Record<string, number>;
  weights_are_default: boolean;
  definitions: ComponentDefinition[];
  gap_types: GapTypeSummary[];
  regions: GapRegion[];
  notes: string[];
}

export type SamplingStrategy =
  | "adaptive"
  | "random"
  | "prevalence_proportional"
  | "coverage_based"
  | "uniform";
export type SamplingObjective = "variance" | "entropy" | "decision";

export interface Recommendation {
  region_id: string;
  country: string;
  admin1: string;
  centroid_lat: number;
  centroid_lon: number;
  samples_allocated: number;
  gap_type: GapType;
  expected_information_gain: number;
  expected_ci_width_before: number;
  expected_ci_width_after: number;
  expected_ci_narrowing: number;
  misclassification_before: number;
  expected_misclassification_after: number;
  posterior_mean: number | null;
  p_above_threshold: number | null;
  n_existing_tested: number;
  n_genomic_samples: number;
  priority_score: number;
  reason: string;
}

export interface StrategyOutcome {
  strategy: SamplingStrategy;
  label: string;
  description: string;
  total_expected_gain: number;
  mean_ci_width_before: number;
  mean_ci_width_after: number;
  mean_ci_narrowing: number;
  mean_misclassification_before: number;
  mean_misclassification_after: number;
  expected_regions_resolved: number;
  regions_already_resolved: number;
  regions_sampled: number;
  samples_allocated: number;
}

export interface AllocationResponse {
  kind: ValueKind;
  hypothetical: boolean;
  gene: Gene;
  budget: number;
  objective: SamplingObjective;
  objective_label: string;
  strategy: SamplingStrategy;
  min_batch_per_region: number;
  region_cap: number;
  batch_size: number;
  candidates_considered: number;
  recommendations: Recommendation[];
  comparison: StrategyOutcome[];
  adaptive_advantage: Record<string, number>;
  assumptions: string[];
  caveats: string[];
}

export interface ScenarioConfig {
  name?: string | null;
  budget: number;
  gene: Gene;
  strategy: SamplingStrategy;
  objective: SamplingObjective;
  country?: string | null;
  gap_type?: GapType | null;
  min_batch_per_region?: number | null;
  region_cap?: number | null;
}

export interface ScenarioOutcome {
  name: string;
  config: ScenarioConfig;
  outcome: StrategyOutcome;
  top_regions: Recommendation[];
}

export interface ScenarioComparison {
  kind: ValueKind;
  hypothetical: boolean;
  scenarios: ScenarioOutcome[];
  tradeoffs: string[];
  caveats: string[];
}

// --- validation ------------------------------------------------------------

export interface ValidationComparison {
  strategy: string;
  comparator: string;
  metric: string;
  budget: number;
  mean_difference: number;
  ci_lower: number;
  ci_upper: number;
  favours_strategy: boolean;
  strategy_mean: number;
  comparator_mean: number;
  note?: string;
}

export interface ValidationSummaryRow {
  budget: number;
  strategy: string;
  label: string;
  seeds: number;
  decision_error_rate: number;
  decision_error_rate_sd: number;
  estimation_error: number;
  estimation_error_sd: number;
  mean_ci_width: number;
  mean_ci_width_sd: number;
  regions_newly_resolved: number;
  regions_newly_resolved_sd: number;
  regions_sampled: number;
  samples_allocated: number;
}

export interface ValidationCriterion {
  id: string;
  statement: string;
  fired: boolean;
  evidence: Record<string, unknown>;
  consequence: string;
}

export interface ValidationUniverseRegion {
  region_id: string;
  country: string;
  admin1: string;
  n_surveys: number;
  n_tests: number;
  full_data_posterior_mean: number;
  full_data_above_threshold: boolean;
  full_data_resolved_at_95: boolean;
}

export interface ValidationResponse {
  available: boolean;
  message?: string;
  generated_at?: string;
  git_commit?: string;
  preregistration?: string;
  gene?: Gene;
  parameters?: Record<string, number | number[]>;
  universe?: {
    n_regions: number;
    n_surveys: number;
    n_tests: number;
    n_countries: number;
    n_above_threshold: number;
    n_resolved_at_95: number;
    regions: ValidationUniverseRegion[];
  };
  summary?: ValidationSummaryRow[];
  comparisons?: ValidationComparison[];
  criteria?: ValidationCriterion[];
  metric_winners?: Record<string, string>;
  exploratory_budget_trend?: ValidationComparison[];
  exploratory_warning?: string;
  decision?: {
    qualifying_objectives: string[];
    default_objective: string;
    default_is_validated: boolean;
    rule: string;
  };
  limitations?: string[];
}
