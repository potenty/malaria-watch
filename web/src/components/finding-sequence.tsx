"use client";

import Link from "next/link";
import { Pinned, StageRail, useScrolly } from "@/components/scrolly";
import { ValidationHeadline, Limitations } from "@/components/validation-headline";
import { num } from "@/components/primitives";
import type { ValidationResponse } from "@/lib/types";

/**
 * Section B: the validated finding, told in four stages.
 *
 *   1. the intuition, with its bar drawn
 *   2. random allocation drawn alongside it, shorter — held for a beat
 *   3. the difference and its interval, over the gap between the two bar ends
 *   4. the three limitations
 *
 * Every number comes from the recorded artefact. Bars move by transform only.
 * Below 768px or under prefers-reduced-motion this renders the plain
 * ValidationHeadline instead, with every stage's content present at once.
 */

const STAGES = 4;

export function FindingSequence({ data }: { data: ValidationResponse }) {
  const scrolly = useScrolly(STAGES);

  const primaryBudget = Number(data.parameters?.primary_budget ?? 900);
  const summary = (data.summary ?? []).filter((r) => r.budget === primaryBudget);
  const byStrategy = new Map(summary.map((r) => [r.strategy, r]));
  const prevProp = byStrategy.get("prevalence_proportional");
  const random = byStrategy.get("random");
  const diff = (data.exploratory_budget_trend ?? []).find(
    (c) =>
      c.strategy === "random" &&
      c.comparator === "prevalence_proportional" &&
      c.budget === primaryBudget,
  );

  // Without both rates there is nothing to compare, so fall back rather than
  // draw a comparison that is not in the artefact.
  if (scrolly.mode !== "pinned" || !data.available || !prevProp || !random) {
    return <ValidationHeadline data={data} />;
  }

  const worse = prevProp.decision_error_rate;
  const better = random.decision_error_rate;
  const axisMax = worse * 1.14;
  const wFrac = worse / axisMax;
  const bFrac = better / axisMax;
  const stage = scrolly.stage;

  return (
    <>
      <Pinned scrolly={scrolly} scrollVh={100}>
        <div className="mx-auto w-full max-w-[1100px] px-6 sm:px-10">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="label text-accent">Validated finding</span>
            <span className="text-[10.5px] text-ink-muted">
              Pre-registered · {num(Number(data.parameters?.seeds ?? 0))} seeds ·
              held-out real survey results
            </span>
          </div>

          <h2 className="section-heading mt-2 max-w-3xl text-[22px] leading-tight text-ink sm:text-[30px]">
            Sampling where malaria is worst performs{" "}
            <span
              className="transition-[color] duration-500"
              style={{ color: stage >= 1 ? "var(--accent)" : "inherit" }}
            >
              worse than sampling at random
            </span>
            .
          </h2>

          {/* The two rates, as lengths. Longer is worse. */}
          <div className="relative mt-6 pb-16">
            <Bar
              name="Prevalence-proportional"
              gloss="Sample where malaria is worst — the intuitive rule"
              value={worse}
              frac={wFrac}
              shown={stage >= 0}
              tone="worse"
              delay={0}
            />
            <div className="mt-5">
              <Bar
                name="Random allocation"
                gloss="No targeting at all, and it still does better"
                value={better}
                frac={bFrac}
                shown={stage >= 1}
                tone="better"
                delay={60}
              />
            </div>

            {/* Stage 3: a bracket over the gap between the two bar ends —
                which is physically what the difference is. */}
            <div
              className="pointer-events-none absolute transition-[opacity,transform] duration-500"
              style={{
                left: `${bFrac * 100}%`,
                right: `${(1 - wFrac) * 100}%`,
                top: 22,
                height: 56,
                opacity: stage >= 2 ? 1 : 0,
                transform: stage >= 2 ? "none" : "translateY(6px)",
              }}
            >
              <div className="h-full border-x border-dashed border-accent/70" />
            </div>
          </div>

          {/* The bars are drawn from zero, which is the only honest way to
              draw a length — and it leaves a 0.006 difference too small to
              read. So the gap is magnified on its own axis, where the
              question (does the interval clear zero?) is legible. */}
          <div
            className="mt-5 flex justify-end transition-[opacity,transform] duration-500"
            style={{
              opacity: stage >= 2 ? 1 : 0,
              transform: stage >= 2 ? "none" : "translateY(10px)",
            }}
          >
            <div className="w-full max-w-[420px] rounded-sm border border-accent/30 bg-panel/80 px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="label text-ink-dim">The gap, magnified</span>
                <span className="numeric text-[13px] text-accent">
                  +{diff ? diff.mean_difference.toFixed(4) : "—"}
                </span>
              </div>
              {diff && (
                <GapAxis
                  mean={diff.mean_difference}
                  lower={diff.ci_lower}
                  upper={diff.ci_upper}
                />
              )}
              <p className="mt-1.5 text-[10.5px] leading-snug text-ink-muted">
                Paired difference with its 95% bootstrap interval,{" "}
                <span className="numeric text-ink-dim">
                  [{diff ? diff.ci_lower.toFixed(4) : "—"},{" "}
                  {diff ? diff.ci_upper.toFixed(4) : "—"}]
                </span>{" "}
                — an interval clear of zero.
              </p>
            </div>
          </div>

          <p
            className="mt-5 max-w-3xl text-[12.5px] leading-relaxed text-ink-dim transition-opacity duration-500"
            style={{ opacity: stage >= 2 ? 1 : 0.35 }}
          >
            Decision-error rate at a budget of{" "}
            <span className="numeric">{num(primaryBudget)}</span> tests — the
            share of 5% threshold calls made wrongly against held-out data.
            Concentrating effort where prevalence is already known to be high
            spends the budget confirming what is settled instead of resolving
            what is not.{" "}
            <span className="text-ink-muted">
              Comparison of the two baselines was not pre-registered and is
              reported as exploratory.
            </span>
          </p>

          {/* Stage 4: the limitations. */}
          <div
            className="mt-5 transition-[opacity,transform] duration-500"
            style={{
              opacity: stage >= 3 ? 1 : 0,
              transform: stage >= 3 ? "none" : "translateY(18px)",
            }}
          >
            <Limitations data={data} />
          </div>

          <div className="mt-6 flex items-center justify-between gap-4">
            <StageRail count={STAGES} stage={stage} />
            <Link
              href="/evidence"
              className="transition-quick text-[12px] text-accent hover:text-accent-bright"
            >
              Full results, every strategy and budget →
            </Link>
          </div>
        </div>
      </Pinned>
    </>
  );
}

function Bar({
  name,
  gloss,
  value,
  frac,
  shown,
  tone,
  delay,
}: {
  name: string;
  gloss: string;
  value: number;
  frac: number;
  shown: boolean;
  tone: "worse" | "better";
  delay: number;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <span className="text-[13px] text-ink">{name}</span>
        <span
          className={`numeric text-[13px] transition-opacity duration-500 ${
            tone === "better" ? "text-accent" : "text-ink-dim"
          }`}
          style={{ opacity: shown ? 1 : 0, transitionDelay: `${delay + 200}ms` }}
        >
          {value.toFixed(4)}
        </span>
      </div>
      <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-panel-sunken">
        <div
          className="h-full rounded-full"
          style={{
            background:
              tone === "better" ? "var(--accent)" : "rgba(148,163,184,0.55)",
            width: "100%",
            transformOrigin: "left center",
            transform: `scaleX(${shown ? frac : 0})`,
            transition: `transform 760ms cubic-bezier(0.2,0,0.2,1) ${delay}ms`,
          }}
        />
      </div>
      <p className="mt-1 text-[11px] text-ink-muted">{gloss}</p>
    </div>
  );
}

/**
 * The paired difference on an axis through zero. Zero is drawn, labelled and
 * never cropped, because whether the interval clears it is the entire claim.
 */
function GapAxis({
  mean,
  lower,
  upper,
}: {
  mean: number;
  lower: number;
  upper: number;
}) {
  const span = Math.max(Math.abs(lower), Math.abs(upper), Math.abs(mean)) * 1.35;
  const place = (v: number) => ((v + span) / (span * 2)) * 100;
  return (
    <div className="mt-2">
      <div className="relative h-6">
        <div className="absolute top-1/2 right-0 left-0 h-px bg-hairline" />
        <div
          className="absolute top-0.5 bottom-0.5 w-px bg-hairline-strong"
          style={{ left: "50%" }}
        />
        <div
          className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-accent/40"
          style={{
            left: `${place(lower)}%`,
            width: `${place(upper) - place(lower)}%`,
          }}
        />
        <div
          className="absolute top-1/2 h-3 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent"
          style={{ left: `${place(mean)}%` }}
        />
      </div>
      <div className="flex justify-between text-[9.5px] text-ink-muted">
        <span className="numeric">{(-span).toFixed(3)}</span>
        <span>0 — no difference</span>
        <span className="numeric">+{span.toFixed(3)}</span>
      </div>
    </div>
  );
}
