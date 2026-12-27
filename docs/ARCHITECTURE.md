# MalariaWatch — Application Architecture

Companion to [DATA_FEASIBILITY.md](./DATA_FEASIBILITY.md), which this design is built on.
Read that first: the data findings dictate most of what follows.

---

## 1. Shape of the system

Three separated layers, joined only by file contracts and a typed HTTP API.

```
data/raw/                     immutable downloads (WHO MTM xlsx, Pf7 txt, Natural Earth)
      |
      v
pipeline/            Python. Deterministic, re-runnable, versioned.
  ingest/            parse + validate raw -> tidy frames
  geo/               site point -> admin-1 polygon; name reconciliation
  estimate/          Beta-Binomial posteriors per region x gene
  prioritise/        surveillance-gap scoring (explainable components)
  sampling/          allocation strategies + expected information gain
  validate/          retrospective holdout experiments
      |
      v
data/processed/      Parquet (analytical tables) + JSON (model outputs, run manifests)
      |
      v
api/                 FastAPI. Loads processed artefacts at startup, serves typed responses.
                     Interactive computation (allocation, scenarios) runs here, not in the browser.
      |
      v
web/                 Next.js App Router + TypeScript + Tailwind + MapLibre GL + Plotly.
                     No scientific computation. Types generated from the API's OpenAPI schema.
```

**Why the split holds.** The processed dataset is small (≈95 Pf7 admin-1 units, ≈215 MTM sites,
~300 surveys), so the API can hold everything in memory — no database in v1, and PostGIS would be
unearned complexity. Allocation and scenario runs are sub-second over this volume, so they stay
synchronous. If the MTM snapshot is ever replaced by a larger live feed, the pipeline boundary is
the only thing that changes.

**Reproducibility.** Every pipeline run writes `data/processed/manifest.json`: input file SHA-256s,
snapshot dates, pipeline git SHA, parameter values, row counts in and out, and rows dropped with
reasons. The app surfaces this on `/methods`, so any number on screen traces to a run.

---

## 2. Core data model

Canonical analytical unit: **region** = admin-1 within a country. `region_id = ISO3.ADM1_SLUG`
(e.g. `ETH.benshangul-gumaz`). Countries are an aggregation view over regions, never a separate
primary entity.

Two **evidence streams** are modelled explicitly and never merged:

```python
EvidenceStream = Literal["who_mtm", "pf7"]
Gene           = Literal["pfhrp2", "pfhrp3", "dual"]
```

### Processed tables (Parquet)

**`regions.parquet`** — one row per region: `region_id, iso3, country, admin1, centroid_lat,
centroid_lon, geometry_ref, area_km2, name_match_confidence`.

**`burden.parquet`** — one row per region × year: `region_id, year, pfpr_2_10,
pfpr_2_10_lower, pfpr_2_10_upper, pf_mortality_count, pf_mortality_count_lower,
pf_mortality_count_upper, pixels_valid, source_release`. Age basis is carried as metadata so the
UI can never mislabel it; see §3.1.

**`surveys.parquet`** — one row per WHO MTM study × gene (tidy long form):
`survey_id, region_id, site_name, lat, lon, year_start, year_end, gene, n_tested, n_deleted,
survey_type, patient_type, deletion_status, ascertainment_bias (enum), include_in_prevalence
(bool), exclusion_reason, citation, citation_url, source_snapshot`.
`include_in_prevalence` is false for discordant-only, traveller-origin and `undefined` rows; the
reason travels with the row so the UI can explain itself.

**`pf7_calls.parquet`** — one row per region × gene:
`region_id, gene, n_samples, n_callable, n_nodel, n_del, n_uncallable, callability_rate,
first_year, last_year, n_studies, median_pct_callable`.

**`pf7_samples_slim.parquet`** — per-sample for temporal views: `sample_id, region_id, year,
population, sample_type, fws, pfhrp2_call, pfhrp3_call, dual_call`.

**`estimates.parquet`** — one row per region × gene × stream:
`region_id, gene, stream, n, k, observed_frequency, n_effective, posterior_mean, ci_lower,
ci_upper, ci_width, posterior_mean_undiscounted, ci_lower_undiscounted, ci_upper_undiscounted,
p_above_threshold, mean_survey_year, recency_half_life, evidence_class`, where
`evidence_class ∈ {sufficient, limited, insufficient_evidence, detection_only}`.

### JSON model outputs

`priority_scores.json`, `validation/<experiment_id>.json`, `manifest.json`. Allocation results are
computed on demand and returned, not stored, except for the validation experiments which are
committed so the Evidence Center shows real recorded runs.

---

## 3. Statistical methods

### 3.1 Prevalence and uncertainty — Beta-Binomial

Per region × gene × stream, with `k` deletions among `n` callable/tested:

- Prior **Beta(0.5, 0.5)** (Jeffreys) — chosen so a single n=1 case report yields a wide posterior
  rather than a 100% point estimate.
- Posterior `Beta(0.5 + k, 0.5 + n − k)`; report mean and 95% **equal-tailed credible interval**.
- Report **`P(prevalence > 5%)`** — the WHO threshold at which switching away from HRP2-only RDTs
  is considered. This makes uncertainty decision-relevant rather than decorative.
- **Cluster adjustment.** Deletion prevalence is spatially clustered; pooling sites inside a region
  as independent Bernoulli trials overstates precision. Following DRpower (Verity et al., MRC-IDE),
  apply a design effect with intra-cluster correlation ICC = 0.05 (configurable, sensitivity-tested):
  `n_eff = n / (1 + (m̄ − 1)·ICC)` for `m` sites, and form the posterior on `(k·n_eff/n, n_eff)`.
  Displayed as "effective sample size", with the unadjusted figure available.
- **Observed frequency (`k/n`) and posterior mean are stored and displayed as separate fields**,
  always, in both API and UI.

#### Recency discounting — survey age enters the estimate, not just the score

Deletion prevalence is not static, and the usable evidence has a **median year of 2013 with only
two surveys since 2021** (see `DATA_FEASIBILITY.md` §2b). A 1996 survey is weaker evidence about
today than a 2024 one, so age is applied to the **likelihood weight**, not bolted on afterwards:

```
w(t)      = exp(−λ · (t_now − t_survey)),   λ = ln 2 / H,   H = 10-year half-life (configurable)
n_eff_age = Σ_s w(t_s) · n_s          k_eff_age = Σ_s w(t_s) · k_s
```

then the cluster adjustment of the previous paragraph is applied to `n_eff_age`. This is a
standard power-prior / discounted-likelihood construction. Under `H = 10`: a 2024 survey keeps
~0.87 weight, 2013 ≈ 0.41, 1996 ≈ 0.13.

Three consequences, all deliberate:
- Old evidence yields **wider credible intervals**, so the `uncertainty` component of the gap
  score rises automatically. Recency therefore feeds prioritisation *through the statistics*,
  rather than only through the separate `staleness` term — the two are complementary, with
  `staleness` capturing "nothing has been looked at recently" and the discount capturing "what we
  did find is no longer strong evidence".
- **A confirmed detection is never discounted away.** Discounting applies to prevalence
  estimation only. `evidence_class = detection_only` and the confirmed-detection map markers are
  driven by the raw record, so an old positive finding stays visible and stays a signal. Nothing
  in this scheme may move a region toward "no signal" because its evidence aged.
- The **undiscounted posterior is computed and returned alongside** (`posterior_mean_undiscounted`,
  `ci_*_undiscounted`), the half-life is recorded in the manifest, and `H` is swept in the Phase 5
  robustness analysis. Users can see exactly what the discount did.

#### Burden weighting — optional, labelled, off by default, relative-only

A **pluggable component** with default weight **0.0**, so the unweighted ranking is the reference
view and wiring the data in later requires no rework. Until the rasters are ingested the component
reports `available: false` and a null value; it contributes nothing and the remaining weights
renormalise, so turning it on cannot silently rescale historical scores. Supplying a value is the
only thing needed to activate it.

Verified available at finer-than-admin-1 resolution (`DATA_FEASIBILITY.md` §2c): MAP
`Pf_Parasite_Rate` (**PfPR₂₋₁₀**) and `Pf_Mortality_Count`, ~4.6 km annual rasters via WCS,
aggregated to admin-1 by zonal statistics with the credible bounds carried through.

Rationale for offering it: malaria is a leading cause of death in young children, and a
false-negative RDT is most consequential in that group — so a moderate deletion signal where many
children are at risk may legitimately outrank a stronger signal where few are.

**Three binding constraints on this layer.**

1. **Relative ranking only — never absolute counts.** The rasters are modelled surfaces, and a
   test aggregation over a Ghana-area bounding box summed to 41,255 deaths against WHO's ~12–19k
   national figure. Even with the year pinned, these values are used **only** to rank regions
   against one another, as a normalised rank. The application must **never display an absolute
   death count** derived from them, and must **never reconcile them against WHO figures**, which
   would invite a false equivalence between a modelled surface and a reported statistic. The
   limitation is stated wherever the layer appears.
2. **PfPR₂₋₁₀ is labelled exactly as what it is**: the *P. falciparum* parasite rate in children
   **aged 2–10**. It is **not** under-5 mortality, not an under-5 anything, and not a death rate.
   No public admin-1 under-5 malaria mortality dataset exists (§2c), so the narrower honest claim
   stands in place of the broader false one.
3. **`Pf_Mortality_Count` is all-age** and may never be presented as a child or under-5 figure. If
   used at all it enters only as a relative rank, under the same no-absolute-values rule.

Weighting multiplies into the composite score rather than replacing any component, and the
weighted and unweighted rankings are shown together so the user can see what burden weighting
changed.

### 3.2 Surveillance gap prioritisation — transparent, additive, inspectable

No black-box risk score. Priority is a weighted sum of five components, each in [0,1] with a
published formula, and **the API returns the component values and their weighted contributions**
so the UI can render the full derivation for every region:

| Component | Formula (sketch) | Rationale |
|---|---|---|
| `uncertainty` | posterior CrI width, clipped to [0,1] | wide interval ⇒ sampling buys information |
| `signal` | `P(prev > 5%)` from the posterior | credible chance of being above the action threshold |
| `evidence_deficit` | `1 − |P(>5%) − 0.5| / 0.45`, clipped; 1.0 with no estimate | **decision uncertainty**, see below |
| `staleness` | `1 − exp(−ln2 · age / 10)` | the complement of the likelihood's recency weight, see below |
| `neighbourhood` | `0.8 ×` max `P(prev>5%)` among contiguous regions | deletions spread spatially |
| `callability_deficit` | share of genomic samples with no genotype call | sequencing that resolves nothing yields no evidence |
| `burden` | pluggable, default weight **0.0** | optional child-burden weighting, see §3.1 |

**Two constants were removed rather than tuned.** Both earlier versions used round numbers with no
derivation — an effective-sample-size target of 100 and a staleness saturation of 20 years — which
moved the ranking more than the weights did. They are replaced by quantities the problem already
defines:

*`evidence_deficit` is decision uncertainty, not sample-size shortfall.* The question surveillance
exists to answer is whether a region is above the 5% threshold at which WHO's *Surveillance template
protocol for pfhrp2/pfhrp3 gene deletions* has programmes consider moving away from HRP2-only RDTs.
DRpower recommends a posterior cutoff of 0.95 for concluding prevalence is above a threshold
("By default we recommend using a cutoff of 0.95 when turning this into a hypothesis test");
applied symmetrically, 0.05 resolves it as below. The deficit is therefore how far
`P(prevalence > 5%)` sits from either anchor: 0 when resolved in either direction, 1.0 at maximal
ambiguity (p = 0.5) or when no estimate exists. A confidently-low region is *not* a surveillance
gap — its question has been answered — which the old sample-size formulation could not express.

*`staleness` reuses the likelihood's decay constant.* It is `1 − recency_weight(year)` under the
same 10-year half-life applied inside the estimate (§3.1). This is intentionally one constant
serving two complementary roles: inside the likelihood it weakens what old evidence tells us; here
it states that nothing has been looked at recently. Changing the half-life now moves both
consistently, instead of two independent knobs drifting apart.

*Fallback sample-size anchor.* Where a raw per-domain sample-size target is still needed — chiefly
the adaptive sampling engine — the anchor is **300 confirmed *P. falciparum* cases per domain
(10 facilities × 30)**, from WHO's surveillance template protocol, second edition (2024). DRpower's
independent power analysis arrives at the same figure (30 per site across 10 sites, 80% power at an
assumed 10% prevalence and ICC 0.05). It is deliberately **not 370**: that figure came from the
original 2020 Master Protocol and was withdrawn by WHO's January 2023 corrigenda after numerical
errors were found in its derivation.

Optionally multiplied by a **burden weight** (see §3.1), off by default and separately reported.

Weights are user-adjustable in the UI with the preset shown as "default framework". Every region
card states, in sentences, *which data produced each component* (e.g. "no genomic samples since
2016; 61% of pfhrp2 calls uncallable; neighbouring Amhara at 68% probability above threshold").

### 3.3 Adaptive sampling — expected information gain

Given current posterior Beta(a,b) for a region and an allocation of `m` additional samples, the
predictive distribution of new deletions is Beta-Binomial(m, a, b), computed exactly. For each
candidate allocation we evaluate the posterior-predictive expectation of:

- **`var_reduction`** — expected drop in posterior variance (default objective),
- **`entropy_reduction`** / expected KL divergence from prior to posterior (information gain in bits),
- **`decision_gain`** — expected reduction in misclassification probability against the 5% threshold
  (the decision-theoretic objective; most defensible for a programme deciding on RDT policy).

Allocation is **greedy marginal-gain** over a budget `B` of samples in batches of 25, subject to
constraints: minimum viable batch per site (default 50, per WHO protocol guidance), per-region
capacity cap, and optional geographic focus. Baselines implemented for comparison:
`random`, `prevalence_proportional`, `coverage_based` (inverse of existing sample count), `uniform`.

Outputs per recommended region: samples allocated, expected information gain, expected CrI
narrowing, the components that made it a candidate, and a plain-language reason. Everything is
labelled **model-based expectation under the stated assumptions**, not a predicted field outcome.

### 3.4 Validation — retrospective geographic holdout

Real experiment, real numbers, committed to the repo:

- **Setup.** Hold out a fraction of surveys by *region* (geographic holdout, so a strategy cannot
  benefit from having seen the same region). Strategies see only the training set.
- **Simulated collection.** A strategy allocating `m` samples to a held-out region draws without
  replacement from that region's actual held-out survey records, so observed deletion counts come
  from real data, not a generative model.
- **Metrics.** MAE of posterior mean against the full-data estimate; mean posterior CrI width;
  classification accuracy against the 5% threshold; 95% CrI empirical coverage; number of regions
  moved from `insufficient_evidence` to `sufficient`.
- **Repetition.** ≥200 seeds per (strategy, budget) cell; budgets swept 200–5,000 samples. Report
  mean ± SD and paired differences, not single runs.
- **Robustness.** Sensitivity to ICC, to prior, to holdout fraction, to minimum batch size.
- **Stated ceiling.** Performance is only measurable where surveys exist, which biases evaluation
  toward already-sampled regions. Printed on the page, not buried.

If the adaptive strategy does not beat the baselines, the Evidence Center says so. Fabricated or
flattering metrics are a hard no.

---

## 4. API surface

FastAPI, Pydantic v2 models, OpenAPI → TypeScript client generation. All responses carry
`provenance` (source streams, snapshot dates, pipeline run id).

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/meta` | dataset inventory, snapshot dates, global counters, pipeline manifest |
| GET | `/api/regions` | region list + estimates; filters `gene`, `stream`, `evidence_class`, `country` |
| GET | `/api/regions/{region_id}` | full dossier: counts, per-gene estimates, surveys with citations, Pf7 callability, evidence timeline, limitations |
| GET | `/api/map/layers/{layer}` | values joined to geometry for the six layers (`pfhrp2`, `pfhrp3`, `dual`, `sample_density`, `coverage`, `uncertainty`), plus `coverage_mismatch` and the optional `burden` layer |
| GET | `/api/alerts` | derived surveillance alerts — only rule-based, each with its triggering data |
| GET | `/api/gaps` | prioritised regions with full component breakdown; accepts weight overrides |
| POST | `/api/sampling/allocate` | `{budget, strategy, objective, gene, geo_focus, constraints}` → allocation + comparison against baselines |
| POST | `/api/scenarios/compare` | array of scenario configs → side-by-side outcomes and trade-offs |
| GET | `/api/validation/results` | stored retrospective experiment outputs |
| GET | `/api/methods/{topic}` | methodology prose served from one source of truth |

Response contract for anything model-derived includes `"kind": "estimate" | "projection" |
"observed"` so the frontend cannot accidentally render a projection as a measurement.

---

## 5. Pages and features

| Route | Page | Contents |
|---|---|---|
| `/` | **Global Intelligence Dashboard** | MapLibre map with the six switchable layers; headline counters (total genomic samples, countries/admin-1 units with any evidence, regions with confirmed pfhrp2 / pfhrp3 / dual detections, regions with insufficient evidence); rule-based alert feed; findings summary; evidence-stream legend |
| `/regions` | **Region explorer** | sortable/filterable table across regions: n, callable, observed frequency, posterior mean + CrI, evidence class, last year |
| `/regions/[id]` | **Regional Intelligence** | per-gene panels (pfhrp2 / pfhrp3 / dual kept separate), observed vs estimated side by side, CrI plot, callability breakdown incl. uncallable share, evidence timeline, survey table with citation links, sampling-coverage notes, explicit limitations block |
| `/gaps` | **Surveillance Gap Identification** | ranked regions, weight sliders, per-region derivation showing each component's value, contribution and the data behind it; map synced to ranking |
| `/sampling` | **Adaptive Sampling Engine** | budget slider → live allocation; recommended regions on map and table with expected information gain and CrI narrowing; strategy comparison chart; "why this region" per row |
| `/scenarios` | **Scenario Laboratory** | configure budget, geographic focus, target gene, strategy, constraints, objective; run several scenarios; side-by-side comparison and trade-off narrative; clearly banner-labelled hypothetical |
| `/evidence` | **Validation & Evidence Center** | experimental setup, budgets, holdout methodology, metric definitions, repeated-trial results with dispersion, robustness panels, limitations |
| `/methods` | **Methods & Provenance** | data dictionary, deletion-call definitions, estimator derivation, prioritisation formulas, pipeline manifest with input hashes, source citations, scope disclaimers |

Navigation is a persistent left rail: Dashboard · Regions · Gaps · Sampling · Scenarios · Evidence
· Methods, with a global gene selector and evidence-stream toggle in the header.

---

## 6. Visual design direction

**Foundation.** Near-black navy canvas `#070B14`; panel surface `#0E1626`; raised surface
`#15213A`; hairline borders `rgba(148,163,184,0.14)`. No pure black, no pure white.

**Type.** Inter (UI) with tabular numerals; IBM Plex Mono for all counts, intervals and
coordinates, so digits align in dense tables. Scale 11/12/14/16/20/28/40. Labels in 11px uppercase
with +0.08em tracking; body at 14px.

**Accent.** Teal `#2DD4BF` for interactive/primary, cyan `#22D3EE` for secondary emphasis.

**Signal colours, used sparingly and only when earned.** Deletion signal ramps amber `#F59E0B` →
orange `#F97316` → deep red `#DC2626`, reserved for credible evidence above threshold. Confirmed
detections get a distinct marker, not just a fill.

**The critical rule: insufficient evidence is never on the signal ramp.** No-data and
below-threshold-evidence regions render as a desaturated slate hatch `#334155` with a diagonal
pattern, with its own legend entry reading "insufficient evidence — not low risk". Uncertainty is
encoded as fill opacity or texture density, so a wide credible interval looks visibly unresolved
rather than confidently coloured.

**Density.** Information-dense but quiet: 8px base spacing, panels with 20px internal padding,
tables at 32px row height, charts without gridline clutter or chartjunk. Numbers get labels and
units; no decorative KPI cards, no gauges, no gradients-for-their-own-sake.

**Motion.** 120–180ms ease-out on state changes, map transitions eased and interruptible, no
entrance animations, no parallax. Charts animate only when data changes, never on mount.

**Map.** Dark basemap, minimal labels, admin-1 choropleth with crisp 0.5px borders, point overlay
for MTM survey sites sized by `n_tested`, click → region dossier. Legends always visible, always
stating units and the evidence class.

Reference points: Our World in Data's restraint with numbers, WHO Malaria Threats Map's layer
discipline, Observable/Datawrapper chart hygiene. Explicitly not: generic SaaS dashboard shells.

---

## 7. Implementation sequence

**Phase 1 — Foundation and ingestion** ✅ *feasibility done; implementation next*
Repo scaffold (pipeline / api / web, tooling, CI-ready). Download and verify Natural Earth
admin-1. Build MTM and Pf7 ingestion with validation and a drop-log. Site→admin-1 geolocation with
name reconciliation and match confidence. Emit `regions`, `surveys`, `pf7_calls`,
`pf7_samples_slim` Parquet + manifest. Tests on the analytic rules (uncallable ≠ nodel, numerator
recovery, bias exclusion).

**Phase 2 — Functional application**
FastAPI with `/meta`, `/regions`, `/regions/{id}`, `/map/layers`. Next.js shell, navigation,
design tokens. MapLibre map with all six layers and the insufficient-evidence treatment. Dashboard
counters wired to real data. Regional Intelligence dossier.

**Phase 3 — Intelligence and prioritisation**
Beta-Binomial estimation with ICC adjustment and threshold probabilities; `estimates.parquet`.
Gap scoring with component breakdown. `/gaps` endpoint and page with weight controls and
per-region derivation. Alert rules. Unit tests against hand-computed posteriors.

**Phase 4 — Adaptive sampling**
Information-gain machinery, four baselines, greedy constrained allocator. `/sampling/allocate` and
`/scenarios/compare`. Sampling Engine and Scenario Laboratory pages.

**Phase 5 — Validation**
Retrospective holdout harness, seeded and reproducible. Sweep budgets and strategies. Robustness
analyses. Commit results JSON. Build the Evidence Center from those files only.

**Phase 6 — Refinement**
Visual polish pass, responsive behaviour, performance (map tiling, payload trimming), methods
documentation, end-to-end testing, deployment (Render: API service + static/Node web service).

---

## 8. Decisions recorded

- **No database in v1.** Dataset is ~300 surveys and ~95 regions; Parquet + in-memory API is
  simpler, faster and fully reproducible. PostGIS only if a live feed arrives.
- **No hierarchical spatial model in v1.** Insufficient data; risks erasing isolated signals.
  Gated behind Phase 5 evidence.
- **Pf7 is not a prevalence source.** 15 pfhrp2 deletions and 32% uncallable; it is the coverage
  and callability backbone instead.
- **MTM snapshot over live API.** The live endpoint is dead; the dated snapshot is citable and
  reproducible, and its age is disclosed in-app.
- **Computation stays server-side.** The browser renders; it does not estimate.
