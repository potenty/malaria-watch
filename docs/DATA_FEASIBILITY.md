# MalariaWatch — Data Feasibility Assessment

Status: **verified by download and profiling**, 2026-12-27. Every number below was computed
from the actual files, not from documentation. Reproduce with
`pipeline/scripts/profile_pf7.py` and `pipeline/scripts/xlsx_to_csv.py`.

---

## 1. Datasets confirmed available

### 1.1 WHO Malaria Threats Map — pfhrp2/3 gene deletions (PRIMARY deletion evidence)

The live MTM download endpoint (`apps.who.int/malaria/maps/threats/data/...`) now **302-redirects
to who.int** and serves no data — the legacy API is dead. A citable, dated snapshot is published
inside the MRC-IDE `DRpower` repository and is what we ingest:

- `MTM_PFHRP23_GENE_DELETIONS_20231127_edited.xlsx` — WHO MTM export of 2023-11-27
- `additional_data.csv` — finer-resolution rows extracted from source papers by the DRpower authors

**Verified schema** (sheet `Data`, 23 columns, 295 rows):

| Field | Notes |
|---|---|
| `ID` | e.g. `ET-0003`; country-prefixed study id |
| `COUNTRY_NAME`, `SITE_NAME` | site string often `"District, Province"`; **no ADMIN1 column** |
| `LATITUDE`, `LONGITUDE` | present on **100%** of rows |
| `YEAR_START`, `YEAR_END` | range **1996–2024** |
| `SURVEY_TYPE` | Convenience 161, cross-sectional 35, DHS 26, TES 12, mixed 10, case report 3, … |
| `PATIENT_TYPE` | Symptomatic 190, mixed 53, asymptomatic 11 |
| `HRP2_TESTED`, `HRP2_PROPORTION_DELETION` | denominator + **proportion**, not a count |
| `HRP3_TESTED`, `HRP3_PROPORTION_DELETION` | 31 rows missing HRP3 |
| `HRP2_HRP3_TESTED`, `HRP2_HRP3_PROPORTION_DELETION` | dual deletion, 46 rows missing |
| `DELETION_STATUS` | `CONFIRMED` 259, `undefined` 36 |
| `SAMPLE_ORIGIN` | free text; flags returning-traveller studies |
| `TYPE_SAMPL_ANALYZED` | **critical bias field**: `All samples` 63, `Discordant only` 28 |
| `CITATION`, `CITATION_URL` | per-row provenance → every figure in the app is citable |
| `discard`, `discard_reason` | DRpower curation: 8 rows superseded |

**Totals after dropping `discard=1`:** 287 rows, of which **251 usable** (36 carry the sentinel
string `undefined` in every analytic field) → **20,346 pfhrp2 tests, 2,191 deletions**, across
**56 countries** and **215 distinct sites**. `additional_data.csv` adds 25 Ethiopia/Eritrea rows
(3,584 tested, 462 deleted) with explicit `HRP2_NUM_DELETION` counts.

**Numerator recovery is exact.** `round(HRP2_TESTED × HRP2_PROPORTION_DELETION)` lands within
0.45 of an integer for **all 251** usable rows — zero ambiguous rows. So we can legitimately
reconstruct `k` successes for Beta-Binomial work. This was checked, not assumed.

**Blocking caveats, which become first-class UI content:**
- 88 of 287 rows have `HRP2_TESTED < 10`, including n=1 case reports with proportion 1.0. A naive
  map would paint "100% deletion" on a single traveller. Must be handled by the prior + a
  minimum-evidence rule.
- 28 rows are **`Discordant only`** — samples pre-selected for HRP2-negative/pLDH-positive RDT
  discordance. Their deletion proportions are upward-biased by design and must be excluded from
  prevalence estimation (kept, labelled, as detection-only evidence).
- Returning-traveller studies (Australia, several EU) locate at the *diagnosing* site, not the
  transmission site. Must be excluded from geographic inference.
- Snapshot is 3 years old. The live MTM reports ~470 studies as of 2026-08-28; we have 295. This
  is a stated limitation, not a hidden one.

### 1.2 MalariaGEN Pf7 (PRIMARY genomic coverage & callability evidence)

Hosted on `malariagen.net/wp-content/uploads/2023/11/` (the Sanger S3 bucket holds only
BAM/gVCF/Zarr, 54 TB — not usable here). Downloaded and profiled:

| File | Rows | Use |
|---|---|---|
| `Pf7_samples.txt` | 20,864 | sample metadata, geography, year, QC |
| `Pf7_inferred_resistance_status_classification.txt` | 16,203 | **`HRP2`, `HRP3`, `HRP2 and HRP3` call columns** |
| `Pf7_fws.txt` | 16,203 | within-host diversity (mixed infection control) |
| `Pf7_drug_resistance_marker_genotypes.txt` | 16,203 | not needed for v1 |

`Pf7_samples.txt` fields verified: `Sample, Study, Country, Admin level 1, Country latitude,
Country longitude, Admin level 1 latitude, Admin level 1 longitude, Year, ENA, All samples same
case, Population, % callable, QC pass, Exclusion reason, Sample type, Sample was in Pf6`.
Admin-1 name **and centroid coordinates are populated on 100% of analysis-set samples** — so Pf7
is natively joinable at admin-1 without geocoding.

**The decisive finding.** HRP2/HRP3 calls take exactly three values, and the distribution is:

| Call | pfhrp2 | pfhrp3 | dual |
|---|---|---|---|
| `nodel` | 11,020 | 10,393 | 11,453 |
| `uncallable` | **5,168 (31.9%)** | **5,609 (34.6%)** | 4,741 |
| `del` | **15 (0.09%)** | 201 (1.24%) | 9 |

Only the 16,203 QC-pass (`Exclusion reason = Analysis_set`) samples carry calls; the other 4,661
are excluded for low coverage (2,893), duplication (1,298), mixed species (304), unverified
identity (160), singletons (6). Coverage spans 1984–2018 (useful mass 2010–2018), 33 countries,
**95 admin-1 units**, 80 studies, 10 populations.

**This drives the product thesis.** Pf7 cannot be the deletion-prevalence source, for two
independent reasons.

*First, missingness.* 15 pfhrp2 deletions globally with a third of calls unresolved. Treating
`uncallable` as intact — which a careless pipeline does by default — would manufacture a
reassuring global map out of missing data. That is precisely the failure mode the platform exists
to expose.

*Second, and more fundamental: ascertainment bias.* Pf7 samples are overwhelmingly drawn from
patients who tested **positive on a malaria RDT**, and the dominant RDTs detect HRP2. A parasite
with pfhrp2 deleted is therefore less likely to have been detected, enrolled and sequenced in the
first place. The sampling frame is conditioned on the very protein whose absence we are trying to
measure, so Pf7's 0.09% pfhrp2 deletion rate is a **lower bound of unknown tightness**, not an
estimate of prevalence. No amount of statistical care fixes a selection effect in the sampling
frame. WHO MTM surveys, which include designs that screen with microscopy or PCR rather than
HRP2-RDT alone, are the appropriate prevalence source.

Pf7's real contribution is **where genomic surveillance has and has not looked, and how often it
failed to produce a call** — the denominator of the blind-spot question.

Per-country callability varies enormously and is itself the headline signal: Ghana 3,131 samples
with 51% pfhrp2-uncallable; Malawi 265 samples with 0% uncallable; Sudan 76 samples with 91%
uncallable. "Many samples" and "usable evidence" are not the same thing.

### 1.3 Geometry

Needed to resolve MTM site points → admin-1 polygons and to draw choropleths. Natural Earth
10m admin-1 (public domain, `naciscdn.org/naturalearth/10m/cultural/`) is the practical choice;
geoBoundaries ADM1 is the fallback if name-matching against Pf7's `Admin level 1` proves poor.
**Not yet downloaded or verified** — first task of Phase 1 implementation.

### 1.4 Rejected / deferred

- **WHO MTM live API** — dead (verified: 302 → who.int).
- **Pf7 Zarr / VCF** — 551 GB–591 TB. Out of scope; we consume MalariaGEN's own deletion calls.
- **WHO World Malaria Report burden data** — wanted for denominator weighting (cases at risk per
  admin-1). Deferred to Phase 3; availability unverified.

---

## 2. What the data can and cannot support

| Requested feature | Verdict | Basis |
|---|---|---|
| Map of pfhrp2 / pfhrp3 / dual detections | **Yes** | MTM has all three tested/proportion pairs separately |
| Sample density + surveillance coverage layers | **Yes** | Pf7 admin-1 counts (95 units), MTM site counts (215 sites) |
| Statistical uncertainty layer | **Yes** | Beta-Binomial posterior per region per gene |
| "Insufficient evidence" layer | **Yes, and essential** | 32% uncallable in Pf7; 88 tiny-n MTM rows |
| Regional drill-down with sample + callable counts | **Yes** | Pf7 per-sample calls aggregate to admin-1 |
| Temporal trends | **Partial** | Pf7 yes (2010–2018 dense); MTM per-region series usually 1–2 points. Show as sparse evidence timeline, not a trend line |
| Observed frequency vs estimated prevalence, kept distinct | **Yes** | raw k/n vs posterior mean + CrI |
| Gap prioritisation | **Yes** | uncertainty, staleness (to 2024), callability, zero-coverage admin-1s, neighbour signal |
| Adaptive sampling with expected information gain | **Yes** | closed-form under Beta-Binomial predictive |
| Retrospective validation vs baselines | **Yes, with a stated ceiling** | holdout only possible where surveys exist → evaluable on ~56 countries / ~215 sites, biased toward already-sampled places. Must be disclosed |
| Admin-2 resolution | **No** | MTM site strings are inconsistent; Pf7 stops at admin-1 |
| Live/real-time surveillance | **No** | both sources are static snapshots |
| Direct diagnosis or transmission claims | **Out of scope by design** | — |

---

## 2b. Effective N after exclusions (computed, not estimated)

The headline "295 studies" collapses substantially once the bias rules of §3 are applied. Measured
exclusion cascade for **pfhrp2**:

| Stage | Surveys | Δ |
|---|---|---|
| Rows with `discard = 0` | 287 | — |
| drop `undefined` sentinel rows | 251 | −36 |
| drop `discordant_only` | 224 | −27 |
| drop `non_representative` | 223 | −1 |
| drop `traveller_origin` | 218 | −5 |
| drop `n_tested < 10` | **184** | −34 |

**Effective N = 184 usable pfhrp2 prevalence surveys**, carrying **18,968 tests and 1,915
deletions** across **40 countries and 146 sites** — 62% of the headline row count. Bias mix of the
survivors: `unknown` 131, `representative` 50, `density_filtered` 3. The large `unknown` share
(71%) is itself a finding: most MTM rows leave `TYPE_SAMPL_ANALYZED` blank, so representativeness
is unverifiable for the majority of surviving evidence, and the app must say so rather than imply
these are clean probability samples.

**Admin-1 coverage** (real point-in-polygon join against Natural Earth 10m, 4,596 polygons;
1 of 184 sites fell outside any polygon and resolved within 50 km by nearest-polygon):

- **97 admin-1 regions have ≥1 usable pfhrp2 prevalence survey.**
- Pf7 contributes genomic coverage for **95 admin-1 regions**.
- **Only 19 regions have both** — Ghana ×5, Colombia ×3, India ×2, Mali ×2, plus Benin
  Atlantique, Myanmar Kachin, Peru Loreto, Senegal Dakar, Sudan Khartoum, Tanzania Tanga,
  Vietnam Gia Lai. (Lower bound: 34 of Pf7's 95 admin-1 names need fuzzy or coordinate
  reconciliation against Natural Earth — e.g. `Kilifi`, `Quang Nam`, `Nzerekore` — so the true
  overlap is ≥19 and will rise slightly after Phase 1 name reconciliation.)
- **Union of regions with any usable evidence: ~173.**

**This near-disjointness is a headline product finding, not a data-cleaning nuisance.** Prevalence
evidence and genomic surveillance capacity are concentrated in *different places*. Roughly 80% of
regions with genomic sampling have no usable deletion-prevalence survey, and ~80% of regions with
a prevalence survey have no genomic surveillance. The platform should surface this explicitly as a
coverage-mismatch layer.

**Temporal distribution of the 184 usable surveys** (median year **2013**):

| Period | Surveys | Tests |
|---|---|---|
| 1996–2005 | 18 | 690 |
| 2006–2010 | 40 | 2,072 |
| 2011–2015 | 86 | 7,638 |
| 2016–2020 | 38 | 7,694 |
| 2021–2024 | **2** | 874 |

Only **two usable surveys since 2021**. Any claim about *current* deletion prevalence rests on
evidence that is, at the median, 13 years old — which is why survey age must enter the estimate
itself and not only the gap score (§3 rule 8, and `ARCHITECTURE.md` §3.1).

## 2c. Child-burden layer — source verification

Requested: under-5 malaria mortality or incidence joined to admin-1 regions as a prioritisation
weight. **Verified by querying the live APIs:**

| Source | Resolution | Verdict |
|---|---|---|
| WHO GHO (`MALARIA_EST_DEATHS`, `MALARIA_EST_CASES`, `MALARIA_EST_INCIDENCE`) | **country only** — 114 countries, 2000–2025, `SpatialDimType ∈ {COUNTRY, REGION, GLOBAL}` | live and working, but **no admin-1**; usable only as a national weight |
| WHO GHO `MALARIA004` "under-five deaths from malaria", `WHS2_164` | — | **endpoints return zero rows**; the indicators are registered but empty |
| MAP `Explorer:public_pf_data` survey points, age ≤10, ≥2010 | point, georeferenced | **too sparse**: 314 surveys, 14 countries, 28,129 examined — Zambia alone is 180. Unusable as a global weight |
| **MAP `Malaria__202508_Global_Pf_Mortality_Count` / `_Rate`** | **~4.6 km raster (0.0417°), global, annual 2000–2024, EPSG:4326** | **available and fetch-verified** via WCS 2.0.1 GetCoverage; float32, nodata −9999, 3 bands (mean, lower, upper credible bound) |
| **MAP `Malaria__202508_Global_Pf_Parasite_Rate`** (PfPR₂₋₁₀) | same grid, releases through 2026 | **available** — MAP's flagship child-focused indicator: parasite rate in children **aged 2–10** |

**Conclusion: under-5 malaria *mortality* at admin-1 resolution does not exist in any public
source checked.** Claiming such a layer would be fabricating specificity. Two genuinely available
and finer-than-admin-1 layers support the user's intent, and will be labelled for exactly what
they measure:

1. **PfPR₂₋₁₀** — *P. falciparum* parasite rate in children aged 2–10. Genuinely child-specific,
   the standard MAP transmission-intensity measure. Zonal mean per admin-1.
2. **All-age *P. falciparum* mortality count** — burden magnitude. **Not age-stratified**; must
   never be relabelled "under-5 deaths".

A true under-5 count would additionally require age-structured population (WorldPop 5 km) —
deferred, and only if it survives its own feasibility check.

**Implementation caveat found during verification:** a GetCoverage request without an explicit
`subset=time(...)` returns an unpinned year — a Ghana-area bbox summed to 41,255 deaths against
WHO's ~12–19k national figure, consistent with an early-2000s slice. The time subset must be
pinned explicitly and the chosen year recorded in the manifest.

## 3. Analytic rules fixed now (non-negotiable in code)

1. **`uncallable` is never `nodel`.** Denominator for any frequency is callable calls only.
   Callability is reported beside every estimate as a separate, prominent quantity.
2. **pfhrp2, pfhrp3 and dual deletion are three distinct quantities** throughout the schema, API
   and UI. Never summed, never conflated, never defaulted to one another.
3. **No-data is not low-risk.** Regions below the minimum-evidence threshold are classified
   `insufficient_evidence` and rendered in a neutral hatch, never on the prevalence colour ramp,
   and they score *high* on surveillance priority.
4. **Biased-ascertainment rows are excluded from prevalence** (`TYPE_SAMPL_ANALYZED` containing
   "Discordant", non-representative notes, traveller-origin rows) and retained as detection-only
   evidence with the reason shown.
5. **MTM and Pf7 are separate evidence streams**, never pooled into one numerator. Different
   ascertainment, different assays. The UI presents them side by side.
5a. **WHO MTM is the sole source of deletion prevalence estimates.** Pf7 supplies genomic
   surveillance coverage, callability and recency only. Pf7 deletion counts are shown as
   corroborating detections with the RDT-ascertainment caveat attached, never as a frequency
   denominator.
6. **Every displayed statistic carries provenance**: source dataset, snapshot date, row count,
   and for MTM the citation URL.
7. **Model output is labelled as model output.** Posterior estimates, information gain and
   scenario results are never styled like observed counts.
8. **Survey age discounts the evidence, not the detection.** Old surveys contribute less weight to
   prevalence estimates (time-decayed effective sample size, `ARCHITECTURE.md` §3.1), which widens
   their credible intervals and raises their surveillance priority. A confirmed historical
   detection, however, remains a confirmed detection — discounting never erases a positive finding
   or reclassifies an old signal as "no signal".
9. **Burden layers are labelled by what they actually measure.** The available data are all-age
   *P. falciparum* mortality and PfPR₂₋₁₀ (ages 2–10). Neither may be presented as under-5
   mortality. Burden weighting is a toggle, off by default, so the unweighted view always exists.

---

## 4. Known limitations to publish in the app

- WHO MTM snapshot is 2023-11-27; ~175 newer studies exist upstream and are absent.
- Pf7 ends in 2018; it says nothing about 2019–2026.
- Pf7 sampling is study-driven convenience sampling, not population-representative.
- MTM is dominated by convenience surveys (161/287) and symptomatic patients (190/287).
- Validation holdout can only measure performance where surveys already exist.
- Admin-1 boundary vintages differ between Natural Earth and the source studies; some site→region
  assignments will be imperfect and are flagged with a match-confidence field.
