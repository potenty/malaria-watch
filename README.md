# MalariaWatch

A genomic surveillance intelligence platform for *Plasmodium falciparum* **pfhrp2/pfhrp3** gene
deletions — the mutations that can let malaria parasites evade HRP2-based rapid diagnostic tests
and open diagnostic blind spots.

MalariaWatch turns fragmented malaria genomic surveillance data into actionable intelligence about
**where diagnostic vulnerabilities may be emerging** and **where additional surveillance resources
should go**.

> MalariaWatch does not diagnose malaria, does not detect deletions in individual patients, and
> does not prevent transmission. It is a decision-support tool for surveillance prioritisation.

Built for the Hack the Cure hackathon.

---

## Status

**Phases 1–5 complete.** The pipeline, API, application, gap prioritisation, adaptive sampling
engine and retrospective validation are built and running on real data.

The validation was **pre-registered before any experiment code was written** — the git history
shows the plan committed ahead of the implementation — with six falsification criteria fixed in
advance. None fired. All three adaptive objectives beat random and prevalence-proportional
allocation on held-out real survey results, and the direction holds excluding the most
data-rich region, across ICC 0/0.05/0.10, across recency half-lives 5/10/20, and when scoring
only regions the full data resolves.

Two findings the plan did not anticipate, both reported rather than smoothed over. The
pre-registered rule selected the **information** objective as the default, not the objective that
explicitly optimises the 5% threshold question. And **prevalence-proportional allocation — the
intuitive "sample where malaria is worst" rule — performs worse than allocating at random** on
held-out data: 0.1614 against 0.1553 decision-error, a paired difference of +0.0062 [+0.0019,
+0.0104]. That reversal of Phase 4's model-based expectations is the project's headline finding
and is stated on the landing page, not buried in the Evidence tab. The baseline-against-baseline
comparison was not pre-registered and is labelled exploratory wherever it appears.

Three limitations are shown beside the claim rather than in an appendix: the holdout covers only
the 39 regions with two or more usable surveys, "truth" is the full-data posterior rather than an
independent measurement, and with 39 regions one reclassification moves the primary endpoint by
2.6 percentage points.

Because three objectives win three different metrics, the choice of objective is presented to the
user as an explicit question about their programme rather than hidden in a default.

| Built | |
|---|---|
| `pipeline/` | Ingestion, admin-1 geolocation, Beta-Binomial estimation with cluster and recency adjustment, reproducibility manifest. 25 tests on the integrity rules. |
| `api/` | FastAPI with typed responses: meta, regions, region dossiers, seven map layers, rule-based alerts. |
| `web/` | Next.js dashboard with the interactive MapLibre map, region explorer and per-region dossiers, gap prioritisation with live weight controls, the sampling engine, the scenario laboratory, and methods and provenance. |

Gap prioritisation decomposes every score into named components with published formulas and the
data behind each value, and reports gap *type* — which evidence streams reach a region — as a
categorical finding alongside it. The child-burden component is pluggable and defaults to weight 0.

The sampling engine computes expected information gain exactly under the Beta-Binomial predictive
distribution against four baselines. An honest result: the adaptive strategy leads on expected
misclassification at every budget and on its own objective by 4.1x falling to 1.1x as budget grows,
but it does **not** lead on the count of regions tipped over the resolution line, where baselines
that spread effort more thinly sometimes win. Both metrics are shown.

## Running it

```bash
# one-time: build the processed dataset from data/raw
.venv/bin/python -m pipeline.malariawatch.cli

# API on :8000
.venv/bin/python -m uvicorn api.app.main:app --port 8000

# web on :3000
cd web && NEXT_PUBLIC_API_URL=http://127.0.0.1:8000 npm run dev
```

Tests: `cd pipeline && ../.venv/bin/python -m pytest`

| Document | Contents |
|---|---|
| [`docs/DATA_FEASIBILITY.md`](docs/DATA_FEASIBILITY.md) | What the data actually contains, verified by profiling; which features it can and cannot support |
| [`docs/DATA_DICTIONARY.md`](docs/DATA_DICTIONARY.md) | Every raw field, every processed table, controlled vocabularies |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System design, data model, statistical methods, API surface, pages, visual direction, phased sequence |
| [`CLAUDE.md`](CLAUDE.md) | Project conventions and the non-negotiable scientific integrity rules |

---

## Data sources

### WHO Malaria Threats Map — primary source for deletion prevalence

Study-level pfhrp2, pfhrp3 and dual-deletion numerators and denominators with per-row
publication citations: **20,346 pfhrp2 tests and 2,191 deletions across 56 countries and 215
sites**, 1996–2024. Snapshot of **2023-11-27**, redistributed via
[MRC-IDE/DRpower](https://github.com/mrc-ide/DRpower). WHO's live download endpoint now redirects
to who.int and serves no data; the upstream map reports ~470 studies as of August 2026, so this
snapshot is incomplete and its age is disclosed inside the application.

### MalariaGEN Pf7 — surveillance coverage and callability, *not* prevalence

16,203 QC-passing genomes across 33 countries and 95 admin-1 units, with per-sample pfhrp2,
pfhrp3 and dual deletion calls.

**Why Pf7 is not used to estimate deletion prevalence.** Two independent problems:

1. **Missingness.** 31.9% of pfhrp2 calls and 34.6% of pfhrp3 calls are `uncallable` — no genotype
   could be determined. An `uncallable` call is not evidence of an intact gene, and this project
   never recodes it as one. Doing so would manufacture a reassuring map out of missing data.

2. **Ascertainment bias — the more fundamental problem.** Pf7 samples are drawn overwhelmingly
   from patients who tested **positive on a malaria RDT**, and the dominant RDTs detect HRP2. A
   parasite with pfhrp2 deleted is therefore less likely to have been detected, enrolled and
   sequenced in the first place. The sampling frame is conditioned on the very protein whose
   absence is being measured. Pf7's observed pfhrp2 deletion rate of **0.09% (15 of 16,203) is a
   lower bound of unknown tightness, not a prevalence estimate**, and no statistical correction
   fixes a selection effect built into the sampling frame.

Pf7's real contribution is therefore the denominator of the blind-spot question: **where genomic
surveillance has and has not looked, how recently, and how often it failed to produce a call.**
Per-country callability varies enormously and is itself a headline signal — Ghana has 3,131
samples with 51% of pfhrp2 calls uncallable; Malawi has 265 samples with 0% uncallable. "Many
samples" and "usable evidence" are not the same thing.

Pf7 deletion counts are shown in the product as corroborating detections with this caveat
attached, never as a frequency denominator.

---

## Planned architecture

```
data/raw/        immutable downloads (WHO MTM, Pf7, admin-1 geometry)
pipeline/        Python — ingestion, geolocation, Beta-Binomial estimation,
                 gap prioritisation, sampling algorithms, validation experiments
data/processed/  Parquet analytical tables + JSON model outputs + reproducibility manifest
api/             FastAPI — typed Pydantic responses, all scientific computation
web/             Next.js + TypeScript + Tailwind + MapLibre GL + Plotly — rendering only
```

Surfaces: Global Intelligence Dashboard, Regional Intelligence, Methods & Provenance (built);
Surveillance Gap Identification, Adaptive Sampling Engine, Scenario Laboratory, Validation &
Evidence Center (specified, not built). See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## What the data says

From the built pipeline, not from hand-written copy:

- **Prevalence evidence and genomic surveillance barely overlap.** 97 admin-1 regions have a usable
  prevalence survey and 95 have genomic sampling, but only **24 have both**.
- **120 of 203 regions have insufficient evidence** to estimate pfhrp2 prevalence. They render in a
  neutral hatch labelled "insufficient evidence — not low risk", never on the signal ramp.
- **A third of pfhrp2 genotype calls never resolved** (5,168 of 16,203), and none is counted as an
  intact gene.
- **The evidence is ageing**: usable surveys have a median year of 2013, with only 2 from 2021 or
  later. Estimates are recency-discounted, which widens their intervals rather than hiding it.
- Highest-signal regions — Djibouti 73%, Oromiya (Ethiopia) 51%, Loreto (Peru) 55%, Acre (Brazil)
  53% — match the pfhrp2-deletion hotspots reported in the literature, which is a useful check that
  the pipeline is behaving.

---

## Scientific integrity commitments

- Observed data, statistical estimates and model projections are always distinguished, in the
  schema, the API and the interface.
- Every displayed number carries its source and snapshot date.
- Unknown genotype calls are never treated as intact genes.
- A region with insufficient data is never presented as a low-risk region.
- pfhrp2, pfhrp3 and dual deletions are kept distinct throughout.
- Priority scores decompose into published component formulas with the contributing data shown —
  no opaque risk ratings.
- The Evidence Center reports only real experiment outputs. No fabricated validation metrics.

## Reproducibility

Raw inputs are immutable and hashed. Every pipeline run records input SHA-256s, snapshot dates,
pipeline commit, parameter values, and rows dropped with reasons, in
`data/processed/manifest.json`. Validation experiments are seeded.

## Acknowledgements

MalariaGEN Pf7 (Wellcome Sanger Institute); WHO Global Malaria Programme Malaria Threats Map;
MRC-IDE DRpower for the curated MTM snapshot and the cluster-adjusted prevalence methodology.
