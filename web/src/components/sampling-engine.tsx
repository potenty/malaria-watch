"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { KindTag, Panel, num, pct } from "@/components/primitives";
import { getAllocation } from "@/lib/client-api";
import type {
  AllocationResponse,
  SamplingObjective,
  StrategyOutcome,
} from "@/lib/types";

const BUDGETS = [300, 600, 900, 1500, 3000, 6000, 12000];

interface ObjectiveSpec {
  id: SamplingObjective;
  label: string;
  question: string;
  blurb: string;
  bestFor: string;
  costs: string;
  validated: string;
}

/**
 * The objective is the single most consequential choice on this page, so it is
 * presented as a question about the programme rather than as a technical knob.
 * The "validated" line on each is the retrospective holdout result, not a claim.
 */
const OBJECTIVES: ObjectiveSpec[] = [
  {
    id: "decision",
    label: "Settle the RDT decision",
    question: "Which regions should switch away from HRP2-only RDTs?",
    blurb:
      "Maximises expected reduction in the chance of calling a region wrongly against the WHO 5% threshold. Concentrates the budget on regions already close to a confident answer.",
    bestFor:
      "Tight budgets, and programmes that must defend a switch decision region by region.",
    costs:
      "Leaves wide-open regions untouched, so overall estimates stay poor and it saturates as budget grows.",
    validated:
      "Best of the three on held-out threshold accuracy at a 300-sample budget, and it resolves the most regions outright at every budget — but it is overtaken from 900 samples upward.",
  },
  {
    id: "entropy",
    label: "Learn the most overall",
    question: "Where is our picture of deletion spread weakest?",
    blurb:
      "Maximises expected reduction in differential entropy. Spreads across more regions than the decision objective, buying breadth rather than depth.",
    bestFor:
      "Larger budgets, and programmes building a baseline picture rather than defending one decision.",
    costs:
      "Resolves fewer individual regions outright, so no single region's answer is nailed down as firmly.",
    validated:
      "Lowest held-out threshold-error rate at the 900-sample primary endpoint, and the pre-registered rule selected it as the default. Its margin over the decision objective widens as budget grows.",
  },
  {
    id: "variance",
    label: "Tighten every estimate",
    question: "How precise are our prevalence estimates?",
    blurb:
      "Maximises expected reduction in posterior variance — general-purpose precision, regardless of which decision it serves.",
    bestFor:
      "Producing numbers others will reuse: reports, models, cross-region comparison.",
    costs:
      "Optimises precision rather than the decision, so it can spend heavily refining regions whose answer was never in doubt.",
    validated:
      "Best on held-out estimation error and interval width, and second on threshold accuracy. The strongest choice when the output is an estimate rather than a decision.",
  },
];

function MetricRow({
  outcome,
  best,
  isAdaptive,
}: {
  outcome: StrategyOutcome;
  best: Record<string, number>;
  isAdaptive: boolean;
}) {
  const cell = (value: number, key: string, format: (v: number) => string) => {
    const isBest = Math.abs(value - best[key]) < 1e-9;
    return (
      <td
        className={`numeric py-2 text-right text-[12px] ${
          isBest ? "text-accent" : "text-ink-dim"
        }`}
      >
        {format(value)}
      </td>
    );
  };

  return (
    <tr
      className={`border-b border-hairline/60 ${
        isAdaptive ? "bg-accent/5" : ""
      }`}
    >
      <td className="py-2 pr-3">
        <span
          className={`text-[12px] ${isAdaptive ? "text-ink" : "text-ink-dim"}`}
          title={outcome.description}
        >
          {outcome.label}
        </span>
      </td>
      {cell(outcome.total_expected_gain, "gain", (v) => v.toFixed(2))}
      {cell(outcome.mean_misclassification_after, "misclass", (v) => v.toFixed(4))}
      {cell(outcome.mean_ci_narrowing, "narrowing", (v) => v.toFixed(4))}
      {cell(outcome.expected_regions_resolved, "resolved", (v) => v.toFixed(0))}
      <td className="numeric py-2 text-right text-[12px] text-ink-muted">
        {outcome.regions_sampled.toFixed(0)}
      </td>
    </tr>
  );
}

export function SamplingEngine({ initial }: { initial: AllocationResponse }) {
  const [budget, setBudget] = useState(initial.budget);
  const [objective, setObjective] = useState<SamplingObjective>(initial.objective);
  const [data, setData] = useState<AllocationResponse>(initial);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (budget === initial.budget && objective === initial.objective) {
      queueMicrotask(() => setData(initial));
      return;
    }
    let cancelled = false;
    const handle = setTimeout(() => {
      setLoading(true);
      getAllocation({ budget, objective })
        .then((next) => {
          if (!cancelled) setData(next);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [budget, objective, initial]);

  const best: Record<string, number> = {
    gain: Math.max(...data.comparison.map((c) => c.total_expected_gain)),
    misclass: Math.min(...data.comparison.map((c) => c.mean_misclassification_after)),
    narrowing: Math.max(...data.comparison.map((c) => c.mean_ci_narrowing)),
    resolved: Math.max(...data.comparison.map((c) => c.expected_regions_resolved)),
  };

  const adaptive = data.comparison.find((c) => c.strategy === "adaptive");
  const adaptiveWinsGain = adaptive
    ? Math.abs(adaptive.total_expected_gain - best.gain) < 1e-9
    : false;
  const adaptiveWinsResolved = adaptive
    ? Math.abs(adaptive.expected_regions_resolved - best.resolved) < 1e-9
    : false;

  const objectiveInfo = OBJECTIVES.find((o) => o.id === objective)!;
  const defaultObjective: SamplingObjective = "entropy";

  return (
    <>
      <div className="mb-4 rounded-sm border border-signal-low/30 bg-signal-low/5 px-4 py-2.5">
        <span className="label text-signal-low">Hypothetical scenario</span>
        <p className="mt-0.5 text-[11.5px] leading-snug text-ink-dim">
          Everything below is a model-based expectation under stated assumptions,
          computed from current posteriors. It is not a prediction of field
          outcomes, and no sampling described here has taken place.
        </p>
      </div>

      {/* The objective comes before the budget: it is the choice that decides
          which allocation is "best", and burying it in a default would hide the
          platform's central finding. */}
      <Panel
        title="What is this budget for?"
        subtitle="The objective decides which allocation is best. There is no neutral default — the holdout showed a different winner for each."
        className="panel-interactive mb-5"
        action={<KindTag kind="projection" />}
      >
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
          {OBJECTIVES.map((option) => {
            const active = objective === option.id;
            return (
              <button
                key={option.id}
                onClick={() => setObjective(option.id)}
                aria-pressed={active}
                className={`transition-quick rounded-sm border px-3 py-2.5 text-left ${
                  active
                    ? "border-accent/55 bg-accent/10"
                    : "border-hairline bg-panel-raised/25 hover:border-hairline-strong hover:bg-panel-raised/50"
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={`text-[12.5px] ${active ? "text-accent" : "text-ink"}`}
                  >
                    {option.label}
                  </span>
                  {option.id === defaultObjective && (
                    <span className="label shrink-0 text-ink-muted">
                      validated default
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] leading-snug text-ink-dim">
                  {option.question}
                </p>
                <dl className="mt-2 space-y-1 border-t border-hairline pt-1.5">
                  <div>
                    <dt className="label">Best for</dt>
                    <dd className="text-[10.5px] leading-snug text-ink-muted">
                      {option.bestFor}
                    </dd>
                  </div>
                  <div>
                    <dt className="label">Trade-off</dt>
                    <dd className="text-[10.5px] leading-snug text-ink-muted">
                      {option.costs}
                    </dd>
                  </div>
                </dl>
              </button>
            );
          })}
        </div>

        <div className="mt-3 rounded-sm border border-accent/25 bg-accent/5 px-3 py-2.5">
          <span className="label text-accent">
            What the holdout found about this choice
          </span>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-dim">
            {objectiveInfo.validated}
          </p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
            Three objectives, three different winners: the information objective
            makes the fewest wrong threshold calls, the variance objective gives
            the most precise estimates, and the decision objective resolves the
            most regions outright. No allocation is best in general — which is
            why this is a question and not a setting.{" "}
            <Link
              href="/evidence"
              className="transition-quick text-accent hover:text-accent-bright"
            >
              See the evidence →
            </Link>
          </p>
        </div>
      </Panel>

      <Panel
        title="Sampling budget"
        subtitle={`${num(data.candidates_considered)} candidate regions · batches of ${data.batch_size} · minimum ${data.min_batch_per_region} per region · cap ${data.region_cap}`}
        className="mb-5"
        action={loading ? <span className="label">computing…</span> : undefined}
      >
        <div className="flex flex-wrap items-center gap-2">
          {BUDGETS.map((value) => (
            <button
              key={value}
              onClick={() => setBudget(value)}
              aria-pressed={budget === value}
              className={`transition-quick rounded-sm border px-2.5 py-1 text-[11.5px] ${
                budget === value
                  ? "border-accent/50 bg-accent/10 text-accent"
                  : "border-hairline text-ink-dim hover:border-hairline-strong hover:text-ink"
              }`}
            >
              <span className="numeric">{num(value)}</span> samples
            </button>
          ))}
        </div>


      </Panel>

      <Panel
        title="Strategy comparison"
        subtitle={`Expected outcomes at a budget of ${num(budget)} samples. Best value in each column in teal.`}
        className="mb-5"
        action={<KindTag kind="projection" />}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left">
            <thead>
              <tr className="border-b border-hairline">
                <th className="label pb-2 font-normal">Strategy</th>
                <th className="label pb-2 text-right font-normal">
                  Expected gain
                </th>
                <th className="label pb-2 text-right font-normal">
                  Misclass. after
                </th>
                <th className="label pb-2 text-right font-normal">CrI narrowing</th>
                <th className="label pb-2 text-right font-normal">
                  Newly resolved
                </th>
                <th className="label pb-2 text-right font-normal">Regions</th>
              </tr>
            </thead>
            <tbody>
              {data.comparison.map((outcome) => (
                <MetricRow
                  key={outcome.strategy}
                  outcome={outcome}
                  best={best}
                  isAdaptive={outcome.strategy === "adaptive"}
                />
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 rounded-sm border border-hairline bg-panel-raised/40 px-3 py-2.5">
          <span className="label">What this comparison shows</span>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-dim">
            {adaptiveWinsGain ? (
              <>
                The adaptive strategy leads on expected gain under the selected
                objective
                {data.adaptive_advantage.vs_best_baseline_gain_ratio ? (
                  <>
                    {" "}
                    by{" "}
                    <span className="numeric text-accent">
                      {data.adaptive_advantage.vs_best_baseline_gain_ratio.toFixed(2)}×
                    </span>{" "}
                    over the best baseline
                  </>
                ) : null}
                .
              </>
            ) : (
              <>
                The adaptive strategy does <span className="text-ink">not</span>{" "}
                lead on expected gain at this budget and objective.
              </>
            )}{" "}
            {!adaptiveWinsResolved && (
              <>
                It does <span className="text-ink">not</span> lead on the count of
                regions tipped over the resolution line — a baseline that spreads
                effort more thinly tips more marginal regions across the threshold
                while leaving each less firmly resolved. Both metrics are shown
                because optimising the expected misclassification is not the same
                as maximising how many regions cross a fixed cutoff.
              </>
            )}{" "}
            {adaptive && (
              <>
                {adaptive.regions_already_resolved.toFixed(0)} regions were already
                resolved before any additional sampling; the
                &ldquo;newly resolved&rdquo; column counts only movement beyond
                that.
              </>
            )}
          </p>
        </div>
      </Panel>

      <Panel
        title="Recommended sampling locations"
        subtitle={`Adaptive allocation of ${num(budget)} samples, ranked by expected information gain`}
        action={<KindTag kind="projection" />}
      >
        {data.recommendations.length === 0 ? (
          <p className="text-[12px] text-ink-dim">
            Budget is below the minimum viable deployment of{" "}
            {data.min_batch_per_region} samples, so no allocation is proposed.
          </p>
        ) : (
          <div className="space-y-1.5">
            {data.recommendations.slice(0, 20).map((rec) => (
              <div
                key={rec.region_id}
                className="rounded-sm border border-hairline bg-panel-raised/30 px-3 py-2.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/regions/${rec.region_id}`}
                      className="transition-quick text-[12.5px] text-ink hover:text-accent"
                    >
                      {rec.admin1}
                    </Link>
                    <span className="ml-1.5 text-[11px] text-ink-muted">
                      {rec.country}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-3">
                    <span className="numeric text-[12px] text-accent">
                      {rec.samples_allocated} samples
                    </span>
                    <span className="numeric text-[11px] text-ink-muted">
                      gain {rec.expected_information_gain.toFixed(3)}
                    </span>
                  </div>
                </div>

                <p className="mt-1.5 text-[11px] leading-snug text-ink-dim">
                  {rec.reason}
                </p>

                <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                  <div className="flex gap-1.5">
                    <dt className="text-[10.5px] text-ink-muted">
                      Expected 95% CrI
                    </dt>
                    <dd className="numeric text-[10.5px] text-ink-dim">
                      {pct(rec.expected_ci_width_before)} →{" "}
                      <span className="text-accent">
                        {pct(rec.expected_ci_width_after)}
                      </span>
                    </dd>
                  </div>
                  <div className="flex gap-1.5">
                    <dt className="text-[10.5px] text-ink-muted">Misclass. risk</dt>
                    <dd className="numeric text-[10.5px] text-ink-dim">
                      {rec.misclassification_before.toFixed(3)} →{" "}
                      <span className="text-accent">
                        {rec.expected_misclassification_after.toFixed(3)}
                      </span>
                    </dd>
                  </div>
                  <div className="flex gap-1.5">
                    <dt className="text-[10.5px] text-ink-muted">Existing</dt>
                    <dd className="numeric text-[10.5px] text-ink-dim">
                      n_eff {rec.n_existing_tested} · {num(rec.n_genomic_samples)}{" "}
                      genomic
                    </dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Assumptions">
          <ul className="space-y-2">
            {data.assumptions.map((item) => (
              <li
                key={item}
                className="flex gap-1.5 text-[11px] leading-snug text-ink-muted"
              >
                <span>·</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Caveats">
          <ul className="space-y-2">
            {data.caveats.map((item) => (
              <li
                key={item}
                className="flex gap-1.5 text-[11px] leading-snug text-ink-muted"
              >
                <span>·</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
