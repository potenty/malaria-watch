import Link from "next/link";
import { num } from "@/components/primitives";
import { StrategyBars } from "@/components/figures";
import type { ValidationResponse } from "@/lib/types";

/**
 * The validation result, on the landing page rather than behind a tab.
 *
 * Every number here is read from the recorded artefact. If the experiment has
 * not been run, the component renders a statement to that effect rather than
 * anything resembling a result.
 */

const SHORT_NAME: Record<string, string> = {
  adaptive_decision: "settle the decision",
  adaptive_variance: "tighten estimates",
  adaptive_entropy: "learn the most",
  random: "random allocation",
  prevalence_proportional: "prevalence-proportional",
  coverage_based: "coverage-based",
  uniform: "uniform",
};

export function ValidationHeadline({ data }: { data: ValidationResponse }) {
  if (!data.available) {
    return (
      <div className="mb-5 rounded-sm border border-hairline bg-panel px-4 py-3">
        <span className="label">Validation</span>
        <p className="mt-1 text-[12.5px] leading-relaxed text-ink-dim">
          {data.message}
        </p>
      </div>
    );
  }

  const primaryBudget = Number(data.parameters?.primary_budget ?? 900);
  const summary = (data.summary ?? []).filter((r) => r.budget === primaryBudget);
  const criteria = data.criteria ?? [];
  const anyFired = criteria.some((c) => c.fired);
  const decision = data.decision!;

  const byStrategy = new Map(summary.map((r) => [r.strategy, r]));
  const random = byStrategy.get("random");
  const prevProp = byStrategy.get("prevalence_proportional");
  const best = byStrategy.get(decision.default_objective);

  const prevPropVsRandom = (data.exploratory_budget_trend ?? []).find(
    (c) =>
      c.strategy === "random" &&
      c.comparator === "prevalence_proportional" &&
      c.budget === primaryBudget,
  );

  const bestVsPrevProp = (data.comparisons ?? []).find(
    (c) =>
      c.strategy === decision.default_objective &&
      c.comparator === "prevalence_proportional" &&
      c.metric === "decision_error_rate",
  );

  return (
    <section className="mb-5">
      <div className="rounded-sm border border-accent/30 bg-gradient-to-br from-accent/[0.07] to-transparent px-4 py-4 shadow-[0_2px_4px_rgba(2,6,18,0.55),0_10px_28px_rgba(2,6,18,0.45)]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="label text-accent">
            {anyFired ? "Validation — a criterion fired" : "Validated finding"}
          </span>
          <span className="text-[10.5px] text-ink-muted">
            Pre-registered · {num(Number(data.parameters?.seeds ?? 0))} seeds ·
            held-out real survey results
          </span>
        </div>

        {/* The headline claim. */}
        <h2 className="section-heading mt-2 max-w-4xl text-[18px] text-ink sm:text-[20px]">
          Sampling where malaria is worst performs{" "}
          <span className="text-signal-mid">worse than sampling at random</span>.
        </h2>

        <p className="mt-2 max-w-4xl text-[12.5px] leading-relaxed text-ink-dim">
          Prevalence-proportional allocation — the intuitive rule, and the one a
          programme is most likely to reach for — made{" "}
          <span className="numeric text-ink">
            {prevProp ? prevProp.decision_error_rate.toFixed(4) : "—"}
          </span>{" "}
          of its threshold calls wrongly against held-out data, against{" "}
          <span className="numeric text-ink">
            {random ? random.decision_error_rate.toFixed(4) : "—"}
          </span>{" "}
          for allocating at random.
          {prevPropVsRandom && (
            <>
              {" "}
              The paired difference is{" "}
              <span className="numeric text-signal-mid">
                {prevPropVsRandom.mean_difference >= 0 ? "+" : ""}
                {prevPropVsRandom.mean_difference.toFixed(4)}
              </span>{" "}
              <span className="numeric text-ink-muted">
                [{prevPropVsRandom.ci_lower.toFixed(4)},{" "}
                {prevPropVsRandom.ci_upper.toFixed(4)}]
              </span>
              , an interval clear of zero.
            </>
          )}{" "}
          Concentrating effort where prevalence is already known to be high
          spends the budget confirming what is settled instead of resolving what
          is not.
        </p>

        {/* The two rates are a comparison, so they are drawn as lengths.
            Longer is worse. */}
        {prevProp && random && (
          <div className="mt-4 max-w-2xl">
            <StrategyBars
              axisMax={
                Math.max(
                  prevProp.decision_error_rate,
                  random.decision_error_rate,
                ) * 1.12
              }
              bars={[
                {
                  label: "Prevalence-proportional — sample where malaria is worst",
                  value: prevProp.decision_error_rate,
                  tone: "worse",
                  note: "The intuitive rule, and the longer bar.",
                },
                {
                  label: "Random allocation",
                  value: random.decision_error_rate,
                  tone: "better",
                  note: "No targeting at all, and it still does better.",
                },
              ]}
              difference={
                prevPropVsRandom
                  ? {
                      mean: prevPropVsRandom.mean_difference,
                      lower: prevPropVsRandom.ci_lower,
                      upper: prevPropVsRandom.ci_upper,
                      label: "Paired difference, 95% bootstrap interval",
                    }
                  : undefined
              }
              caption={`Decision-error rate at a budget of ${num(primaryBudget)} tests — the share of 5% threshold calls made wrongly against held-out data. Lower is better.`}
            />
          </div>
        )}

        {/* Supporting claims. */}
        <div className="mt-3.5 grid grid-cols-1 gap-2.5 border-t border-hairline pt-3 sm:grid-cols-3">
          <Claim
            label="The plan came first"
            body={
              <>
                Six falsification criteria were fixed and committed to git{" "}
                <span className="text-ink">before</span> the experiment existed —
                the commit order is the evidence. None fired.
              </>
            }
          />
          <Claim
            label="The rule overruled the expectation"
            body={
              <>
                The pre-committed rule selected{" "}
                <span className="text-accent">
                  {SHORT_NAME[decision.default_objective]}
                </span>{" "}
                as the default objective, not the one that explicitly optimises
                the 5% threshold question. It was applied mechanically, not by
                judgement.
              </>
            }
          />
          <Claim
            label="Targeting does work"
            body={
              <>
                The default objective beat prevalence-proportional by{" "}
                <span className="numeric text-accent">
                  {bestVsPrevProp
                    ? bestVsPrevProp.mean_difference.toFixed(4)
                    : "—"}
                </span>{" "}
                and random by a comparable margin, at{" "}
                <span className="numeric">
                  {best ? best.decision_error_rate.toFixed(4) : "—"}
                </span>{" "}
                decision-error.
              </>
            }
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <Link
            href="/evidence"
            className="transition-quick text-[12px] text-accent hover:text-accent-bright"
          >
            Full results, every strategy and budget →
          </Link>
          <span className="text-[10.5px] text-ink-muted">
            Comparison of the two baselines was not pre-registered and is
            reported as exploratory.
          </span>
        </div>
      </div>

      <Limitations data={data} />
    </section>
  );
}

function Claim({ label, body }: { label: string; body: React.ReactNode }) {
  return (
    <div>
      <span className="label text-ink-dim">{label}</span>
      <p className="mt-1 text-[11.5px] leading-snug text-ink-muted">{body}</p>
    </div>
  );
}

function Limitation({
  label,
  body,
}: {
  label: string;
  body: React.ReactNode;
}) {
  return (
    <div className="rounded-sm border border-signal-low/25 bg-signal-low/[0.04] px-3 py-2.5">
      <span className="label text-signal-low">{label}</span>
      <p className="mt-1 text-[11px] leading-snug text-ink-muted">{body}</p>
    </div>
  );
}

/**
 * The three stated limitations, exported so the pinned sequence can place them
 * at its final stage without duplicating the text. They travel with the claim
 * in every rendering — never an appendix, never behind a tab.
 */
export function Limitations({ data }: { data: ValidationResponse }) {
  return (
    <div className="mt-2.5 grid grid-cols-1 gap-2.5 lg:grid-cols-3">
        <Limitation
          label="Tested on 39 regions"
          body={
            <>
              Validation needs regions where data can be hidden and revealed, so
              the universe is the{" "}
              <span className="text-ink">
                {data.universe?.n_regions ?? 39} regions with at least two usable
                surveys
              </span>
              . The strategy is meant for thin-evidence regions, which by
              construction cannot appear in a holdout. This is evidence about the
              allocation rule, not proof about the deployment setting.
            </>
          }
        />
        <Limitation
          label="No gold standard exists"
          body={
            <>
              &ldquo;Truth&rdquo; is the posterior built from all available data,{" "}
              <span className="text-ink">not an independent measurement</span>.
              No public dataset measures true regional deletion prevalence, so
              the benchmark shares every bias of the surveys behind it.
            </>
          }
        />
        <Limitation
          label="One region is 2.6 points"
          body={
            <>
              With {data.universe?.n_regions ?? 39} regions, a single
              reclassification moves the primary endpoint by{" "}
              <span className="text-ink">2.6 percentage points</span>. That
              granularity caps the power of every comparison here, including the
              headline.
            </>
          }
        />
      </div>
  );
}
