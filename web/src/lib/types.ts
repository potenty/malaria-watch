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

export interface MapFeatureValue {
  region_id: string;
  value: number | null;
  evidence_class: EvidenceClass | null;
  kind: ValueKind;
  label: string;
  on_colour_ramp: boolean;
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
  formula: string;
  rationale: string;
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
