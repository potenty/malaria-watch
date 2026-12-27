"use client";

import { useState } from "react";
import { KindTag, Panel, num, pct } from "@/components/primitives";
import { compareScenarios } from "@/lib/client-api";
import type {
  Gene,
  GapType,
  SamplingObjective,
  SamplingStrategy,
  ScenarioComparison,
  ScenarioConfig,
} from "@/lib/types";

const STRATEGIES: { id: SamplingStrategy; label: string }[] = [
  { id: "adaptive", label: "Adaptive" },
  { id: "random", label: "Random" },
  { id: "prevalence_proportional", label: "Prevalence-proportional" },
  { id: "coverage_based", label: "Coverage-based" },
  { id: "uniform", label: "Uniform" },
];

const OBJECTIVES: { id: SamplingObjective; label: string }[] = [
  { id: "decision", label: "Resolve 5% question" },
  { id: "variance", label: "Narrow intervals" },
  { id: "entropy", label: "Maximise bits" },
];

const GENES: Gene[] = ["pfhrp2", "pfhrp3", "dual"];

const GAP_TYPES: { id: GapType | ""; label: string }[] = [
  { id: "", label: "All regions" },
  { id: "genomic_only", label: "Sequenced, never surveyed" },
  { id: "survey_only", label: "Surveyed, no genomics" },
  { id: "no_evidence", label: "No usable evidence" },
  { id: "both_streams", label: "Both streams" },
];

function defaultScenarios(): ScenarioConfig[] {
  return [
    {
      name: "Adaptive, resolve threshold",
      budget: 1500,
      gene: "pfhrp2",
      strategy: "adaptive",
      objective: "decision",
    },
    {
      name: "Random baseline",
      budget: 1500,
      gene: "pfhrp2",
      strategy: "random",
      objective: "decision",
    },
  ];
}

export function ScenarioLab({ initial }: { initial: ScenarioComparison }) {
  const [configs, setConfigs] = useState<ScenarioConfig[]>(defaultScenarios());
  const [data, setData] = useState<ScenarioComparison>(initial);
  const [loading, setLoading] = useState(false);
  const [dirty, setDirty] = useState(false);

  const update = (index: number, patch: Partial<ScenarioConfig>) => {
    setConfigs(configs.map((c, i) => (i === index ? { ...c, ...patch } : c)));
    setDirty(true);
  };

  const run = () => {
    setLoading(true);
    compareScenarios(configs)
      .then(setData)
      .then(() => setDirty(false))
      .finally(() => setLoading(false));
  };

  const addScenario = () => {
    if (configs.length >= 6) return;
    setConfigs([
      ...configs,
      {
        name: `Scenario ${configs.length + 1}`,
        budget: 1500,
        gene: "pfhrp2",
        strategy: "coverage_based",
        objective: "decision",
      },
    ]);
    setDirty(true);
  };

  const best = {
    gain: Math.max(...data.scenarios.map((s) => s.outcome.total_expected_gain)),
    misclass: Math.min(
      ...data.scenarios.map((s) => s.outcome.mean_misclassification_after),
    ),
    narrowing: Math.max(...data.scenarios.map((s) => s.outcome.mean_ci_narrowing)),
    resolved: Math.max(
      ...data.scenarios.map((s) => s.outcome.expected_regions_resolved),
    ),
  };

  return (
    <>
      <div className="mb-4 rounded-sm border border-signal-low/30 bg-signal-low/5 px-4 py-2.5">
        <span className="label text-signal-low">Hypothetical scenarios</span>
        <p className="mt-0.5 text-[11.5px] leading-snug text-ink-dim">
          None of these configurations has been deployed. Every figure is an
          expectation under the current posteriors and the stated assumptions.
        </p>
      </div>

      <Panel
        title="Configure scenarios"
        subtitle="Vary budget, gene, strategy, objective and geographic focus, then compare side by side"
        className="mb-5"
        action={
          <div className="flex items-center gap-2">
            {configs.length < 6 && (
              <button
                onClick={addScenario}
                className="transition-quick text-[11px] text-accent hover:text-accent-bright"
              >
                + Add
              </button>
            )}
            <button
              onClick={run}
              disabled={loading || !dirty}
              className="transition-quick rounded-sm border border-accent/40 bg-accent/10 px-2.5 py-1 text-[11px] text-accent disabled:opacity-40"
            >
              {loading ? "Running…" : dirty ? "Run scenarios" : "Up to date"}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          {configs.map((config, index) => (
            <div
              key={index}
              className="grid grid-cols-1 gap-3 rounded-sm border border-hairline bg-panel-raised/30 px-3 py-3 sm:grid-cols-2 xl:grid-cols-6"
            >
              <label className="block">
                <span className="label">Name</span>
                <input
                  value={config.name ?? ""}
                  onChange={(e) => update(index, { name: e.target.value })}
                  className="mt-1 w-full rounded-sm border border-hairline bg-panel px-2 py-1 text-[11.5px] text-ink"
                />
              </label>
              <label className="block">
                <span className="label">Budget</span>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  step={300}
                  value={config.budget}
                  onChange={(e) =>
                    update(index, { budget: Number(e.target.value) })
                  }
                  className="numeric mt-1 w-full rounded-sm border border-hairline bg-panel px-2 py-1 text-[11.5px] text-ink"
                />
              </label>
              <label className="block">
                <span className="label">Gene</span>
                <select
                  value={config.gene}
                  onChange={(e) =>
                    update(index, { gene: e.target.value as Gene })
                  }
                  className="mt-1 w-full rounded-sm border border-hairline bg-panel px-2 py-1 text-[11.5px] text-ink"
                >
                  {GENES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="label">Strategy</span>
                <select
                  value={config.strategy}
                  onChange={(e) =>
                    update(index, {
                      strategy: e.target.value as SamplingStrategy,
                    })
                  }
                  className="mt-1 w-full rounded-sm border border-hairline bg-panel px-2 py-1 text-[11.5px] text-ink"
                >
                  {STRATEGIES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="label">Objective</span>
                <select
                  value={config.objective}
                  onChange={(e) =>
                    update(index, {
                      objective: e.target.value as SamplingObjective,
                    })
                  }
                  className="mt-1 w-full rounded-sm border border-hairline bg-panel px-2 py-1 text-[11.5px] text-ink"
                >
                  {OBJECTIVES.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="label">Focus</span>
                <select
                  value={config.gap_type ?? ""}
                  onChange={(e) =>
                    update(index, {
                      gap_type: (e.target.value || null) as GapType | null,
                    })
                  }
                  className="mt-1 w-full rounded-sm border border-hairline bg-panel px-2 py-1 text-[11.5px] text-ink"
                >
                  {GAP_TYPES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ))}
        </div>
      </Panel>

      <Panel
        title="Side-by-side outcomes"
        subtitle="Best value in each column in teal. A scenario leading one column often trails another."
        className="mb-5"
        action={<KindTag kind="projection" />}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left">
            <thead>
              <tr className="border-b border-hairline">
                <th className="label pb-2 font-normal">Scenario</th>
                <th className="label pb-2 text-right font-normal">Budget</th>
                <th className="label pb-2 text-right font-normal">Expected gain</th>
                <th className="label pb-2 text-right font-normal">Misclass. after</th>
                <th className="label pb-2 text-right font-normal">CrI narrowing</th>
                <th className="label pb-2 text-right font-normal">Newly resolved</th>
                <th className="label pb-2 text-right font-normal">Regions</th>
              </tr>
            </thead>
            <tbody>
              {data.scenarios.map((scenario) => {
                const o = scenario.outcome;
                const mark = (value: number, key: keyof typeof best) =>
                  Math.abs(value - best[key]) < 1e-9
                    ? "text-accent"
                    : "text-ink-dim";
                return (
                  <tr
                    key={scenario.name}
                    className="border-b border-hairline/60 align-top"
                  >
                    <td className="py-2 pr-3">
                      <span className="text-[12px] text-ink">{scenario.name}</span>
                      <div className="mt-0.5 text-[10.5px] text-ink-muted">
                        {o.label} · {scenario.config.gene} ·{" "}
                        {scenario.config.objective}
                        {scenario.config.gap_type
                          ? ` · ${scenario.config.gap_type.replace(/_/g, " ")}`
                          : ""}
                      </div>
                    </td>
                    <td className="numeric py-2 text-right text-[12px] text-ink-dim">
                      {num(scenario.config.budget)}
                    </td>
                    <td
                      className={`numeric py-2 text-right text-[12px] ${mark(o.total_expected_gain, "gain")}`}
                    >
                      {o.total_expected_gain.toFixed(2)}
                    </td>
                    <td
                      className={`numeric py-2 text-right text-[12px] ${mark(o.mean_misclassification_after, "misclass")}`}
                    >
                      {o.mean_misclassification_after.toFixed(4)}
                    </td>
                    <td
                      className={`numeric py-2 text-right text-[12px] ${mark(o.mean_ci_narrowing, "narrowing")}`}
                    >
                      {o.mean_ci_narrowing.toFixed(4)}
                    </td>
                    <td
                      className={`numeric py-2 text-right text-[12px] ${mark(o.expected_regions_resolved, "resolved")}`}
                    >
                      {o.expected_regions_resolved.toFixed(0)}
                    </td>
                    <td className="numeric py-2 text-right text-[12px] text-ink-muted">
                      {o.regions_sampled.toFixed(0)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="mb-5 grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {data.scenarios.map((scenario) => (
          <Panel
            key={scenario.name}
            title={scenario.name}
            subtitle="Top allocations"
          >
            {scenario.top_regions.length === 0 ? (
              <p className="text-[11.5px] text-ink-dim">
                No viable allocation at this budget.
              </p>
            ) : (
              <ul className="space-y-2">
                {scenario.top_regions.map((rec) => (
                  <li key={rec.region_id} className="text-[11.5px]">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-ink">{rec.admin1}</span>
                      <span className="numeric text-[11px] text-accent">
                        {rec.samples_allocated}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-ink-muted">
                      {rec.country} · CrI {pct(rec.expected_ci_width_before)} →{" "}
                      {pct(rec.expected_ci_width_after)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Trade-offs" subtitle="Why no single configuration dominates">
          <ul className="space-y-2">
            {data.tradeoffs.map((item) => (
              <li
                key={item}
                className="flex gap-1.5 text-[11.5px] leading-snug text-ink-dim"
              >
                <span className="text-ink-muted">·</span>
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
