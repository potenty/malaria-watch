# Pre-registration — retrospective validation of the adaptive sampling strategy

**Status: written and committed before any experiment code was written or any
result was seen.** The git history is the evidence: this file's commit precedes
the commit that adds `pipeline/malariawatch/validation.py`. Nothing in the
analysis plan below may be revised after seeing results; deviations, if any, are
recorded in a clearly marked section at the end, with reasons, and the original
text left intact.

Author: MalariaWatch. Date: 2026-12-27. Gene: **pfhrp2**. Analytic unit: admin-1.

---

## 1. The question

The sampling engine allocates a surveillance budget to maximise expected
information gain, under one of three objectives:

| Objective | Maximises expected reduction in |
|---|---|
| `decision` | probability of misclassifying a region against the WHO 5% threshold |
| `variance` | posterior variance |
| `entropy`  | posterior differential entropy |

Phase 4 showed the adaptive strategy leads on its own objective but **not** on
every metric: at a 900-sample budget it had the best expected misclassification
while prevalence-proportional tipped more regions over the resolution line.
Those were *model-based expectations computed from the same posteriors the
strategy optimises*, so they cannot settle anything — a strategy that optimises a
quantity will, unsurprisingly, score well on that quantity.

**This experiment asks whether the strategy's advantage survives contact with
held-out real observations, and which objective should therefore be the
default.**

---

## 2. Data and candidate universe

Validation requires regions where data can be hidden and then revealed, so the
universe is **the 39 admin-1 regions with at least two usable pfhrp2 prevalence
surveys**: 126 surveys, 11,721 tests, 20 countries. "Usable" is the existing
pipeline definition (`include_in_prevalence`, n ≥ 10, bias exclusions applied).

**This restriction is the single largest limitation of the design and is
reported as such in the Evidence Center, not buried here.** The strategy's
intended use is largely in regions with thin or no evidence; those regions
cannot appear in a holdout because they have nothing to hold out. The
experiment therefore tests the allocation rule on better-surveyed regions and
assumes the mechanism generalises. It is evidence about the rule, not proof
about the deployment setting.

Loreto (Peru) contributes 21 of the 126 surveys (17%). A pre-registered
sensitivity analysis excludes it (§6, F4).

---

## 3. Ground truth

For each region, the **full-data posterior** is the Beta-Binomial posterior
built from *all* its usable surveys, with the standard pipeline treatment
(Jeffreys prior, cluster adjustment at ICC 0.05, recency discounting at a 10-year
half-life).

- **Primary truth label** `D_full(r)`: which side of the 5% threshold the
  full-data posterior *mean* falls on. This is crisp for all 39 regions.
- It is explicitly an estimate, not a gold standard. No gold standard exists:
  there is no independent measurement of true regional deletion prevalence.
  Calling it "truth" is shorthand for "the best estimate available from all the
  data we have", and the Evidence Center must say so.
- **Sensitivity**: repeat on the subset where the full-data posterior actually
  resolves the question at DRpower's 0.95 criterion (§6, F6).

---

## 4. Replicate procedure

For each seed `s` in `0..199` (200 seeds, pre-registered, fixed RNG):

1. **Hide data.** Within each region independently, randomly assign its surveys
   so that roughly half are *known* and the rest *hidden*, with at least one in
   each. Hiding is at survey level, not test level, because surveys are the unit
   that arrives in reality.
2. **Current knowledge.** Build each region's posterior from its known surveys
   only, with the same pipeline treatment as production.
3. **Allocate.** Each strategy distributes a budget `B` across the 39 regions in
   batches of 30, subject to the existing per-region cap and, additionally,
   capped at the number of hidden tests that region actually has — no strategy
   may be credited with revealing data that does not exist.
4. **Reveal.** For a region allocated `m` samples, draw `m` outcomes **without
   replacement** from the bag of that region's hidden observations
   (`n_hidden` tests of which `k_hidden` are deletions): a hypergeometric draw
   from real held-out results. No outcome is simulated from the model.
5. **Update** each region's posterior with the revealed counts.
6. **Score** against `D_full` (§5).

Strategies compared, all with identical budgets and caps:

`adaptive(decision)`, `adaptive(variance)`, `adaptive(entropy)`, `random`,
`prevalence_proportional`, `coverage_based`, `uniform`.

Budget grid: **{300, 900, 1500, 3000}**. **Primary analysis at B = 900**; the
others are reported and are not the basis of any default-setting decision.

---

## 5. Metrics

**Primary endpoint — decision-error rate.** The fraction of the 39 regions whose
post-sampling posterior mean falls on the opposite side of 5% from `D_full`.
Lower is better. Chosen because the platform exists to inform an RDT policy
decision, so being on the correct side of the threshold is the outcome that
matters.

Secondary, reported but not decisive:

- **Estimation error**: mean |post-sampling posterior mean − full-data posterior mean|.
- **Resolution count**: regions newly crossing the 0.95 decision criterion.
- **Mean 95% credible-interval width** after sampling.

Uncertainty on every comparison: **bias-corrected bootstrap over seeds, 10,000
resamples, 95% CI on the paired difference** between a strategy and its
comparator. Paired, because all strategies see the same hidden/known split
within a seed.

---

## 6. Falsification criteria — what would make the strategy wrong

Each is a statement that, if true, counts against the adaptive strategy. These
are fixed now.

- **F1 (primary).** *Adaptive(decision) does not beat random.* Falsified if the
  95% bootstrap CI on (random decision-error − adaptive(decision) decision-error)
  does **not** lie entirely above 0 at B = 900.
  → If F1 fires, the adaptive strategy is not justified as a default and the
  Evidence Center must say it failed, in those words.
- **F2.** *Adaptive(decision) does not beat prevalence-proportional* on the
  primary endpoint, by the same CI rule. Prevalence-proportional is the strongest
  simple heuristic and the one a programme would most plausibly use.
- **F3.** *The objective does not matter.* Falsified if one single strategy wins
  **every** metric at B = 900. The platform's thesis is that the best allocation
  depends on the programme's objective; if one strategy dominates everything,
  that thesis is wrong and the interface should stop presenting a choice.
- **F4.** *The result is driven by Loreto.* Falsified if excluding Loreto flips
  the sign of the F1 or F2 point estimate.
- **F5.** *The result is an artefact of the nuisance parameters.* Falsified if
  the sign of the F1 point estimate flips under ICC ∈ {0, 0.05, 0.10} or
  recency half-life ∈ {5, 10, 20} years.
- **F6.** *The result depends on the soft truth label.* Falsified if the sign of
  the F1 point estimate flips when restricted to regions whose full-data
  posterior resolves at 0.95.

## 7. Decision rules, fixed in advance

1. **Default objective.** It becomes whichever objective wins the primary
   endpoint with a 95% CI excluding 0 against *both* random and
   prevalence-proportional. If no objective clears that bar, the default stays
   `decision` and is labelled **"not validated"** in the interface.
2. **If F1 fires**, the Evidence Center leads with the failure, the sampling
   pages carry a warning that targeting is not demonstrated to beat random on
   this evidence, and no default is changed on the strength of expectations
   alone.
3. **If F3 fires**, the objective selector is demoted from a headline choice to a
   secondary control, because presenting a choice that does not matter would
   mislead.
4. **Reporting is unconditional.** Every strategy, metric, budget and robustness
   cell is written to the results artefact and displayed, whatever the direction.
   No metric may be dropped after the fact; no strategy may be removed for
   performing badly.

## 8. Reproducibility

Seeded (`numpy.random.default_rng`), parameterised, and written to
`data/processed/validation.json` with the git commit, parameters, input hashes
and per-seed records. The Evidence Center reads only that artefact and computes
nothing itself.

---

## 9. Deviations from this plan

Completed after the experiment.

**Deviations from the analysis plan: none.** Every element of §4–§7 was executed
as written: 200 seeds, the four-budget grid, the primary endpoint at B = 900,
all seven strategies, all six falsification criteria, and the decision rule
applied mechanically rather than by judgement.

**One addition, clearly marked.** The *budget-dependence* of the best objective
was not pre-registered. Having seen the summary table, the crossover between
objectives across the budget grid was an obvious question, so it was computed —
and is reported in a separate `exploratory_budget_trend` block, labelled
"exploratory, not pre-registered" in the artefact and in the interface. It is
not a confirmatory test and did not influence the default-setting rule, which
used only the pre-registered primary endpoint at B = 900.

**A result the plan did not anticipate.** §7's rule names whichever objective
clears the bar on the primary endpoint. All three adaptive objectives cleared
it, and the one with the lowest decision-error rate was `entropy`, not
`decision` — even though `decision` is the objective that explicitly optimises
the threshold question. The rule was applied as written and the default is
`entropy`. This was neither predicted nor preferred; it is what the pre-committed
criterion selected.
