"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getAllocation } from "@/lib/client-api";
import { KindTag, num, pct } from "@/components/primitives";
import type { AllocationResponse, GapType } from "@/lib/types";

/**
 * Section C: the product's core mechanic, in miniature.
 *
 * A budget and an objective go in; the allocation the platform would actually
 * recommend comes back from /api/sampling/allocate. Nothing is computed in the
 * browser — every figure here is the API's, and every figure is a model-based
 * expectation under stated assumptions, not a prediction of field outcomes.
 * That is why the whole panel wears a projection tag and the API's own caveats
 * are printed beneath it rather than summarised away.
 */

const OBJECTIVES = [
  {
    key: "entropy",
    label: "Learn the most",
    blurb:
      "Maximise expected information gain. Selected as the default by the pre-registered rule.",
    validated: true,
  },
  {
    key: "variance",
    label: "Tighten estimates",
    blurb: "Maximise expected narrowing of the credible interval.",
    validated: false,
  },
  {
    key: "decision",
    label: "Settle the decision",
    blurb:
      "Maximise expected regions moved to a confident call against the 5% threshold.",
    validated: false,
  },
] as const;

/* The field is grouped by gap type, so a run of lit dots says something real:
   which kind of blind spot the allocator is buying its way out of. */
const GAP_ORDER: { key: GapType; label: string }[] = [
  { key: "both_streams", label: "Both streams" },
  { key: "survey_only", label: "Surveyed, no genomics" },
  { key: "genomic_only", label: "Sequenced, never surveyed" },
  { key: "no_evidence", label: "Neither stream" },
];
const GAP_INDEX = Object.fromEntries(
  GAP_ORDER.map((g, i) => [g.key, i]),
) as Record<GapType, number>;

const BASELINES = ["random", "prevalence_proportional"] as const;

export interface BudgetLabRegion {
  region_id: string;
  gap_type: GapType;
}

export function BudgetLab({ regions }: { regions: BudgetLabRegion[] }) {
  const [budget, setBudget] = useState(900);
  const [objective, setObjective] = useState<string>("entropy");
  const [data, setData] = useState<AllocationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    // A stale response is discarded by id rather than aborted: the shared
    // client helper takes no signal, and dropping the result is enough.
    const id = requestId.current + 1;
    requestId.current = id;

    const timer = window.setTimeout(() => {
      setPending(true);
      getAllocation({ budget, objective })
        .then((result) => {
          if (requestId.current !== id) return;
          setData(result);
          setError(null);
          setPending(false);
        })
        .catch((err: unknown) => {
          if (requestId.current !== id) return;
          setError(err instanceof Error ? err.message : String(err));
          setPending(false);
        });
    }, 200);

    return () => window.clearTimeout(timer);
  }, [budget, objective]);

  // Stable grid order, so a dot keeps its place as the budget changes and the
  // eye can follow which regions enter and leave the allocation.
  const ordered = useMemo(
    () =>
      [...regions].sort((a, b) => {
        const g = GAP_INDEX[a.gap_type] - GAP_INDEX[b.gap_type];
        return g !== 0 ? g : a.region_id.localeCompare(b.region_id);
      }),
    [regions],
  );

  const allocated = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of data?.recommendations ?? []) {
      map.set(r.region_id, r.samples_allocated);
    }
    return map;
  }, [data]);

  const maxSamples = Math.max(1, ...allocated.values());
  const adaptive = data?.comparison.find((c) => c.strategy === "adaptive");
  const top = (data?.recommendations ?? []).slice(0, 8);

  return (
    <div className="panel px-4 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="label text-accent">Try it</span>
          <h3 className="section-heading mt-1 text-[17px] text-ink sm:text-[20px]">
            Allocate a budget and watch the plan change
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <KindTag kind="projection" />
          <span className="label text-signal-low">Hypothetical</span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {/* ----------------------------- controls ---------------------- */}
        <div>
          <label
            htmlFor="budget-lab-slider"
            className="flex flex-wrap items-baseline justify-between gap-x-3"
          >
            <span className="label">Budget</span>
            <span className="numeric text-[20px] text-ink">
              {num(budget)}{" "}
              <span className="text-[11px] text-ink-muted">tests</span>
            </span>
          </label>
          <input
            id="budget-lab-slider"
            type="range"
            min={300}
            max={3000}
            step={100}
            value={budget}
            onChange={(event) => setBudget(Number(event.target.value))}
            className="mw-slider mt-2 w-full"
            aria-describedby="budget-lab-readout"
          />
          <div className="numeric mt-1 flex justify-between text-[10px] text-ink-muted">
            <span>300</span>
            <span>3,000</span>
          </div>

          <div className="mt-5">
            <span className="label">Objective</span>
            <div className="mt-2 flex flex-col gap-1.5">
              {OBJECTIVES.map((item) => {
                const active = item.key === objective;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setObjective(item.key)}
                    aria-pressed={active}
                    className={`transition-quick rounded-sm border px-3 py-2 text-left ${
                      active
                        ? "border-accent/55 bg-accent/10"
                        : "border-hairline bg-panel-sunken hover:border-hairline-strong"
                    }`}
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[12.5px] font-medium ${active ? "text-accent" : "text-ink"}`}
                      >
                        {item.label}
                      </span>
                      {item.validated && (
                        <span className="label text-[9.5px] text-ink-muted">
                          validated default
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] leading-snug text-ink-muted">
                      {item.blurb}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10.5px] leading-snug text-ink-muted">
              The best allocation depends on what the programme is trying to
              achieve. The choice is yours to make, not ours to bury in a
              default.
            </p>
          </div>
        </div>

        {/* ------------------------------ field ------------------------ */}
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <span className="label">Where the samples go</span>
            <span className="text-[10.5px] text-ink-muted">
              {allocated.size > 0
                ? `${num(allocated.size)} of ${num(regions.length)} regions receive samples`
                : "—"}
            </span>
          </div>
          <div
            className="mt-2.5 grid gap-[3px]"
            style={{ gridTemplateColumns: "repeat(29, minmax(0, 1fr))" }}
            role="img"
            aria-label={
              allocated.size > 0
                ? `${allocated.size} of ${regions.length} admin-1 regions receive samples under a budget of ${budget} tests.`
                : "Allocation not loaded."
            }
          >
            {ordered.map((region) => {
              const samples = allocated.get(region.region_id) ?? 0;
              const share = samples > 0 ? samples / maxSamples : 0;
              return (
                <span
                  key={region.region_id}
                  aria-hidden
                  title={samples > 0 ? `${region.region_id}: ${samples}` : undefined}
                  className="aspect-square w-full rounded-full"
                  style={{
                    background:
                      samples > 0 ? "var(--accent)" : "var(--unresolved)",
                    boxShadow:
                      samples > 0
                        ? `0 0 ${3 + share * 5}px rgba(45,212,191,${0.35 + share * 0.45})`
                        : undefined,
                    transform: `scale(${samples > 0 ? 0.62 + share * 0.38 : 0.52})`,
                    transition:
                      "transform 260ms cubic-bezier(0.2,0,0.2,1), background-color 260ms linear, box-shadow 260ms linear",
                  }}
                />
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {GAP_ORDER.map((g) => {
              const inGroup = ordered.filter((r) => r.gap_type === g.key);
              const lit = inGroup.filter((r) =>
                allocated.has(r.region_id),
              ).length;
              return (
                <span
                  key={g.key}
                  className="flex items-baseline gap-1.5 text-[10.5px] text-ink-muted"
                >
                  <span className="text-ink-dim">{g.label}</span>
                  <span className="numeric text-ink">
                    {lit}/{inGroup.length}
                  </span>
                </span>
              );
            })}
          </div>
          <p className="mt-1.5 text-[10.5px] leading-snug text-ink-muted">
            One dot per admin-1 region, in gap-type order left to right, so a
            dot keeps its place as the budget moves and a run of lit dots shows
            which kind of blind spot the budget is buying into. The allocator
            assigns whole batches, so most regions that are chosen receive the
            same batch size; dot size follows the samples actually allocated.
          </p>

          {/* ---------------------------- readout ---------------------- */}
          <div
            id="budget-lab-readout"
            className="mt-4 border-t border-hairline pt-3"
          >
            {error ? (
              <p className="text-[12px] text-ink-dim">
                The allocator needs the API, which did not respond.{" "}
                <Link
                  href="/sampling"
                  className="transition-quick text-accent hover:text-accent-bright"
                >
                  Open the full page →
                </Link>
              </p>
            ) : (
              <div
                className="transition-opacity duration-200"
                style={{ opacity: pending && !data ? 0.4 : 1 }}
              >
                <span className="label">
                  Expected threshold-error after sampling
                </span>
                <div className="mt-2 flex flex-col gap-2">
                  <Outcome
                    name={`Adaptive · ${OBJECTIVES.find((o) => o.key === objective)?.label}`}
                    value={adaptive?.mean_misclassification_after}
                    resolved={adaptive?.expected_regions_resolved}
                    tone="accent"
                  />
                  {BASELINES.map((key) => {
                    const row = data?.comparison.find(
                      (c) => c.strategy === key,
                    );
                    return (
                      <Outcome
                        key={key}
                        name={row?.label ?? key}
                        value={row?.mean_misclassification_after}
                        resolved={row?.expected_regions_resolved}
                        tone="neutral"
                      />
                    );
                  })}
                </div>
                <p className="mt-2 text-[10.5px] leading-snug text-ink-muted">
                  Lower is better. These are the API&rsquo;s model-based
                  expectations for this budget under the assumptions below —
                  not the held-out validation result, and not a prediction of
                  what a field campaign would find.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* --------------------------- top regions ----------------------- */}
      {top.length > 0 && (
        <div className="mt-5 border-t border-hairline pt-3">
          <span className="label">
            First {top.length} regions in this allocation
          </span>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {top.map((rec) => (
              <Link
                key={rec.region_id}
                href={`/regions/${rec.region_id}`}
                className="transition-quick group flex items-baseline gap-2 rounded-sm border border-hairline bg-panel-sunken px-2.5 py-1.5 hover:border-accent/40"
              >
                <span className="text-[11.5px] text-ink">
                  {rec.admin1}
                  <span className="text-ink-muted"> · {rec.country}</span>
                </span>
                <span className="numeric text-[11.5px] text-accent">
                  {num(rec.samples_allocated)}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {data && (
        <details className="mt-4 border-t border-hairline pt-3">
          <summary className="label cursor-pointer text-ink-dim">
            Assumptions and caveats ({data.assumptions.length + data.caveats.length})
          </summary>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-[11px] leading-snug text-ink-muted">
            {[...data.assumptions, ...data.caveats].map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Outcome({
  name,
  value,
  resolved,
  tone,
}: {
  name: string;
  value: number | undefined;
  resolved: number | undefined;
  tone: "accent" | "neutral";
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <span
        className={`text-[11.5px] ${tone === "accent" ? "text-accent" : "text-ink-dim"}`}
      >
        {name}
      </span>
      <span className="numeric text-[11.5px] text-ink">
        {value === undefined ? "—" : pct(value, 2)}
        <span className="text-ink-muted">
          {" · "}
          {resolved === undefined ? "—" : resolved.toFixed(0)} regions resolved
        </span>
      </span>
    </div>
  );
}
