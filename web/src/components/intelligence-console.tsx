"use client";

import Link from "next/link";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { KindTag, Panel, pct } from "@/components/primitives";
import { HoverEvidence, StreamOverlap } from "@/components/visuals";
import { RegionMap, type IsolateOverlay } from "@/components/map";
import {
  LinkedHoverProvider,
  Reveal,
  useLinkedHover,
} from "@/components/linked-hover";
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
 * Hover is linked in both directions. The map and the list share one focus, so
 * pointing at a region anywhere highlights it everywhere, dims the unrelated,
 * and draws its neighbours. Re-ranking is animated with FLIP so that cause and
 * effect is legible — a row that moves is the whole point of the control.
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

const COMPONENT_COLOURS: Record<string, string> = {
  uncertainty: "#22d3ee",
  signal: "#f59e0b",
  evidence_deficit: "#2dd4bf",
  staleness: "#8b5cf6",
  neighbourhood: "#0891b2",
  callability_deficit: "#64748b",
  burden: "#f97316",
};

/** Animate list reordering: record positions, then play the delta back. */
function useFlip(keys: string[]) {
  const container = useRef<HTMLDivElement>(null);
  const positions = useRef<Map<string, number>>(new Map());

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const nodes = root.querySelectorAll<HTMLElement>("[data-flip-key]");
    const next = new Map<string, number>();

    nodes.forEach((node) => {
      const key = node.dataset.flipKey!;
      const top = node.offsetTop;
      next.set(key, top);
      const previous = positions.current.get(key);
      if (previous === undefined || previous === top) return;

      node.animate(
        [
          { transform: `translateY(${previous - top}px)` },
          { transform: "translateY(0)" },
        ],
        { duration: 340, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)" },
      );
    });

    positions.current = next;
  }, [keys]);

  return container;
}

function WeightSlider({
  componentKey,
  label,
  value,
  available,
  onChange,
  description,
  formula,
  isolated,
  onIsolate,
}: {
  componentKey: string;
  label: string;
  value: number;
  available: boolean;
  onChange: (value: number) => void;
  description: string;
  formula: string;
  isolated: boolean;
  onIsolate: () => void;
}) {
  const { showTip } = useLinkedHover();

  return (
    <div className={available ? "" : "opacity-55"}>
      <div className="flex items-baseline justify-between gap-2">
        <button
          onClick={available ? onIsolate : undefined}
          disabled={!available}
          onMouseEnter={() =>
            showTip({
              title: label,
              subtitle: description,
              fields: [
                { label: "Formula", value: formula },
                { label: "Weight", value: value.toFixed(2) },
              ],
              caveat: available
                ? isolated
                  ? "Isolated — click again to restore the layer"
                  : "Click to isolate this component across the map"
                : "No data wired for this component; it cannot change any score",
            })
          }
          onMouseLeave={() => showTip(null)}
          className={`transition-quick flex items-center gap-1.5 text-left text-[11.5px] ${
            isolated ? "text-accent" : "text-ink-dim"
          } ${available ? "hover:text-ink" : "cursor-default"}`}
        >
          <span
            className="inline-block h-2 w-2 shrink-0 rounded-[1px]"
            style={{ backgroundColor: COMPONENT_COLOURS[componentKey] }}
          />
          {label}
          {!available && (
            <span className="text-[10px] text-ink-muted">(no data)</span>
          )}
        </button>
        <span className="numeric text-[11px] text-accent">{value.toFixed(2)}</span>
      </div>
      <input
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

const RankRow = memo(function RankRow({
  region,
  maxScore,
  movement,
  focus,
  dim,
  isolated,
  onFocus,
  onBlur,
  onIsolate,
  onTip,
  onTipOut,
}: {
  region: GapRegion;
  maxScore: number;
  movement: number;
  focus: "self" | "neighbour" | null;
  dim: boolean;
  isolated: string | null;
  onFocus: () => void;
  onBlur: () => void;
  onIsolate: (key: string) => void;
  onTip: (payload: {
    title: string;
    subtitle?: string;
    fields: { label: string; value: string }[];
    caveat?: string;
  }) => void;
  onTipOut: () => void;
}) {
  const signal = region.components.find((c) => c.key === "signal");
  const uncertainty = region.components.find((c) => c.key === "uncertainty");

  return (
    <div
      data-flip-key={region.region_id}
      data-focus={focus === "self" ? "true" : focus === "neighbour" ? "neighbour" : "false"}
      data-dim={dim ? "true" : "false"}
      onMouseEnter={onFocus}
      onMouseLeave={onBlur}
      className="transition-quick rounded-sm border border-hairline bg-panel-raised/30 px-2.5 py-2 hover:border-accent/35"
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
        {movement !== 0 && (
          <span
            className={`numeric shrink-0 text-[10px] ${
              movement > 0 ? "text-accent" : "text-signal-mid"
            }`}
            title={`Moved ${Math.abs(movement)} place${Math.abs(movement) === 1 ? "" : "s"} ${movement > 0 ? "up" : "down"} when the weighting changed`}
          >
            {movement > 0 ? "+" : "−"}
            {Math.abs(movement)}
          </span>
        )}
        <span className="numeric w-11 shrink-0 text-right text-[11.5px] text-accent">
          {region.priority_score.toFixed(3)}
        </span>
      </div>

      {/* Score bar, segmented by component contribution. Each segment is its
          own hover target, and clicking one isolates it across the map. */}
      <div className="mt-1.5 ml-8 flex h-[6px] gap-[2px] overflow-hidden rounded-[2px]">
        {region.components
          .filter((c) => c.available && (c.contribution ?? 0) > 0)
          .map((component) => {
            const share = (component.contribution ?? 0) / region.priority_score;
            return (
              <button
                key={component.key}
                onClick={(event) => {
                  event.stopPropagation();
                  onIsolate(component.key);
                }}
                onMouseEnter={() =>
                  onTip({
                    title: component.label,
                    subtitle: component.basis ?? undefined,
                    fields: [
                      { label: "Value", value: (component.value ?? 0).toFixed(3) },
                      { label: "Weight", value: component.weight.toFixed(2) },
                      {
                        label: "Contribution",
                        value: (component.contribution ?? 0).toFixed(3),
                      },
                      { label: "Share of score", value: pct(share) },
                    ],
                    caveat:
                      isolated === component.key
                        ? "Isolated — click again to restore the layer"
                        : "Click to isolate this component across the map",
                  })
                }
                onMouseLeave={onTipOut}
                aria-label={`${component.label}: value ${(component.value ?? 0).toFixed(3)} times weight ${component.weight.toFixed(2)}`}
                className="h-full cursor-pointer transition-[filter] duration-150 hover:brightness-150"
                style={{
                  width: `${((component.contribution ?? 0) / maxScore) * 100}%`,
                  backgroundColor: COMPONENT_COLOURS[component.key] ?? "#475569",
                  outline:
                    isolated === component.key
                      ? "1px solid rgba(240,253,250,0.9)"
                      : undefined,
                }}
              />
            );
          })}
      </div>

      <div className="mt-1 ml-8 flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="text-[10px] text-ink-muted">{region.gap_type_label}</span>
        {signal?.basis && (
          <span className="numeric text-[10px] text-ink-muted">{signal.basis}</span>
        )}
        {uncertainty?.value != null && (
          <span className="numeric text-[10px] text-ink-muted">
            CrI width {pct(uncertainty.value)}
          </span>
        )}
      </div>
    </div>
  );
});

function Console({
  initialGaps,
  initialLayer,
  geometry,
}: {
  initialGaps: GapsResponse;
  initialLayer: MapLayerResponse;
  geometry: GeoJSON.FeatureCollection;
}) {
  const { focused, neighbours, setFocus, isolated, setIsolated, showTip } =
    useLinkedHover();

  const [weights, setWeights] = useState<Record<string, number>>(
    initialGaps.weights,
  );
  const [gaps, setGaps] = useState<GapsResponse>(initialGaps);
  const [layer, setLayer] = useState<MapLayerResponse>(initialLayer);
  const [layerName, setLayerName] = useState("gap_type");
  const [detail, setDetail] = useState<EvidenceDetail | null>(null);
  const [gapFilter, setGapFilter] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [movement, setMovement] = useState<Record<string, number>>({});
  // "priority" ranks by surveillance need, which deliberately demotes regions
  // whose posterior already answers the question. "signal" ranks by the
  // deletion evidence itself, so the known hotspots stay findable.
  const [rankBy, setRankBy] = useState<"priority" | "signal">("priority");
  const lastRanks = useRef<Map<string, number>>(new Map());

  const byId = useMemo(
    () => new Map(gaps.regions.map((region) => [region.region_id, region])),
    [gaps],
  );

  const centroids = useMemo(() => {
    const out: Record<string, [number, number]> = {};
    for (const region of gaps.regions) {
      out[region.region_id] = [region.centroid_lon, region.centroid_lat];
    }
    return out;
  }, [gaps]);

  const definitions = useMemo(
    () => new Map(gaps.definitions.map((d) => [d.key, d])),
    [gaps],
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
    }, 160);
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

  // Rank movement, recomputed after each re-score.
  useEffect(() => {
    const next = new Map<string, number>();
    for (const region of gaps.regions) next.set(region.region_id, region.rank);

    const previous = lastRanks.current;
    if (previous.size > 0) {
      const delta: Record<string, number> = {};
      for (const [regionId, rank] of next) {
        const before = previous.get(regionId);
        if (before !== undefined && before !== rank) delta[regionId] = before - rank;
      }
      setMovement(delta);
    }
    lastRanks.current = next;
  }, [gaps]);

  const filtered = gapFilter
    ? gaps.regions.filter((r) => r.gap_type === gapFilter)
    : gaps.regions;
  const signalOf = (region: GapRegion) =>
    region.components.find((c) => c.key === "signal")?.value ?? -1;
  const visible =
    rankBy === "signal"
      ? [...filtered]
          .filter((region) => signalOf(region) >= 0)
          .sort(
            (a, b) =>
              signalOf(b) - signalOf(a) || b.priority_score - a.priority_score,
          )
      : filtered;
  const shown = visible.slice(0, 25);
  const flipRef = useFlip(shown.map((r) => r.region_id));

  const maxScore = Math.max(...gaps.regions.map((r) => r.priority_score), 0.001);
  const counts = Object.fromEntries(
    gaps.gap_types.map((entry) => [entry.gap_type, entry.count]),
  );
  const neighbourSet = useMemo(() => new Set(neighbours), [neighbours]);

  // A fixed 430px map leaves almost nothing on a phone; measure once and adapt.
  const [mapHeight, setMapHeight] = useState(430);
  useEffect(() => {
    const update = () =>
      setMapHeight(window.innerWidth < 640 ? 300 : window.innerWidth < 1280 ? 380 : 430);
    update();
    window.addEventListener("resize", update, { passive: true });
    return () => window.removeEventListener("resize", update);
  }, []);

  const isolateOverlay: IsolateOverlay | null = useMemo(() => {
    if (!isolated) return null;
    const definition = definitions.get(isolated);
    const values: Record<string, number | null> = {};
    for (const region of gaps.regions) {
      const component = region.components.find((c) => c.key === isolated);
      values[region.region_id] = component?.available
        ? (component.value ?? null)
        : null;
    }
    return {
      key: isolated,
      label: definition?.label ?? isolated,
      values,
    };
  }, [isolated, gaps, definitions]);

  // Focus a region from either side, carrying its neighbours with it.
  const focusRegion = (regionId: string | null) => {
    if (!regionId) {
      setFocus(null);
      return;
    }
    setFocus(regionId, byId.get(regionId)?.neighbours ?? []);
  };

  const tipForRegion = (regionId: string) => {
    const region = byId.get(regionId);
    if (!region) return;
    const signal = region.components.find((c) => c.key === "signal");
    const uncertainty = region.components.find((c) => c.key === "uncertainty");
    showTip({
      title: `${region.admin1}, ${region.country}`,
      subtitle: region.gap_type_label,
      fields: [
        {
          label: "P(>5%)",
          value: signal?.value != null ? signal.value.toFixed(3) : "not estimable",
        },
        {
          label: "CrI width",
          value: uncertainty?.value != null ? pct(uncertainty.value) : "no interval",
        },
        {
          label: "Effective N",
          value:
            region.n_effective != null ? region.n_effective.toFixed(0) : "0",
        },
        { label: "Priority", value: region.priority_score.toFixed(3) },
        { label: "Neighbours", value: String(region.n_neighbours) },
      ],
      caveat:
        region.evidence_class === "insufficient_evidence"
          ? "Insufficient evidence — not a finding of low risk"
          : undefined,
    });
  };

  const changed = !gaps.weights_are_default;
  const movedCount = Object.keys(movement).length;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-[300px_minmax(0,1fr)_320px]">
      {/* Controls */}
      <div className="space-y-4 lg:order-2 xl:order-none">
        <Reveal>
          <Panel
            title="Priority weighting"
            subtitle="Move a weight and the ranking re-sorts in place"
            className="panel-interactive"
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
                    componentKey={key}
                    label={definition.label}
                    value={weights[key] ?? 0}
                    available={definition.available}
                    description={definition.rationale}
                    formula={definition.formula}
                    isolated={isolated === key}
                    onIsolate={() => setIsolated(isolated === key ? null : key)}
                    onChange={(value) => setWeights({ ...weights, [key]: value })}
                  />
                );
              })}
            </div>
            <div className="mt-3 flex items-baseline justify-between border-t border-hairline pt-2">
              <span className="label">
                {busy ? "rescoring…" : movedCount > 0 ? "ranks moved" : "stable"}
              </span>
              {movedCount > 0 && (
                <span className="numeric text-[11px] text-accent">
                  {movedCount} of {gaps.regions.length}
                </span>
              )}
            </div>
            <p className="mt-2 text-[10.5px] leading-snug text-ink-muted">
              Weights are renormalised over the components that have data, so a
              component with no data cannot change any score. Burden defaults to 0
              and its rasters are not wired. Click a component name to isolate it
              on the map.
            </p>
          </Panel>
        </Reveal>

        <Reveal delay={60}>
          <Panel
            title="Two surveillance streams"
            subtitle="Region counts, drawn to scale"
            className="panel-interactive"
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
              regions carry prevalence and genomic evidence together, which is
              what makes most comparisons between the two impossible. Click a set
              to filter.
            </p>
          </Panel>
        </Reveal>
      </div>

      {/* Map */}
      <div className="space-y-4 lg:col-span-2 xl:col-span-1 xl:order-none">
        <Reveal delay={30}>
          <Panel
            title={isolateOverlay ? `Isolated: ${isolateOverlay.label}` : layer.title}
            subtitle={
              isolateOverlay
                ? definitions.get(isolateOverlay.key)?.rationale ?? layer.description
                : layer.description
            }
            className="panel-interactive"
            action={
              isolateOverlay ? (
                <button
                  onClick={() => setIsolated(null)}
                  className="transition-quick text-[11px] text-accent hover:text-accent-bright"
                >
                  Restore layer
                </button>
              ) : (
                <KindTag kind={layer.kind} />
              )
            }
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
                  onClick={() => {
                    setIsolated(null);
                    setLayerName(id);
                  }}
                  aria-pressed={layerName === id && !isolateOverlay}
                  className={`transition-quick rounded-sm border px-2 py-0.5 text-[11px] ${
                    layerName === id && !isolateOverlay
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
              isolate={isolateOverlay}
              focused={focused}
              neighbours={neighbours}
              centroids={centroids}
              onHover={(regionId, hovered) => {
                focusRegion(regionId);
                if (regionId) {
                  setDetail(hovered);
                  tipForRegion(regionId);
                } else {
                  showTip(null);
                }
              }}
              height={mapHeight}
            />

            {focused && neighbours.length > 0 && (
              <p className="mt-2 text-[10.5px] leading-snug text-accent-bright">
                {byId.get(focused)?.admin1} shares a border with{" "}
                {neighbours.length} region{neighbours.length === 1 ? "" : "s"},
                linked on the map. The neighbourhood component carries{" "}
                {pct(
                  (byId
                    .get(focused)
                    ?.components.find((c) => c.key === "neighbourhood")
                    ?.normalised_contribution ?? 0),
                )}{" "}
                of this region&apos;s score.
              </p>
            )}

            {layer.categorical && !isolateOverlay ? (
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
              !isolateOverlay && (
                <p className="mt-2 text-[10.5px] leading-snug text-ink-muted">
                  {layer.legend_note}
                </p>
              )
            )}
          </Panel>
        </Reveal>
      </div>

      {/* Ranking */}
      <div className="space-y-4 lg:order-3 xl:order-none">
        <Reveal delay={90}>
          <Panel
            title={
              rankBy === "priority" ? "Surveillance priority" : "Highest deletion signal"
            }
            subtitle={
              gapFilter
                ? `${visible.length} regions · filtered`
                : rankBy === "priority"
                  ? `${gaps.regions.length} regions by surveillance need`
                  : `${visible.length} regions by P(prevalence > 5%)`
            }
            className="panel-interactive"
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
            <div className="mb-2.5 flex rounded-sm border border-hairline p-0.5">
              {(
                [
                  ["priority", "Surveillance need"],
                  ["signal", "Deletion signal"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  onClick={() => setRankBy(mode)}
                  aria-pressed={rankBy === mode}
                  className={`transition-quick flex-1 rounded-[3px] px-2 py-1 text-[11px] ${
                    rankBy === mode
                      ? "bg-accent/15 text-accent"
                      : "text-ink-dim hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {rankBy === "priority" ? (
              <p className="mb-2.5 rounded-sm border border-hairline bg-panel-raised/40 px-2.5 py-2 text-[10.5px] leading-snug text-ink-muted">
                <span className="text-ink-dim">
                  Already-resolved regions rank low: the decision there is made.
                </span>{" "}
                A region with a firm high estimate — Loreto, Djibouti, Oromiya —
                needs no further surveillance to know it has a problem, so more
                sampling there buys little. This ranks where evidence is
                <span className="text-ink-dim"> missing</span>, not where
                deletions are worst. Switch to{" "}
                <button
                  onClick={() => setRankBy("signal")}
                  className="text-accent underline underline-offset-2"
                >
                  Deletion signal
                </button>{" "}
                for the hotspots.
              </p>
            ) : (
              <p className="mb-2.5 rounded-sm border border-signal-low/30 bg-signal-low/5 px-2.5 py-2 text-[10.5px] leading-snug text-ink-muted">
                <span className="text-signal-low">
                  Ranked by the deletion evidence itself, not by surveillance need.
                </span>{" "}
                These are the regions where pfhrp2 deletion is most firmly
                established. A high rank here is a reason to act on diagnostics,
                not a reason to sample more.
              </p>
            )}

            <div
              ref={flipRef}
              className="space-y-1.5"
              onMouseLeave={() => {
                focusRegion(null);
                showTip(null);
              }}
            >
              {shown.map((region) => (
                <RankRow
                  key={region.region_id}
                  region={region}
                  maxScore={maxScore}
                  movement={movement[region.region_id] ?? 0}
                  focus={
                    focused === region.region_id
                      ? "self"
                      : neighbourSet.has(region.region_id)
                        ? "neighbour"
                        : null
                  }
                  dim={
                    Boolean(focused) &&
                    focused !== region.region_id &&
                    !neighbourSet.has(region.region_id)
                  }
                  isolated={isolated}
                  onFocus={() => {
                    focusRegion(region.region_id);
                    setDetail(null);
                    tipForRegion(region.region_id);
                  }}
                  onBlur={() => showTip(null)}
                  onIsolate={(key) => setIsolated(isolated === key ? null : key)}
                  onTip={showTip}
                  onTipOut={() => showTip(null)}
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
        </Reveal>

        <Reveal delay={120}>
          <Panel
            title="Evidence behind the colour"
            className="panel-interactive"
            action={
              focused ? (
                <span className="label text-accent">
                  {byId.get(focused)?.admin1 ?? ""}
                </span>
              ) : undefined
            }
          >
            <HoverEvidence
              detail={detail}
              region={focused ? byId.get(focused) ?? null : null}
            />
          </Panel>
        </Reveal>
      </div>
    </div>
  );
}

export function IntelligenceConsole(props: {
  initialGaps: GapsResponse;
  initialLayer: MapLayerResponse;
  geometry: GeoJSON.FeatureCollection;
}) {
  return (
    <LinkedHoverProvider>
      <Console {...props} />
    </LinkedHoverProvider>
  );
}
