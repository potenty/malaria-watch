import { Panel, num } from "@/components/primitives";
import { Reveal } from "@/components/linked-hover";
import { DataUnavailable } from "@/components/data-unavailable";
import { getValidation } from "@/lib/api";
import type {
  ValidationComparison,
  ValidationCriterion,
  ValidationResponse,
} from "@/lib/types";

// Rendered at request time, not build time. These pages read the API, and a
// fresh deployment builds the frontend before the API is necessarily live, so
// prerendering here would make the first deploy fail on an unreachable API.
export const dynamic = "force-dynamic";

const METRIC_LABELS: Record<string, string> = {
  decision_error_rate: "Decision-error rate",
  estimation_error: "Estimation error",
  mean_ci_width: "Mean 95% CrI width",
  regions_newly_resolved: "Regions newly resolved",
};

const METRIC_DIRECTION: Record<string, "lower" | "higher"> = {
  decision_error_rate: "lower",
  estimation_error: "lower",
  mean_ci_width: "lower",
  regions_newly_resolved: "higher",
};

const ADAPTIVE = ["adaptive_decision", "adaptive_variance", "adaptive_entropy"];

function Unavailable({ data }: { data: ValidationResponse }) {
  return (
    <Panel title="Validation has not been run">
      <p className="text-[12.5px] leading-relaxed text-ink-dim">{data.message}</p>
      <p className="mt-2 text-[11.5px] leading-snug text-ink-muted">
        This page displays recorded experiment outputs only. Rather than show
        placeholder figures, it shows nothing. The analysis plan is at{" "}
        <span className="numeric">{data.preregistration}</span>.
      </p>
    </Panel>
  );
}

function CriterionRow({ criterion }: { criterion: ValidationCriterion }) {
  const fired = criterion.fired;
  return (
    <li
      className={`rounded-sm border px-3 py-2.5 ${
        fired
          ? "border-signal-high/45 bg-signal-high/5"
          : "border-hairline bg-panel-raised/30"
      }`}
    >
      <div className="flex items-start gap-2">
        <span
          className={`label shrink-0 rounded-sm border px-1.5 py-px ${
            fired
              ? "border-signal-high/50 text-signal-high"
              : "border-accent/40 text-accent"
          }`}
          style={{ fontSize: 10 }}
        >
          {criterion.id} {fired ? "fired" : "held"}
        </span>
        <div className="min-w-0">
          <p className="text-[12px] leading-snug text-ink">{criterion.statement}</p>
          <p className="mt-1 text-[11px] leading-snug text-ink-muted">
            {fired ? criterion.consequence : `Did not fire. ${criterion.consequence}`}
          </p>
        </div>
      </div>
    </li>
  );
}

function ComparisonBar({ comparison }: { comparison: ValidationComparison }) {
  // Scale CIs onto a shared axis so the reader can compare precision, not just
  // direction. The axis spans the largest magnitude present.
  const scale = 0.05;
  const toPct = (value: number) => (value / scale) * 50 + 50;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[11.5px] text-ink-dim">
          vs {comparison.comparator.replace(/_/g, " ")}
        </span>
        <span
          className={`numeric text-[11px] ${
            comparison.favours_strategy ? "text-accent" : "text-ink-muted"
          }`}
        >
          {comparison.mean_difference >= 0 ? "+" : ""}
          {comparison.mean_difference.toFixed(4)}
        </span>
      </div>
      <div className="relative mt-1 h-[8px] rounded-[2px] bg-panel-raised">
        {/* Zero line: the CI must clear this entirely to count. */}
        <div
          className="absolute top-[-2px] bottom-[-2px] w-px bg-ink-muted"
          style={{ left: "50%" }}
        />
        <div
          className="absolute top-0 bottom-0 rounded-[2px]"
          style={{
            left: `${Math.max(0, toPct(comparison.ci_lower))}%`,
            width: `${Math.max(1, toPct(comparison.ci_upper) - toPct(comparison.ci_lower))}%`,
            backgroundColor: comparison.favours_strategy ? "#2dd4bf" : "#64748b",
            opacity: 0.6,
          }}
        />
      </div>
      <div className="mt-0.5 flex items-baseline justify-between">
        <span className="numeric text-[10px] text-ink-muted">
          95% CI [{comparison.ci_lower.toFixed(4)}, {comparison.ci_upper.toFixed(4)}]
        </span>
        <span className="text-[10px] text-ink-muted">
          {comparison.favours_strategy ? "clears zero" : "does not clear zero"}
        </span>
      </div>
    </div>
  );
}

async function EvidencePageContent() {
  const data = await getValidation();

  if (!data.available) {
    return (
      <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
        <header className="mb-5">
          <h1 className="text-[20px] font-semibold tracking-tight text-ink">
            Evidence Center
          </h1>
        </header>
        <Unavailable data={data} />
      </div>
    );
  }

  const summary = data.summary ?? [];
  const criteria = data.criteria ?? [];
  const comparisons = data.comparisons ?? [];
  const decision = data.decision!;
  const universe = data.universe!;
  const primaryBudget = Number(data.parameters?.primary_budget ?? 900);
  const atPrimary = summary
    .filter((row) => row.budget === primaryBudget)
    .sort((a, b) => a.decision_error_rate - b.decision_error_rate);
  const budgets = [...new Set(summary.map((row) => row.budget))].sort(
    (a, b) => a - b,
  );
  const anyFired = criteria.some((criterion) => criterion.fired);

  const primaryComparisons = comparisons.filter(
    (c) => c.metric === "decision_error_rate" && c.budget === primaryBudget,
  );

  const crossover = (data.exploratory_budget_trend ?? []).filter(
    (c) => c.comparator === "adaptive_entropy",
  );

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
      <header className="mb-5">
        <h1 className="text-[20px] font-semibold tracking-tight text-ink">
          Evidence Center
        </h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-dim">
          Whether the adaptive sampling strategy actually works, tested against
          held-out real survey results under a plan fixed before the experiment
          ran. Every figure on this page is read from a recorded artefact; nothing
          here is computed when you load it.
        </p>
      </header>

      {/* Headline verdict */}
      <Reveal>
        <div
          className={`mb-5 rounded-sm border px-4 py-3.5 ${
            anyFired
              ? "border-signal-high/45 bg-signal-high/5"
              : "border-accent/35 bg-accent/5"
          }`}
        >
          <span className={`label ${anyFired ? "text-signal-high" : "text-accent"}`}>
            {anyFired ? "A falsification criterion fired" : "The strategy survived"}
          </span>
          <p className="mt-1 text-[13px] leading-relaxed text-ink">
            {anyFired ? (
              <>
                At least one pre-registered criterion that would sink the adaptive
                strategy has fired. The detail is below, unedited.
              </>
            ) : (
              <>
                None of the six pre-registered falsification criteria fired. All
                three adaptive objectives beat both random allocation and
                prevalence-proportional allocation on the primary endpoint, with
                bootstrap intervals clear of zero, and the direction holds under
                every robustness check.
              </>
            )}
          </p>
          <p className="mt-2 text-[12px] leading-relaxed text-ink-dim">
            The pre-registered decision rule then selects the default objective.
            It chose{" "}
            <span className="text-accent">
              {decision.default_objective.replace("adaptive_", "")}
            </span>
            {decision.default_objective !== "adaptive_decision" && (
              <>
                {" "}
                — <span className="text-ink">not</span> the objective that
                explicitly optimises the 5% threshold question. That was neither
                predicted nor preferred; it is what the pre-committed criterion
                selected, and the rule was applied mechanically rather than by
                judgement
              </>
            )}
            .
          </p>
        </div>
      </Reveal>

      {/* Pre-registration provenance */}
      <Reveal>
        <Panel
          title="Pre-registration"
          subtitle="Fixed and committed to git before any experiment code was written"
          className="panel-interactive mb-5"
        >
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Fact label="Plan" value={data.preregistration ?? ""} />
            <Fact label="Commit" value={(data.git_commit ?? "").slice(0, 10)} />
            <Fact
              label="Seeds"
              value={num(Number(data.parameters?.seeds ?? 0))}
            />
            <Fact
              label="Bootstrap resamples"
              value={num(Number(data.parameters?.bootstrap_resamples ?? 0))}
            />
          </div>
          <p className="mt-3 border-t border-hairline pt-2.5 text-[11.5px] leading-relaxed text-ink-dim">
            The primary endpoint is the <span className="text-ink">decision-error
            rate</span>: the share of regions whose posterior mean ends up on the
            wrong side of the WHO 5% threshold, judged against the posterior built
            from all available data. Comparisons are paired bootstrap intervals
            over seeds, because every strategy faces the identical
            hidden/known split within a seed. A strategy counts as beating a
            comparator only when the whole interval clears zero.
          </p>
        </Panel>
      </Reveal>

      {/* Criteria */}
      <Reveal>
        <Panel
          title="Falsification criteria"
          subtitle="What would have shown the strategy does not work, written in advance"
          className="panel-interactive mb-5"
        >
          <ul className="space-y-2">
            {criteria.map((criterion) => (
              <CriterionRow key={criterion.id} criterion={criterion} />
            ))}
          </ul>
        </Panel>
      </Reveal>

      {/* Primary results */}
      <Reveal>
        <Panel
          title={`Primary endpoint at a ${num(primaryBudget)}-sample budget`}
          subtitle={`${num(atPrimary[0]?.seeds ?? 0)} seeds. Best value in each column in teal. Lower is better except where noted.`}
          className="panel-interactive mb-5"
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead>
                <tr className="border-b border-hairline">
                  <th className="label pb-2 font-normal">Strategy</th>
                  {Object.keys(METRIC_LABELS).map((metric) => (
                    <th key={metric} className="label pb-2 text-right font-normal">
                      {METRIC_LABELS[metric]}
                      {METRIC_DIRECTION[metric] === "higher" && " ↑"}
                    </th>
                  ))}
                  <th className="label pb-2 text-right font-normal">Regions</th>
                </tr>
              </thead>
              <tbody>
                {atPrimary.map((row) => {
                  const isAdaptive = ADAPTIVE.includes(row.strategy);
                  return (
                    <tr
                      key={row.strategy}
                      className={`border-b border-hairline/60 ${
                        isAdaptive ? "bg-accent/5" : ""
                      }`}
                    >
                      <td className="py-2 pr-3">
                        <span
                          className={`text-[12px] ${isAdaptive ? "text-ink" : "text-ink-dim"}`}
                        >
                          {row.label}
                        </span>
                        {row.strategy === decision.default_objective && (
                          <span className="label ml-1.5 text-accent">default</span>
                        )}
                      </td>
                      {Object.keys(METRIC_LABELS).map((metric) => {
                        const values = atPrimary.map(
                          (r) => r[metric as keyof typeof r] as number,
                        );
                        const best =
                          METRIC_DIRECTION[metric] === "lower"
                            ? Math.min(...values)
                            : Math.max(...values);
                        const value = row[metric as keyof typeof row] as number;
                        const isBest = Math.abs(value - best) < 1e-12;
                        return (
                          <td
                            key={metric}
                            className={`numeric py-2 text-right text-[12px] ${
                              isBest ? "text-accent" : "text-ink-dim"
                            }`}
                          >
                            {metric === "regions_newly_resolved"
                              ? value.toFixed(2)
                              : value.toFixed(4)}
                          </td>
                        );
                      })}
                      <td className="numeric py-2 text-right text-[12px] text-ink-muted">
                        {row.regions_sampled.toFixed(1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-3 rounded-sm border border-hairline bg-panel-raised/40 px-3 py-2.5">
            <span className="label">Three objectives, three different winners</span>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-dim">
              {Object.entries(data.metric_winners ?? {}).map(([metric, winner], i) => (
                <span key={metric}>
                  {i > 0 && " · "}
                  {METRIC_LABELS[metric]}:{" "}
                  <span className="text-accent">
                    {winner.replace("adaptive_", "")}
                  </span>
                </span>
              ))}
              . Because no single strategy wins everything, the choice of
              objective is a real choice with real consequences — which is why the
              sampling engine asks you to make it rather than hiding it in a
              default.
            </p>
          </div>
        </Panel>
      </Reveal>

      {/* Paired comparisons */}
      <Reveal>
        <Panel
          title="Did it beat the baselines?"
          subtitle="Paired bootstrap on the decision-error difference. The interval must clear zero entirely."
          className="panel-interactive mb-5"
        >
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {ADAPTIVE.map((strategy) => (
              <div key={strategy}>
                <h3 className="mb-2 text-[12px] text-ink">
                  {strategy.replace("adaptive_", "Adaptive — ")}
                </h3>
                <div className="space-y-3">
                  {primaryComparisons
                    .filter((c) => c.strategy === strategy)
                    .map((comparison) => (
                      <ComparisonBar
                        key={comparison.comparator}
                        comparison={comparison}
                      />
                    ))}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] leading-snug text-ink-muted">
            A positive difference means the baseline made more wrong threshold
            calls than the adaptive strategy did. Prevalence-proportional
            allocation is the strongest simple heuristic and the one a programme
            would most plausibly use, which is why it is tested alongside random.
          </p>
        </Panel>
      </Reveal>

      {/* Exploratory */}
      {crossover.length > 0 && (
        <Reveal>
          <Panel
            title="Budget changes which objective wins"
            subtitle="Exploratory — not pre-registered"
            className="panel-interactive mb-5"
            action={
              <span className="label rounded-sm border border-signal-low/45 px-1.5 py-px text-signal-low">
                exploratory
              </span>
            }
          >
            <div className="mb-3 rounded-sm border border-signal-low/30 bg-signal-low/5 px-3 py-2">
              <p className="text-[11px] leading-snug text-ink-dim">
                {data.exploratory_warning}
              </p>
            </div>
            <div className="space-y-2.5">
              {crossover.map((comparison) => {
                const decisionBetter = comparison.ci_lower > 0;
                const entropyBetter = comparison.ci_upper < 0;
                return (
                  <div
                    key={comparison.budget}
                    className="flex flex-wrap items-baseline justify-between gap-2 rounded-sm border border-hairline bg-panel-raised/30 px-3 py-2"
                  >
                    <span className="numeric text-[12px] text-ink">
                      {num(comparison.budget)} samples
                    </span>
                    <span className="numeric text-[11px] text-ink-muted">
                      {comparison.mean_difference >= 0 ? "+" : ""}
                      {comparison.mean_difference.toFixed(4)} [
                      {comparison.ci_lower.toFixed(4)},{" "}
                      {comparison.ci_upper.toFixed(4)}]
                    </span>
                    <span
                      className={`text-[11.5px] ${
                        decisionBetter || entropyBetter
                          ? "text-accent"
                          : "text-ink-muted"
                      }`}
                    >
                      {decisionBetter
                        ? "decision objective wins"
                        : entropyBetter
                          ? "information objective wins"
                          : "no clear difference"}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-[11.5px] leading-relaxed text-ink-dim">
              The crossover has a plain reading: the decision objective
              concentrates the budget on regions already close to resolvable,
              which pays when there is little to spend and saturates when there is
              more, because it keeps adding samples where the question is nearly
              settled instead of spreading to regions still wide open.
            </p>
          </Panel>
        </Reveal>
      )}

      {/* Budget grid */}
      <Reveal>
        <Panel
          title="Decision-error rate across the budget grid"
          subtitle="All strategies, all budgets, reported whatever the direction"
          className="panel-interactive mb-5"
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left">
              <thead>
                <tr className="border-b border-hairline">
                  <th className="label pb-2 font-normal">Strategy</th>
                  {budgets.map((budget) => (
                    <th key={budget} className="label pb-2 text-right font-normal">
                      {num(budget)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...new Set(summary.map((r) => r.strategy))]
                  .sort((a, b) => {
                    const av = summary.find(
                      (r) => r.strategy === a && r.budget === primaryBudget,
                    )!.decision_error_rate;
                    const bv = summary.find(
                      (r) => r.strategy === b && r.budget === primaryBudget,
                    )!.decision_error_rate;
                    return av - bv;
                  })
                  .map((strategy) => (
                    <tr key={strategy} className="border-b border-hairline/60">
                      <td className="py-2 pr-3 text-[12px] text-ink-dim">
                        {summary.find((r) => r.strategy === strategy)!.label}
                      </td>
                      {budgets.map((budget) => {
                        const row = summary.find(
                          (r) => r.strategy === strategy && r.budget === budget,
                        );
                        const columnBest = Math.min(
                          ...summary
                            .filter((r) => r.budget === budget)
                            .map((r) => r.decision_error_rate),
                        );
                        const isBest =
                          row &&
                          Math.abs(row.decision_error_rate - columnBest) < 1e-12;
                        return (
                          <td
                            key={budget}
                            className={`numeric py-2 text-right text-[12px] ${
                              isBest ? "text-accent" : "text-ink-dim"
                            }`}
                          >
                            {row?.decision_error_rate.toFixed(4) ?? "—"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </Reveal>

      {/* Universe and limitations */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_1fr]">
        <Reveal>
          <Panel
            title="What was tested"
            subtitle="The holdout universe"
            className="panel-interactive h-full"
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Fact label="Regions" value={num(universe.n_regions)} />
              <Fact label="Surveys" value={num(universe.n_surveys)} />
              <Fact label="Tests" value={num(universe.n_tests)} />
              <Fact label="Countries" value={num(universe.n_countries)} />
              <Fact
                label="Above 5% (full data)"
                value={`${universe.n_above_threshold} of ${universe.n_regions}`}
              />
              <Fact
                label="Resolved at 0.95"
                value={`${universe.n_resolved_at_95} of ${universe.n_regions}`}
              />
            </div>
            <p className="mt-3 border-t border-hairline pt-2.5 text-[11.5px] leading-relaxed text-ink-dim">
              Validation needs regions where data can be hidden and then revealed,
              so the universe is every admin-1 region with at least two usable
              pfhrp2 surveys. Revealed observations are drawn without replacement
              from those regions&apos; real held-out results — never simulated from
              the model the strategy optimises, which would have made the test
              self-fulfilling.
            </p>
          </Panel>
        </Reveal>

        <Reveal delay={60}>
          <Panel
            title="What this does not show"
            subtitle="Recorded with the results, not written afterwards"
            className="panel-interactive h-full"
          >
            <ul className="space-y-2.5">
              {(data.limitations ?? []).map((limitation) => (
                <li
                  key={limitation}
                  className="flex gap-1.5 text-[11.5px] leading-relaxed text-ink-dim"
                >
                  <span className="shrink-0 text-signal-low">·</span>
                  <span>{limitation}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </Reveal>
      </div>

      <footer className="mt-6 border-t border-hairline pt-4">
        <p className="text-[11px] leading-snug text-ink-muted">
          Generated {data.generated_at?.slice(0, 19).replace("T", " ")} UTC from
          commit <span className="numeric">{data.git_commit?.slice(0, 10)}</span>.
          Decision rule: {decision.rule}
        </p>
      </footer>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="label">{label}</span>
      <div className="numeric mt-0.5 text-[13px] text-ink">{value || "—"}</div>
    </div>
  );
}


/**
 * Fail soft: an unreachable API renders a visible "data unavailable" state
 * rather than a 500. On a free-tier deployment the backend spins down when
 * idle, so a cold visit must not show a server error page.
 */
export default async function EvidencePage() {
  try {
    return await EvidencePageContent();
  } catch (error) {
    return (
      <DataUnavailable
        page="The Evidence Center"
        detail={error instanceof Error ? error.message : String(error)}
      />
    );
  }
}
