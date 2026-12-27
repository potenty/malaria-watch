# MalariaWatch — Data Dictionary

Covers (A) raw source fields as they actually exist on disk, (B) the processed analytical tables
the pipeline emits, and (C) controlled vocabularies. All raw-field facts were verified against the
downloaded files, not inferred from documentation. See
[DATA_FEASIBILITY.md](./DATA_FEASIBILITY.md) for counts and caveats.

---

## A. Raw sources

### A.1 WHO Malaria Threats Map — pfhrp2/3 gene deletions

`data/raw/who_mtm/MTM_PFHRP23_GENE_DELETIONS_20231127_edited.xlsx`, sheet **`Data`**
(sheets: `Disclaimer`, `Data`, `Glossary`). 23 columns × 295 data rows. Snapshot 2023-11-27.
Provenance: WHO Malaria Threats Map export, redistributed in MRC-IDE/DRpower
(`R_ignore/data/`), with two curation columns added by the DRpower authors.

| Column | Type | Null/sentinel | Description |
|---|---|---|---|
| `ID` | string | none | Study identifier, ISO2-prefixed, e.g. `ET-0003`. Not globally unique per gene. |
| `COUNTRY_NAME` | string | none | WHO country name. 56 distinct. Needs ISO3 reconciliation (`United Republic of Tanzania`, `Democratic Republic of the Congo`). |
| `SITE_NAME` | string | none | Free text, frequently `"District, Province"`. **No separate admin-1 column** — admin-1 must be derived from coordinates. |
| `LATITUDE` | float | 0% null | WGS84. Populated on all rows. |
| `LONGITUDE` | float | 0% null | WGS84. |
| `YEAR_START` | int | none | Collection start. Range 1996–2024. |
| `YEAR_END` | int | none | Collection end. Equals `YEAR_START` on most rows. |
| `SURVEY_TYPE` | enum | `undefined` (36), `''` (4), `Not available` (4) | See [C.1](#c1-survey_type). Determines representativeness. |
| `PATIENT_TYPE` | enum | `undefined` (36), `''` (2), `Not available` (3) | See [C.2](#c2-patient_type). |
| `HRP2_TESTED` | int | `undefined` on 36 rows | Denominator: samples genotyped for pfhrp2. |
| `HRP2_PROPORTION_DELETION` | float | `undefined` on 36 rows | **Proportion, not a count.** Scientific notation common (`2.4E-2`). Numerator = `round(tested × proportion)`; verified exact for all 251 usable rows. |
| `HRP3_TESTED` | int | 31 blank | Denominator for pfhrp3. |
| `HRP3_PROPORTION_DELETION` | float | 31 blank | As above, for pfhrp3. |
| `HRP2_HRP3_TESTED` | int | 46 blank | Denominator for **dual** deletion. |
| `HRP2_HRP3_PROPORTION_DELETION` | float | 46 blank | Dual-deletion proportion. Distinct quantity — never derived from the two single-gene fields. |
| `DELETION_STATUS` | enum | `undefined` (36) | `CONFIRMED` (259) = deletion calls validated per WHO criteria. |
| `SAMPLE_ORIGIN` | string | blank on 252 | Free text. Non-blank values flag **returning-traveller** studies where the site is the diagnosing clinic, not the transmission location. |
| `PF_POS_SAMPLES` | int | often blank | *P. falciparum*-positive samples available at the site. Context for sampling fraction. |
| `TYPE_SAMPL_ANALYZED` | string | blank on 164 | **Primary bias field.** `All samples.` (63) = representative. `Discordant only.` (28) = pre-selected for HRP2-negative/pLDH-positive RDT discordance, so the proportion is upward-biased by design. |
| `CITATION` | string | — | Source publication. |
| `CITATION_URL` | string | — | DOI/PMC URL. Enables per-number citation in the UI. |
| `discard` | 0/1 | — | DRpower curation flag: 8 rows superseded. |
| `discard_reason` | string | blank on 287 | `finer resolution data available from paper and added manually` (4); `incorrect spatial coordinates. Corrected added manually` (4). |

`data/raw/who_mtm/additional_data.csv` — 25 rows (Ethiopia 16, Eritrea 9), the replacements for the
discarded rows. Schema differs: `CONTINENT_NAME, COUNTRY_NAME, ADMIN1_NAME, SITE_NAME, LONGITUDE,
LATITUDE, YEAR_START, YEAR_END, HRP2_TESTED, HRP2_NUM_DELETION, CITATION_URL`. Note it carries an
explicit **count** (`HRP2_NUM_DELETION`, not a proportion) and a real `ADMIN1_NAME`, and has
**no pfhrp3 or dual fields**. `LONGITUDE`/`LATITUDE` are blank on these rows; admin-1 name is the
join key. Totals: 3,584 tested, 462 deleted.

### A.2 MalariaGEN Pf7

Base URL `https://www.malariagen.net/wp-content/uploads/2023/11/`. Tab-separated.

**`Pf7_samples.txt`** — 20,864 rows, 17 columns.

| Column | Type | Description |
|---|---|---|
| `Sample` | string | Primary key, e.g. `FP0008-C`. |
| `Study` | string | MalariaGEN study code, e.g. `1147-PF-MR-CONWAY`. 80 studies in the analysis set. |
| `Country` | string | 33 countries in the analysis set. |
| `Admin level 1` | string | Populated on **100%** of analysis-set samples. 95 distinct units. Native join key — no geocoding required. |
| `Country latitude` / `Country longitude` | float | Country centroid. |
| `Admin level 1 latitude` / `Admin level 1 longitude` | float | Admin-1 centroid. Used for map placement. |
| `Year` | int | Collection year. 1984–2018; useful mass 2010–2018. |
| `ENA` | string | ENA run accession. |
| `All samples same case` | string | Sample ids from the same clinical case — **de-duplication key**; independence assumptions must respect it. |
| `Population` | enum | `AF-W`, `AF-E`, `AF-C`, `AF-NE`, `AS-SE-E`, `AS-SE-W`, `AS-S-E`, `AS-S-FE`, `OC-NG`, `SA`. |
| `% callable` | float | Genome-wide callable fraction. Sample-level quality. |
| `QC pass` | bool | `True` on 16,203; `False` on 4,661. |
| `Exclusion reason` | enum | `Analysis_set` (16,203), `Low_coverage` (2,893), `Lower_covered_duplicate` (1,298), `Mixed_species` (304), `Unverified_identity` (160), `High_num_singletons` (6). |
| `Sample type` | enum | `sWGA` (12,965), `gDNA` (7,681), `MDA` (218). Amplification method affects callability. |
| `Sample was in Pf6` | bool | Continuity with the prior release. |

**`Pf7_inferred_resistance_status_classification.txt`** — 16,203 rows (exactly the analysis set;
verified zero rows absent from `Pf7_samples.txt`). Drug-resistance columns are not used in v1. The
three relevant columns:

| Column | Domain | pfhrp2 counts | pfhrp3 counts |
|---|---|---|---|
| `HRP2` | `nodel` / `del` / `uncallable` | 11,020 / **15** / **5,168** | — |
| `HRP3` | `nodel` / `del` / `uncallable` | — | 10,393 / 201 / 5,609 |
| `HRP2 and HRP3` | `nodel` / `del` / `uncallable` | dual: 11,453 / 9 / 4,741 | — |

**`uncallable` means no genotype could be determined. It is not evidence of an intact gene and is
never recoded as `nodel`.** Observed joint distribution (`HRP2`, `HRP3`, `dual`): `(nodel, nodel,
nodel)` 9,968; `(uncallable, uncallable, uncallable)` 4,741; `(nodel, uncallable, nodel)` 867;
`(uncallable, nodel, nodel)` 420; `(nodel, del, nodel)` 185; `(del, del, del)` 9;
`(uncallable, del, nodel)` 7; `(del, nodel, nodel)` 5; `(del, uncallable, nodel)` 1.

**`Pf7_fws.txt`** — 16,203 rows: `Sample`, `Fws` (within-host diversity, 0–1). Low Fws indicates
mixed infection, which complicates deletion calling; retained as a quality covariate.

### A.3 Geometry

Natural Earth 10m admin-1 states/provinces (public domain). **Not yet downloaded or verified** —
first implementation task. Required fields: `iso_a2`/`adm0_a3`, `name`, `geometry`. Fallback:
geoBoundaries ADM1 if name reconciliation against Pf7's `Admin level 1` proves unreliable.

---

## B. Processed analytical tables

Written to `data/processed/` as Parquet, plus `manifest.json`. `region_id` is
`ISO3.ADM1_SLUG` (e.g. `ETH.benshangul-gumaz`) throughout.

### B.1 `regions.parquet` — one row per admin-1

| Field | Type | Description |
|---|---|---|
| `region_id` | string PK | `ISO3.ADM1_SLUG`. |
| `iso3`, `country`, `admin1` | string | Canonical names. |
| `centroid_lat`, `centroid_lon` | float | Polygon centroid. |
| `area_km2` | float | For sampling-density normalisation. |
| `geometry_ref` | string | Key into the admin-1 GeoJSON served to the map. |
| `name_match_confidence` | enum | `exact` / `fuzzy` / `coordinate_only` / `unmatched`. Surfaced in the UI; never silently dropped. |

### B.2 `surveys.parquet` — one row per MTM study × gene (tidy long)

| Field | Type | Description |
|---|---|---|
| `survey_id` | string PK | `{ID}:{gene}`. |
| `region_id` | string FK | Resolved from coordinates (A.1) or `ADMIN1_NAME` (additional_data). Nullable when unresolvable. |
| `site_name`, `lat`, `lon` | — | As source. |
| `year_start`, `year_end` | int | As source. |
| `gene` | enum | `pfhrp2` / `pfhrp3` / `dual`. |
| `n_tested` | int | Denominator. |
| `n_deleted` | int | `round(n_tested × proportion)`, or the explicit count for additional_data. |
| `observed_frequency` | float | `n_deleted / n_tested`. **Observed, not an estimate.** |
| `survey_type`, `patient_type`, `deletion_status` | enum | As source, normalised. |
| `ascertainment_bias` | enum | See [C.3](#c3-ascertainment_bias). |
| `include_in_prevalence` | bool | False for discordant-only, traveller-origin, `undefined`, and `discard=1` rows. |
| `exclusion_reason` | string | Human-readable; travels to the UI so exclusions are explained, not hidden. |
| `citation`, `citation_url` | string | Per-row provenance. |
| `source_snapshot` | date | `2023-11-27`. |

### B.3 `pf7_calls.parquet` — one row per region × gene

| Field | Type | Description |
|---|---|---|
| `region_id`, `gene` | PK | — |
| `n_samples` | int | Analysis-set samples in the region. |
| `n_callable` | int | `n_nodel + n_del`. **Denominator for any Pf7 frequency.** |
| `n_nodel`, `n_del`, `n_uncallable` | int | Direct counts. Must sum to `n_samples`. |
| `callability_rate` | float | `n_callable / n_samples`. Headline data-quality signal. |
| `first_year`, `last_year` | int | Temporal span; `last_year` drives staleness scoring. |
| `n_studies` | int | Distinct MalariaGEN studies. |
| `median_pct_callable` | float | Median sample-level `% callable`. |

### B.4 `pf7_samples_slim.parquet` — per sample

`sample_id, region_id, year, population, sample_type, fws, pct_callable, pfhrp2_call,
pfhrp3_call, dual_call, same_case_key`. Backs temporal views and de-duplication.

### B.5 `estimates.parquet` — one row per region × gene × stream

| Field | Type | Description |
|---|---|---|
| `region_id`, `gene`, `stream` | PK | `stream ∈ {who_mtm, pf7}`. |
| `n`, `k` | int | Denominator and deletions actually used. |
| `observed_frequency` | float | `k/n`. Stored separately from the estimate, always. |
| `n_sites`, `n_effective` | int/float | Cluster count and ICC-adjusted effective sample size. |
| `posterior_mean` | float | Beta(0.5+k, 0.5+n−k) mean on effective counts. **Estimate.** |
| `ci_lower`, `ci_upper`, `ci_width` | float | 95% equal-tailed credible interval. |
| `p_above_threshold` | float | `P(prevalence > 0.05)` — the WHO RDT-switch threshold. |
| `evidence_class` | enum | See [C.4](#c4-evidence_class). |
| `prior_alpha`, `prior_beta`, `icc` | float | Parameters recorded with the output for reproducibility. |

### B.6 JSON outputs

`priority_scores.json` (per-region component values, weights, contributions, prose rationale),
`validation/<experiment_id>.json` (setup, seeds, per-cell metrics with dispersion),
`manifest.json` (input SHA-256s, snapshot dates, pipeline git SHA, parameters, rows in/out,
rows dropped with reasons).

---

## C. Controlled vocabularies

### C.1 `survey_type`
`convenience` · `cross_sectional_prospective` · `dhs` · `malaria_indicator_survey` ·
`therapeutic_efficacy_study` · `reactive_case_detection` · `mixed_methods` · `case_report` ·
`unknown` (from `undefined` / `Not available` / blank).

### C.2 `patient_type`
`symptomatic` · `asymptomatic` · `mixed` · `unknown`.

### C.3 `ascertainment_bias`
| Value | Meaning | In prevalence? |
|---|---|---|
| `representative` | `All samples.` or equivalent | yes |
| `density_filtered` | above a parasite-density cut-off | yes, flagged |
| `discordant_only` | pre-selected for RDT discordance; upward-biased by design | **no** |
| `non_representative` | explicitly non-representative selection | **no** |
| `traveller_origin` | diagnosed away from the transmission site | **no** (geographically uninterpretable) |
| `rdt_positive_frame` | sampling frame conditioned on HRP2-RDT positivity — **all Pf7 data** | **no** (coverage only) |
| `unknown` | unstated | yes, flagged |

### C.4 `evidence_class`
| Value | Rule | Rendering |
|---|---|---|
| `sufficient` | `n_effective ≥ 50` and `ci_width ≤ 0.15` | on the signal colour ramp |
| `limited` | some usable evidence, below the above | ramp at reduced opacity, "limited evidence" badge |
| `insufficient_evidence` | `n_effective < 10` or no usable rows | **slate hatch, off-ramp, legend reads "insufficient evidence — not low risk"** |
| `detection_only` | deletions confirmed but denominator unusable/biased | distinct marker, no prevalence figure shown |

### C.5 Genotype call domain (Pf7)
`nodel` = no deletion detected · `del` = deletion called · `uncallable` = no call could be made.
**`uncallable` is never mapped to `nodel`.** Enforced by a unit test.

### C.6 Value kind (API-wide)
Every numeric payload is tagged `observed` · `estimate` · `projection`, so the frontend cannot
render a model output as a measurement.
