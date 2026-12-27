"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { KindTag, Panel, pct } from "@/components/primitives";
import { HoverEvidence, StreamOverlap } from "@/components/visuals";
import { RegionMap } from "@/components/map";
import { getGaps, getLayer } from "@/lib/client-api";
import type {
  EvidenceDetail,
  GapsResponse,
  GapRegion,
  MapLayerResponse,
} from "@/lib/types";

/**
 * The dashboard's working surface: weights on the left, the consequence of
 * changing them visible immediately as rows reorder and the map repaints.
 *
 * Re-ranking is animated with FLIP so that cause and effect is legible — a row
 * that moves is the whole point of the control.
 */

const COMPONENT_ORDER = [
  "uncertainty",
  "signal",
  "evidence_deficit",
  "staleness",
  "neighbourhood",
  "callability_deficit",
  "burden",
];

/** Animate list reordering: record positions, then play the delta back. */
function useFlip(keys: string[]) {
  const container = useRef<HTMLDivElement>(null);
  const positions = useRef<Map<string, number>>(new Map());

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const nodes = root.querySelectorAll<HTMLElement>("[data-flip-key]");
    const next = new Map<string, number>();

    nodes.forEach((node) => {
      const key = node.dataset.flipKey!;
      const top = node.offsetTop;
      next.set(key, top);
      const previous = positions.current.get(key);
      if (previous === undefined || previous === top) return;

      const delta = previous - top;
      node.animate(
        [
          { transform: `translateY(${delta}px)` },
          { transform: "translateY(0)" },
        ],
        {
          duration: 320,
          easing: "cubic-bezier(0.22, 0.61, 0.36, 1)",
        },
      );
    });

    positions.current = next;
  }, [keys]);

  return container;
}

function WeightSlider({
  label,
  value,
  available,
  onChange,
  description,
}: {
  label: string;
  value: number;
  available: boolean;
  onChange: (value: number) => void;
  description: string;
}) {
  return (
    <div className={available ? "" : "opacity-55"}>
      <div className="flex items-baseline justify-between gap-2">
        <label
          className="text-[11.5px] text-ink-dim"
          title={description}
          htmlFor={`weight-${label}`}
        >
          {label}
          {!available && (
            <span className="ml-1 text-[10px] text-ink-muted">(no data)</span>
          )}
        </label>
        <span className="numeric text-[11px] text-accent">
          {value.toFixed(2)}
        </span>
      </div>
      <input
        id={`weight-${label}`}
        type="range"
        min={0}
        max={0.6}
        step={0.05}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mw-slider mt-1 w-full"
        style={{ ["--fill" as string]: `${(value / 0.6) * 100}%` }}
        aria-label={`${label} weight`}
      />
    </div>
  );
}

function RankRow({
  region,
  maxScore,
  movement,
}: {
  region: GapRegion;
  maxScore: number;
  movement: number;
}) {
  const moved = movement;
  const signal = region.components.find((c) => c.key === "signal");
  const uncertainty = region.components.find((c) => c.key === "uncertainty");

  return (
    <div
      data-flip-key={region.region_id}
      className="transition-quick group rounded-sm border border-hairline bg-panel-raised/30 px-2.5 py-2 hover:border-accent/35"
    >
      <div className="flex items-baseline gap-2">
        <span className="numeric w-6 shrink-0 text-[11px] text-ink-muted">
          {region.rank}
        </span>
        <Link
          href={`/regions/${region.region_id}`}
          className="transition-quick min-w-0 flex-1 truncate text-[12px] text-ink hover:text-accent"
        >
          {region.admin1}
          <span className="ml-1.5 text-[10.5px] text-ink-muted">
            {region.country}
          </span>
        </Link>
        {moved !== 0 && (
          <span
            className={`numeric shrink-0 text-[10px] ${
              moved > 0 ? "text-accent" : "text-signal-mid"
            }`}
            title={`Moved ${Math.abs(moved)} place${Math.abs(moved) === 1 ? "" : "s"} ${moved > 0 ? "up" : "down"}`}
          >
            {moved > 0 ? "▲" : "▼"}
            {Math.abs(moved)}
          </span>
        )}
        <span className="numeric w-11 shrink-0 text-right text-[11.5px] text-accent">
          {region.priority_score.toFixed(3)}
        </span>
      </div>

      {/* Score bar, segmented by component contribution. */}
      <div className="mt-1.5 ml-8 flex h-[5px] gap-[2px] overflow-hidden rounded-[2px]">
        {region.components
          .filter((c) => c.available && (c.contribution ?? 0) > 0)
          .map((component) => (
            <div
              key={component.key}
              className="transition-quick h-full"
              style={{
                width: `${((component.contribution ?? 0) / maxScore) * 100}%`,
                backgroundColor: COMPONENT_COLOURS[component.key] ?? "#475569",
              }}
              title={`${component.label}: ${(component.contribution ?? 0).toFixed(3)} of ${region.priority_score.toFixed(3)}`}
            />
          ))}
      </div>

      <div className="mt-1 ml-8 flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="text-[10px] text-ink-muted">
          {region.gap_type_label}
        </span>
        {signal?.basis && (
          <span className="numeric text-[10px] text-ink-muted">
            {signal.basis}
          </span>
        )}
        {uncertainty?.value != null && (
          <span className="numeric text-[10px] text-ink-muted">
            CrI width {pct(uncertainty.value)}
          </span>
        )}
      </div>
    </div>
  );
}

const COMPONENT_COLOURS: Record<string, string> = {
  uncertainty: "#22d3ee",
  signal: "#f59e0b",
  evidence_deficit: "#2dd4bf",
  staleness: "#8b5cf6",
  neighbourhood: "#0891b2",
  callability_deficit: "#64748b",
  burden: "#f97316",
};

export function IntelligenceConsole({
  initialGaps,
  initialLayer,
  geometry,
}: {
  initialGaps: GapsResponse;
  initialLayer: MapLayerResponse;
  geometry: GeoJSON.FeatureCollection;
}) {
  const [weights, setWeights] = useState<Record<string, number>>(
    initialGaps.weights,
  );
  const [gaps, setGaps] = useState<GapsResponse>(initialGaps);
  const [layer, setLayer] = useState<MapLayerResponse>(initialLayer);
  const [layerName, setLayerName] = useState("gap_type");
  const [hover, setHover] = useState<EvidenceDetail | null>(null);
  const [gapFilter, setGapFilter] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Rank movement is state, not a ref, because it is rendered. The ref holds
  // the previous ranks and is only ever written from an effect.
  const [movement, setMovement] = useState<Record<string, number>>({});
  const lastRanks = useRef<Map<string, number>>(new Map());

  const definitions = new Map(
    gaps.definitions.map((definition) => [definition.key, definition]),
  );

  // Re-score on weight change.
  useEffect(() => {
    const unchanged = Object.entries(weights).every(
      ([key, value]) => initialGaps.weights[key] === value,
    );
    if (unchanged) return;

    let cancelled = false;
    const handle = setTimeout(() => {
      setBusy(true);
      getGaps(weights, gaps.gene)
        .then((next) => {
          if (!cancelled) setGaps(next);
        })
        .finally(() => {
          if (!cancelled) setBusy(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weights]);

  // Swap map layer.
  useEffect(() => {
    if (layerName === initialLayer.layer) {
      queueMicrotask(() => setLayer(initialLayer));
      return;
    }
    let cancelled = false;
    getLayer(layerName as never, gaps.gene).then((next) => {
      if (!cancelled) setLayer(next);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerName]);

  const visible = gapFilter
    ? gaps.regions.filter((r) => r.gap_type === gapFilter)
    : gaps.regions;
  const shown = visible.slice(0, 25);
  const flipRef = useFlip(shown.map((r) => r.region_id));

  // After each re-score, work out how far each region moved, then remember the
  // new ranks for the next comparison.
  useEffect(() => {
    const next = new Map<string, number>();
    for (const region of gaps.regions) next.set(region.region_id, region.rank);

    const previous = lastRanks.current;
    if (previous.size > 0) {
      const delta: Record<string, number> = {};
      for (const [regionId, rank] of next) {
        const before = previous.get(regionId);
        if (before !== undefined && before !== rank) {
          delta[regionId] = before - rank;
        }
      }
      setMovement(delta);
    }
    lastRanks.current = next;
  }, [gaps]);

  const maxScore = Math.max(...gaps.regions.map((r) => r.priority_score), 0.001);
  const counts = Object.fromEntries(
    gaps.gap_types.map((entry) => [entry.gap_type, entry.count]),
  );

  const changed = !gaps.weights_are_default;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[300px_minmax(0,1fr)_320px]">
      {/* Controls */}
      <div className="space-y-4">
        <Panel
          title="Priority weighting"
          subtitle="Move a weight and the ranking re-sorts in place"
          action={
            changed ? (
              <button
                onClick={() => setWeights(initialGaps.weights)}
                className="transition-quick text-[11px] text-accent hover:text-accent-bright"
              >
                Reset
              </button>
            ) : (
              <span className="label text-ink-muted">default</span>
            )
          }
        >
          <div className="space-y-3">
            {COMPONENT_ORDER.map((key) => {
              const definition = definitions.get(key);
              if (!definition) return null;
              return (
                <WeightSlider
                  key={key}
                  label={definition.label}
                  value={weights[key] ?? 0}
                  available={definition.available}
                  description={definition.rationale}
                  onChange={(value) =>
                    setWeights({ ...weights, [key]: value })
                  }
                />
              );
            })}
          </div>
          <p className="mt-3 border-t border-hairline pt-2 text-[10.5px] leading-snug text-ink-muted">
            Weights are renormalised over the components that have data, so a
            component with no data cannot change any score. Burden defaults to 0
            and its rasters are not wired.
          </p>
        </Panel>

        <Panel
          title="Two surveillance streams"
          subtitle="Region counts, drawn to scale"
          action={<KindTag kind="observed" />}
        >
          <StreamOverlap
            surveyOnly={counts.survey_only ?? 0}
            genomicOnly={counts.genomic_only ?? 0}
            both={counts.both_streams ?? 0}
            neither={counts.no_evidence ?? 0}
            selected={gapFilter}
            onSelect={setGapFilter}
          />
          <p className="mt-2 text-[10.5px] leading-snug text-ink-muted">
            Both streams are reasonably broad and they barely overlap. Only{" "}
            <span className="numeric text-ink-dim">
              {counts.both_streams ?? 0}
            </span>{" "}
            regions carry prevalence and genomic evidence together, which is what
            makes most comparisons between the two impossible. Click a set to
            filter.
          </p>
        </Panel>
      </div>

      {/* Map */}
      <div className="space-y-4">
        <Panel
          title={layer.title}
          subtitle={layer.description}
          action={<KindTag kind={layer.kind} />}
        >
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {[
              ["gap_type", "Evidence streams"],
              ["priority", "Priority"],
              ["pfhrp2", "pfhrp2"],
              ["pfhrp3", "pfhrp3"],
              ["dual", "Dual"],
              ["uncertainty", "Uncertainty"],
              ["coverage", "Callability"],
              ["sample_density", "Sample density"],
            ].map(([id, label]) => (
              <button
                key={id}
                onClick={() => setLayerName(id)}
                aria-pressed={layerName === id}
                className={`transition-quick rounded-sm border px-2 py-0.5 text-[11px] ${
                  layerName === id
                    ? "border-accent/50 bg-accent/10 text-accent"
                    : "border-hairline text-ink-dim hover:border-hairline-strong hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <RegionMap
            geometry={geometry}
            layer={layer}
            onHover={setHover}
            height={430}
          />

          {layer.categorical ? (
            <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {layer.legend.map((entry) => (
                <button
                  key={entry.category}
                  onClick={() =>
                    setGapFilter(
                      gapFilter === entry.category ? null : entry.category,
                    )
                  }
                  aria-pressed={gapFilter === entry.category}
                  title={entry.reading}
                  className={`transition-quick rounded-sm border px-2 py-1.5 text-left ${
                    gapFilter === entry.category
                      ? "border-accent/50 bg-accent/10"
                      : "border-hairline hover:border-hairline-strong"
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className="relative inline-block h-3 w-3 shrink-0 rounded-[2px]"
                      style={{ backgroundColor: entry.colour }}
                    >
                      {entry.texture === "dots" && (
                        <span
                          className="absolute inset-0 rounded-[2px]"
                          style={{
                            backgroundImage:
                              "radial-gradient(circle, rgba(240,253,250,0.95) 0.9px, transparent 1px)",
                            backgroundSize: "4px 4px",
                          }}
                        />
                      )}
                    </span>
                    <span className="numeric text-[11.5px] text-ink">
                      {entry.count}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-[10px] leading-tight text-ink-muted">
                    {entry.label}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-[10.5px] leading-snug text-ink-muted">
              {layer.legend_note}
            </p>
          )}
        </Panel>
      </div>

      {/* Ranking */}
      <div className="space-y-4">
        <Panel
          title="Surveillance priority"
          subtitle={
            gapFilter
              ? `${visible.length} regions · filtered`
              : `${gaps.regions.length} regions ranked`
          }
          action={
            <div className="flex items-center gap-2">
              {gapFilter && (
                <button
                  onClick={() => setGapFilter(null)}
                  className="transition-quick text-[11px] text-accent"
                >
                  Clear
                </button>
              )}
              {busy && <span className="label text-ink-muted">scoring…</span>}
            </div>
          }
        >
          <div ref={flipRef} className="space-y-1.5">
            {shown.map((region) => (
              <RankRow
                key={region.region_id}
                region={region}
                maxScore={maxScore}
                movement={movement[region.region_id] ?? 0}
              />
            ))}
          </div>
          {visible.length > shown.length && (
            <Link
              href="/gaps"
              className="transition-quick mt-2.5 block text-[11px] text-accent hover:text-accent-bright"
            >
              See all {visible.length} with full derivations →
            </Link>
          )}
        </Panel>

        <Panel title="Evidence behind the colour">
          <HoverEvidence detail={hover} />
        </Panel>
      </div>
    </div>
  );
}
