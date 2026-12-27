# CLAUDE.md — MalariaWatch

Genomic surveillance intelligence platform for *Plasmodium falciparum* **pfhrp2/pfhrp3** gene
deletions, which can let parasites evade HRP2-based rapid diagnostic tests and create diagnostic
blind spots.

**Product proposition:** turn fragmented malaria genomic surveillance data into actionable
intelligence about where diagnostic vulnerabilities may be emerging and where additional
surveillance resources should go.

Read [`docs/DATA_FEASIBILITY.md`](docs/DATA_FEASIBILITY.md),
[`docs/DATA_DICTIONARY.md`](docs/DATA_DICTIONARY.md) and
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) before changing analytics or data handling.

---

## Scope claims

The platform helps prioritise surveillance. It does **not** diagnose malaria, does not detect
deletions in individual patients, and does not prevent transmission. Never write copy that implies
otherwise.

---

## Scientific integrity rules — non-negotiable

1. **Never claim to diagnose.** No clinical or diagnostic claims anywhere in the product or docs.
2. **Distinguish observed data from estimates from projections.** Observed counts, posterior
   estimates and model projections are separate fields in the schema, separately labelled in the
   API (`kind: observed | estimate | projection`) and visually distinct in the UI. Observed
   frequency (`k/n`) and posterior mean are both stored and both shown — one never substitutes
   for the other.
3. **Cite the source of every number.** Each displayed statistic carries provenance: source
   dataset, snapshot date, and for WHO MTM rows the publication citation URL.
4. **Unknown genotype calls are never treated as intact genes.** Pf7 `uncallable` is not `nodel`.
   Denominators use callable calls only; callability is reported alongside, prominently. Enforced
   by unit test.
5. **No-data is never low-risk.** Regions below the evidence threshold are classed
   `insufficient_evidence`, rendered off the signal colour ramp in a neutral hatch labelled
   "insufficient evidence — not low risk", and they score *high* on surveillance priority.
6. **pfhrp2, pfhrp3 and dual deletions stay distinct** everywhere — schema, API, UI. Never summed,
   never conflated, never derived from one another.
7. **Never fabricate data or validation metrics.** The Evidence Center displays only actual
   recorded experiment outputs. If the adaptive strategy fails to beat the baselines, say so.
8. **Hypothetical scenarios are labelled as hypothetical.** Sampling recommendations are
   model-based expectations under stated assumptions, not predicted field outcomes.
9. **No arbitrary risk scores.** Every priority score decomposes into published component formulas,
   and the API returns the component values and contributions so the UI can show the derivation.
   Gap *type* — which evidence streams reach a region — is reported as a categorical finding
   alongside the score, because a region that is sequenced but never surveyed is a specific and
   differently-actionable gap from one that is neither.
10. **Burden layers: relative ranking only, labelled by exactly what they measure.** MAP's rasters
   are modelled surfaces whose absolute values do not reconcile with WHO national figures (a
   Ghana-area test aggregation gave 41,255 deaths against WHO's ~12–19k). They may be used **only**
   as a normalised rank. Never display an absolute death count from them, and never reconcile them
   against WHO figures in the interface. **PfPR₂₋₁₀ is the parasite rate in children aged 2–10** —
   never call it under-5 mortality or any under-5 measure; `Pf_Mortality_Count` is all-age. No
   public admin-1 under-5 malaria mortality dataset exists, and a narrower honest claim is always
   preferred to a broader false one. Burden weighting defaults to 0 and is a pluggable component.

---

## Data sources

**WHO Malaria Threats Map pfhrp2/3 deletion surveys — primary source for deletion prevalence.**
Snapshot 2023-11-27 (295 studies; the live download API is dead, verified). Study-level
numerators and denominators for pfhrp2, pfhrp3 and dual deletions, with per-row citations.

**MalariaGEN Pf7 — surveillance coverage and callability only, not prevalence.** Two reasons,
both documented in the feasibility report:
- 32% of pfhrp2 calls are `uncallable`;
- **ascertainment bias**: Pf7 samples come largely from HRP2-RDT-positive patients, so parasites
  with pfhrp2 deleted are systematically less likely to be enrolled and sequenced. Its 0.09%
  deletion rate is a lower bound of unknown tightness, not an estimate. Carry this caveat in the
  README and in any UI surface that shows Pf7 deletion counts.

Biased-ascertainment survey rows (discordant-only selection, returning travellers,
non-representative sampling) are excluded from prevalence estimation, retained as detection-only
evidence, and the exclusion reason is shown to the user rather than hidden.

---

## Architecture

- `pipeline/` — Python. Deterministic ingestion, geolocation, estimation, prioritisation,
  sampling algorithms, validation experiments. Writes Parquet + JSON to `data/processed/` with a
  reproducibility manifest (input hashes, parameters, rows dropped and why).
- `api/` — FastAPI. Loads processed artefacts in memory; typed Pydantic v2 responses; OpenAPI
  schema generates the frontend's TypeScript types. **All scientific computation lives here or in
  the pipeline.**
- `web/` — Next.js (App Router) + TypeScript + Tailwind + MapLibre GL + Plotly. Renders only.
  No statistics in the browser.
- `data/raw/` — immutable downloads, never edited in place.

No database in v1: the processed dataset is ~300 surveys over ~95 admin-1 regions, so in-memory
serving is simpler and fully reproducible. PostGIS only if a live feed arrives.

---

## Engineering conventions

- Build real functionality, not mockups. Never hardcode analytical results.
- Typed API responses end to end; regenerate TS types from OpenAPI rather than hand-writing them.
- Tests for every core analytical function, including the integrity rules above.
- Processing and experiments must be reproducible: seeded, parameterised, manifest-logged.
- Canonical analytical unit is admin-1: `region_id = ISO3.ADM1_SLUG`.
- The app is responsive.

## Design

Dark navy foundation (`#070B14` canvas, `#0E1626` panels), teal/cyan accents (`#2DD4BF`,
`#22D3EE`), amber→red signal ramp (`#F59E0B`→`#DC2626`) **reserved for credible evidence above
threshold**. Insufficient evidence always renders as a desaturated slate hatch, never on the
signal ramp. Inter for UI, IBM Plex Mono for numerics. High information density, restrained
motion (120–180ms), no decorative charts, no KPI-card filler, no fake alerts. Functionality and
scientific credibility outrank visual impact.
