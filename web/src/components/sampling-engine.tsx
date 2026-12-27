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

const OBJECTIVES: { id: SamplingObjective; label: string; blurb: string }[] = [
  {
    id: "decision",
    label: "Resolve the 5% question",
    blurb:
      "Maximise expected reduction in the chance of calling a region wrongly against the WHO threshold. The objective aligned with an actual RDT policy decision.",
  },
  {
    id: "variance",
    label: "Narrow intervals",
    blurb:
      "Maximise expected reduction in posterior variance — general-purpose precision, regardless of which decision it serves.",
  },
  {
    id: "entropy",
    label: "Maximise information (bits)",
    blurb:
      "Maximise expected reduction in differential entropy. Closest to a pure information-theoretic reading of 'learn the most'.",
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

        <div className="mt-4 border-t border-hairline pt-3">
          <span className="label">Optimisation objective</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {OBJECTIVES.map((o) => (
              <button
                key={o.id}
                onClick={() => setObjective(o.id)}
                aria-pressed={objective === o.id}
                className={`transition-quick rounded-sm border px-2.5 py-1 text-[11.5px] ${
                  objective === o.id
                    ? "border-accent/50 bg-accent/10 text-accent"
                    : "border-hairline text-ink-dim hover:border-hairline-strong hover:text-ink"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-snug text-ink-muted">
            {objectiveInfo.blurb}
          </p>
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
