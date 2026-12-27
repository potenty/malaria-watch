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

**Phase 1 (architecture & data feasibility) complete.** Datasets downloaded, schemas verified by
profiling the actual files, feasibility and data-dictionary written, architecture and data model
proposed. Implementation has not started.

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

Planned surfaces: Global Intelligence Dashboard, Regional Intelligence, Surveillance Gap
Identification, Adaptive Sampling Engine, Scenario Laboratory, Validation & Evidence Center,
Methods & Provenance. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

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
