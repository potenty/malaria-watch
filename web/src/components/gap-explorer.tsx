"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { EvidenceBadge, KindTag, Panel, num } from "@/components/primitives";
import { getGaps } from "@/lib/client-api";
import type { GapRegion, GapsResponse, GapType } from "@/lib/types";

const GAP_TYPE_STYLE: Record<GapType, string> = {
  genomic_only: "border-accent-bright/40 text-accent-bright",
  survey_only: "border-signal-low/40 text-signal-low",
  no_evidence: "border-hairline-strong text-ink-dim",
  both_streams: "border-accent/40 text-accent",
};

const GAP_TYPE_SHORT: Record<GapType, string> = {
  genomic_only: "Sequenced, never surveyed",
  survey_only: "Surveyed, no genomics",
  no_evidence: "No usable evidence",
  both_streams: "Both streams",
};

function ComponentBars({
  region,
  rationales,
}: {
  region: GapRegion;
  rationales: Map<string, string>;
}) {
  const shown = region.components.filter((c) => c.available || c.weight > 0);
  return (
    <div className="space-y-2">
      {shown.map((component) => {
        const share = component.normalised_contribution ?? 0;
        return (
          <div key={component.key}>
            <div className="flex items-baseline justify-between gap-3">
              <span
                className="text-[11.5px] text-ink-dim"
                title={rationales.get(component.key)}
              >
                {component.label}
                {!component.available && (
                  <span className="ml-1.5 text-[10px] text-ink-muted">
                    not available
                  </span>
                )}
              </span>
              <span className="numeric text-[11px] text-ink-muted">
                {component.value === null
                  ? "—"
                  : `${component.value.toFixed(2)} × ${component.weight.toFixed(2)}`}
                {component.contribution !== null && (
                  <span className="ml-1.5 text-ink-dim">
                    = {component.contribution.toFixed(3)}
                  </span>
                )}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-panel-raised">
              <div
                className="h-full rounded-full bg-accent/70"
                style={{ width: `${Math.min(100, share * 100)}%` }}
              />
            </div>
            {component.basis && (
              <p className="mt-1 text-[10.5px] leading-snug text-ink-muted">
                {component.basis}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function GapExplorer({ initial }: { initial: GapsResponse }) {
  const [weights, setWeights] = useState<Record<string, number>>(initial.weights);
  const [data, setData] = useState<GapsResponse>(initial);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<GapType | "all">("all");
  const [expanded, setExpanded] = useState<string | null>(
    initial.regions[0]?.region_id ?? null,
  );

  const isDefault = useMemo(
    () =>
      initial.definitions.every(
        (d) => (weights[d.key] ?? d.default_weight) === d.default_weight,
      ),
    [weights, initial.definitions],
  );

  useEffect(() => {
    if (isDefault) {
      queueMicrotask(() => setData(initial));
      return;
    }
    let cancelled = false;
    const handle = setTimeout(() => {
      setLoading(true);
      getGaps(weights)
        .then((next) => {
          if (!cancelled) setData(next);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [weights, isDefault, initial]);

  const rows = data.regions.filter(
    (r) => filter === "all" || r.gap_type === filter,
  );

  // Formula and rationale are served once per component in `definitions`,
  // not repeated on every region's contribution.
  const rationales = new Map(
    data.definitions.map((definition) => [definition.key, definition.rationale]),
  );

  return (
    <>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {data.gap_types.map((type) => (
          <button
            key={type.gap_type}
            onClick={() =>
              setFilter(filter === type.gap_type ? "all" : type.gap_type)
            }
            title={type.explanation}
            className={`transition-quick panel px-5 py-4 text-left ${
              filter === type.gap_type ? "border-accent/50" : ""
            }`}
          >
            <span className="label">{GAP_TYPE_SHORT[type.gap_type]}</span>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="numeric text-[28px] leading-none text-ink">
                {type.count}
              </span>
              <span className="text-[11px] text-ink-muted">regions</span>
            </div>
            <p className="mt-2 line-clamp-3 text-[11px] leading-snug text-ink-muted">
              {type.explanation}
            </p>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[300px_1fr]">
        <div className="space-y-5">
          <Panel
            title="Component weights"
            subtitle="Re-rank by what matters to your programme. Defaults are a starting framework, not a verdict."
            action={
              !isDefault ? (
                <button
                  onClick={() => setWeights(initial.weights)}
                  className="transition-quick text-[11px] text-accent hover:text-accent-bright"
                >
                  Reset
                </button>
              ) : (
                <span className="label">default</span>
              )
            }
          >
            <div className="space-y-4">
              {data.definitions.map((definition) => {
                const value = weights[definition.key] ?? definition.default_weight;
                return (
                  <div key={definition.key}>
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        htmlFor={`w-${definition.key}`}
                        className="text-[11.5px] text-ink-dim"
                      >
                        {definition.label}
                      </label>
                      <span className="numeric text-[11px] text-ink-muted">
                        {value.toFixed(2)}
                      </span>
                    </div>
                    <input
                      id={`w-${definition.key}`}
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={value}
                      disabled={!definition.available}
                      onChange={(event) =>
                        setWeights({
                          ...weights,
                          [definition.key]: Number(event.target.value),
                        })
                      }
                      className="mt-1.5 w-full accent-[var(--accent)] disabled:opacity-40"
                    />
                    <p className="mt-1 text-[10.5px] leading-snug text-ink-muted">
                      {definition.formula}
                    </p>
                    {!definition.available && definition.unavailable_reason && (
                      <p className="mt-1 rounded-sm border border-hairline bg-panel-raised/50 px-2 py-1.5 text-[10.5px] leading-snug text-ink-muted">
                        {definition.unavailable_reason}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            {loading && (
              <p className="label mt-3">re-ranking…</p>
            )}
          </Panel>

          <Panel title="How to read this">
            <ul className="space-y-2">
              {data.notes.map((note) => (
                <li
                  key={note}
                  className="flex gap-1.5 text-[11px] leading-snug text-ink-muted"
                >
                  <span>·</span>
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>

        <Panel
          title={`Prioritised regions${filter === "all" ? "" : ` — ${GAP_TYPE_SHORT[filter]}`}`}
          subtitle="Select a region to see the full derivation of its score"
          action={
            <div className="flex items-center gap-2">
              <KindTag kind="estimate" />
              {filter !== "all" && (
                <button
                  onClick={() => setFilter("all")}
                  className="transition-quick text-[11px] text-accent hover:text-accent-bright"
                >
                  Clear filter
                </button>
              )}
            </div>
          }
        >
          {/* Stated wherever the priority list appears: the demotion of
              well-measured hotspots is the intended behaviour, not a fault. */}
          <div className="mb-3 rounded-sm border border-hairline bg-panel-raised/40 px-3 py-2.5">
            <span className="label">Why the known hotspots are not at the top</span>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-dim">
              <span className="text-ink">
                Already-resolved regions rank low: the decision there is made.
              </span>{" "}
              Loreto, Djibouti and Oromiya carry firm, high deletion estimates, so
              further surveillance would not change what is known or what should be
              done. This list ranks where the evidence is{" "}
              <span className="text-ink">missing or undecided</span>, not where
              deletions are most prevalent. The decision-uncertainty component is
              what demotes them, and its contribution is shown in every
              derivation below. For prevalence ranking instead, see the{" "}
              <Link
                href="/regions"
                className="text-accent underline underline-offset-2"
              >
                region explorer
              </Link>{" "}
              or the dashboard&apos;s deletion-signal view.
            </p>
          </div>

          <div className="max-h-[1100px] space-y-1.5 overflow-y-auto pr-1">
            {rows.slice(0, 60).map((region) => {
              const open = expanded === region.region_id;
              return (
                <div
                  key={region.region_id}
                  className="rounded-sm border border-hairline bg-panel-raised/30"
                >
                  <button
                    onClick={() => setExpanded(open ? null : region.region_id)}
                    aria-expanded={open}
                    className="transition-quick flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-panel-raised/60"
                  >
                    <span className="numeric w-7 shrink-0 text-[11px] text-ink-muted">
                      {region.rank}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="text-[12.5px] text-ink">
                        {region.admin1}
                      </span>
                      <span className="ml-1.5 text-[11px] text-ink-muted">
                        {region.country}
                      </span>
                    </span>
                    <span
                      className={`label hidden shrink-0 rounded-sm border px-1.5 py-px sm:inline-block ${GAP_TYPE_STYLE[region.gap_type]}`}
                      style={{ fontSize: 10 }}
                    >
                      {GAP_TYPE_SHORT[region.gap_type]}
                    </span>
                    <span className="w-24 shrink-0">
                      <span className="block h-1.5 w-full overflow-hidden rounded-full bg-panel">
                        <span
                          className="block h-full rounded-full bg-accent"
                          style={{ width: `${region.priority_score * 100}%` }}
                        />
                      </span>
                    </span>
                    <span className="numeric w-11 shrink-0 text-right text-[12px] text-accent">
                      {region.priority_score.toFixed(3)}
                    </span>
                  </button>

                  {open && (
                    <div className="border-t border-hairline px-3 py-3">
                      <p className="mb-3 text-[11.5px] leading-relaxed text-ink-dim">
                        {region.rationale}
                      </p>

                      <div className="mb-3 flex flex-wrap gap-2">
                        <EvidenceBadge evidenceClass={region.evidence_class} />
                        <span className="label rounded-sm border border-hairline px-1.5 py-px" style={{ fontSize: 10 }}>
                          survey {region.has_survey_evidence ? "yes" : "no"}
                        </span>
                        <span className="label rounded-sm border border-hairline px-1.5 py-px" style={{ fontSize: 10 }}>
                          genomic {region.has_genomic_samples ? "yes" : "no"}
                        </span>
                        {region.last_evidence_year && (
                          <span className="label rounded-sm border border-hairline px-1.5 py-px" style={{ fontSize: 10 }}>
                            last evidence {region.last_evidence_year}
                          </span>
                        )}
                        <span className="label rounded-sm border border-hairline px-1.5 py-px" style={{ fontSize: 10 }}>
                          {region.n_neighbours} bordering regions
                        </span>
                      </div>

                      <ComponentBars region={region} rationales={rationales} />

                      <div className="mt-3 flex items-center justify-between gap-3 border-t border-hairline pt-2.5">
                        <span className="text-[10.5px] text-ink-muted">
                          Weighted mean over {region.effective_weight_total.toFixed(2)}{" "}
                          of available weight ={" "}
                          <span className="numeric text-ink-dim">
                            {region.priority_score.toFixed(3)}
                          </span>
                        </span>
                        <Link
                          href={`/regions/${region.region_id}`}
                          className="transition-quick shrink-0 text-[11px] text-accent hover:text-accent-bright"
                        >
                          Region dossier →
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {rows.length > 60 && (
            <p className="mt-3 text-[11px] text-ink-muted">
              Showing the top 60 of {num(rows.length)} regions.
            </p>
          )}
          <p className="mt-3 border-t border-hairline pt-3 text-[11px] leading-snug text-ink-muted">
            Priority ranks regions against one another by how much additional
            surveillance could tell us. It is not an estimate of deletion
            prevalence — see each region&apos;s dossier for that, kept separate by
            gene.
          </p>
        </Panel>
      </div>
    </>
  );
}
