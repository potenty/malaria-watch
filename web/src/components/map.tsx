"use client";

import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { BASEMAPS, BASEMAP_ORDER, type BasemapId } from "@/lib/basemaps";
import type { EvidenceDetail, MapLayerResponse } from "@/lib/types";

/**
 * Admin-1 choropleth.
 *
 * The central rendering rule: a region whose `on_colour_ramp` is false is drawn
 * in the neutral unresolved fill, never on the signal ramp. Insufficient
 * evidence must not be able to look like low risk.
 *
 * The gap-type layer is encoded compositionally — fill for survey evidence,
 * a dot overlay for genomic sampling — because the typology is a 2x2 of two
 * independent streams, and because four colourblind-safe hues were not
 * available without borrowing the reserved signal ramp.
 *
 * All hover linking is done through MapLibre feature state, which repaints on
 * the GPU without touching React. Hovering 203 regions costs no re-renders.
 */

const SIGNAL_RAMP: [number, string][] = [
  [0, "#1e3a5f"],
  [0.01, "#0e7490"],
  [0.05, "#f59e0b"],
  [0.2, "#f97316"],
  [0.5, "#dc2626"],
];

const SEQUENTIAL_RAMP: [number, string][] = [
  [0, "#0f2744"],
  [0.25, "#155e75"],
  [0.5, "#0891b2"],
  [0.75, "#22d3ee"],
  [1, "#67e8f9"],
];

const MISMATCH_COLOURS: Record<number, string> = {
  0: "#1e293b",
  1: "#0891b2",
  2: "#f59e0b",
  3: "#2dd4bf",
};

const UNRESOLVED_FILL = "#334155";

export interface IsolateOverlay {
  key: string;
  label: string;
  /** Component value per region, already computed by the API. */
  values: Record<string, number | null>;
}

/** A small dot tile, used as the genomic-sampling texture channel. */
function dotPattern(size = 8): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "rgba(240,253,250,0.85)";
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 1.15, 0, Math.PI * 2);
  ctx.fill();
  return ctx.getImageData(0, 0, size, size);
}

function emptyPattern(): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 1, 1);
  return ctx.getImageData(0, 0, 1, 1);
}

function buildStyle(basemapId: BasemapId): maplibregl.StyleSpecification {
  const basemap = BASEMAPS[basemapId];
  const sources: Record<string, unknown> = {};
  const layers: unknown[] = [
    {
      id: "background",
      type: "background",
      paint: {
        "background-color": basemapId === "dark" ? "#070b14" : "#0b1220",
      },
    },
  ];

  if (basemap.tiles) {
    sources.basemap = {
      type: "raster",
      tiles: basemap.tiles,
      tileSize: 256,
      maxzoom: 16,
      attribution: basemap.attribution,
    };
    layers.push({ id: "basemap", type: "raster", source: "basemap" });
  }

  return {
    version: 8,
    sources,
    layers,
  } as unknown as maplibregl.StyleSpecification;
}

function fillColour(
  layer: MapLayerResponse,
  isolate: IsolateOverlay | null,
): maplibregl.ExpressionSpecification {
  // Isolating a component repaints the map by that component's value, so the
  // thing being weighted is the thing being shown.
  if (isolate) {
    return [
      "case",
      ["==", ["coalesce", ["feature-state", "isolate"], -1], -1],
      UNRESOLVED_FILL,
      [
        "interpolate",
        ["linear"],
        ["feature-state", "isolate"],
        ...SEQUENTIAL_RAMP.flatMap(([stop, colour]) => [stop, colour]),
      ],
    ] as unknown as maplibregl.ExpressionSpecification;
  }

  if (layer.categorical) {
    const match: unknown[] = [
      "match",
      ["coalesce", ["feature-state", "category"], "none"],
    ];
    for (const entry of layer.legend) {
      match.push(entry.category, entry.colour);
    }
    match.push(UNRESOLVED_FILL);
    return match as unknown as maplibregl.ExpressionSpecification;
  }

  if (layer.layer === "coverage_mismatch") {
    return [
      "match",
      ["coalesce", ["feature-state", "value"], -1],
      3,
      MISMATCH_COLOURS[3],
      2,
      MISMATCH_COLOURS[2],
      1,
      MISMATCH_COLOURS[1],
      0,
      MISMATCH_COLOURS[0],
      UNRESOLVED_FILL,
    ] as unknown as maplibregl.ExpressionSpecification;
  }

  const values = layer.values
    .filter((v) => v.on_colour_ramp && v.value !== null)
    .map((v) => v.value as number);
  const max = values.length ? Math.max(...values) : 1;

  const isPrevalence = ["pfhrp2", "pfhrp3", "dual"].includes(layer.layer);
  const stops = isPrevalence ? SIGNAL_RAMP : SEQUENTIAL_RAMP;
  const scale = isPrevalence ? 1 : max || 1;

  const interpolation: unknown[] = [
    "interpolate",
    ["linear"],
    ["coalesce", ["feature-state", "value"], 0],
  ];
  for (const [stop, colour] of stops) {
    interpolation.push(stop * scale, colour);
  }

  return [
    "case",
    ["!", ["coalesce", ["feature-state", "onRamp"], false]],
    UNRESOLVED_FILL,
    interpolation,
  ] as unknown as maplibregl.ExpressionSpecification;
}

/**
 * Opacity carries the focus link. A focused region and its neighbours stay at
 * full strength; everything else recedes to 0.3 — dimmed, never hidden, so a
 * hatched insufficient-evidence region is still identifiable while dimmed.
 */
function fillOpacity(
  base: number,
  hasFocus: boolean,
): maplibregl.ExpressionSpecification | number {
  if (!hasFocus) return base;
  return [
    "case",
    ["==", ["coalesce", ["feature-state", "focus"], "none"], "self"],
    Math.min(1, base + 0.15),
    ["==", ["coalesce", ["feature-state", "focus"], "none"], "neighbour"],
    base,
    base * 0.3,
  ] as unknown as maplibregl.ExpressionSpecification;
}

/** Dot texture only where the layer's own encoding asks for it. */
function patternExpression(
  layer: MapLayerResponse,
  isolate: IsolateOverlay | null,
): maplibregl.ExpressionSpecification | string {
  const dotted = layer.legend
    .filter((entry) => entry.texture === "dots")
    .map((entry) => entry.category);
  if (isolate || !layer.categorical || dotted.length === 0) return "mw-empty";

  const match: unknown[] = [
    "match",
    ["coalesce", ["feature-state", "category"], "none"],
  ];
  for (const category of dotted) {
    match.push(category, "mw-dots");
  }
  match.push("mw-empty");
  return match as unknown as maplibregl.ExpressionSpecification;
}

export function RegionMap({
  geometry,
  layer,
  isolate = null,
  focused = null,
  neighbours = [],
  centroids = {},
  onSelect,
  onHover,
  height = 560,
  showBasemapSwitch = true,
}: {
  geometry: GeoJSON.FeatureCollection;
  layer: MapLayerResponse;
  isolate?: IsolateOverlay | null;
  focused?: string | null;
  neighbours?: string[];
  centroids?: Record<string, [number, number]>;
  onSelect?: (regionId: string) => void;
  onHover?: (regionId: string | null, detail: EvidenceDetail | null) => void;
  height?: number;
  showBasemapSwitch?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const selectRef = useRef(onSelect);
  const hoverRef = useRef(onHover);
  const layerRef = useRef(layer);
  const isolateRef = useRef(isolate);
  const basemapRef = useRef<BasemapId>("dark");
  const focusStateRef = useRef<string[]>([]);
  const touchedRef = useRef<Set<string>>(new Set());
  // Set while the map itself is panning to a focus request, so the pan does
  // not read as a user gesture and bounce the focus back.
  const [basemap, setBasemap] = useState<BasemapId>("dark");

  useEffect(() => {
    selectRef.current = onSelect;
    hoverRef.current = onHover;
    layerRef.current = layer;
    isolateRef.current = isolate;
    basemapRef.current = basemap;
  }, [onSelect, onHover, layer, isolate, basemap]);

  // Create the map once. Data layers are (re)attached whenever a style loads,
  // since setStyle discards sources and layers.
  useEffect(() => {
    if (!container.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: container.current,
      style: buildStyle("dark"),
      center: [20, 5],
      zoom: 1.6,
      minZoom: 1,
      maxZoom: 9,
      attributionControl: false,
      dragRotate: false,
      // Smoother wheel zoom than the default, which steps too abruptly.
      scrollZoom: true,
    });
    map.scrollZoom.setWheelZoomRate(1 / 600);
    mapRef.current = map;

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution:
          "Data: WHO Malaria Threats Map, MalariaGEN Pf7 · Boundaries: Natural Earth",
      }),
      "bottom-right",
    );

    const attachData = () => {
      if (!map.getImage("mw-dots")) map.addImage("mw-dots", dotPattern());
      if (!map.getImage("mw-empty")) map.addImage("mw-empty", emptyPattern());
      if (map.getSource("regions")) return;

      const current = layerRef.current;
      const style = BASEMAPS[basemapRef.current];

      map.addSource("regions", {
        type: "geojson",
        data: geometry,
        promoteId: "region_id",
      });
      map.addSource("neighbour-links", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "regions-fill",
        type: "fill",
        source: "regions",
        paint: {
          "fill-color": fillColour(current, isolateRef.current),
          "fill-opacity": style.fillOpacity,
          "fill-opacity-transition": { duration: 160 },
        },
      });
      map.addLayer({
        id: "regions-texture",
        type: "fill",
        source: "regions",
        paint: {
          "fill-pattern": patternExpression(current, isolateRef.current),
          "fill-opacity": 0.9,
        },
      });
      map.addLayer({
        id: "regions-outline",
        type: "line",
        source: "regions",
        paint: { "line-color": style.outline, "line-width": 0.5 },
      });
      // Links from the focused region to each of its neighbours, so the
      // neighbourhood component is visible rather than merely described.
      map.addLayer({
        id: "neighbour-links",
        type: "line",
        source: "neighbour-links",
        paint: {
          "line-color": "#22d3ee",
          "line-width": 1,
          "line-opacity": 0.75,
          "line-dasharray": [2, 1.5],
        },
      });
      map.addLayer({
        id: "regions-neighbour",
        type: "line",
        source: "regions",
        filter: ["in", ["id"], ["literal", []]],
        paint: { "line-color": "#22d3ee", "line-width": 1.2 },
      });
      map.addLayer({
        id: "regions-hover",
        type: "line",
        source: "regions",
        filter: ["==", ["id"], ""],
        paint: { "line-color": "#f0fdfa", "line-width": 2 },
      });

      pushState(map, current, isolateRef.current);
      applyFocus(
        map,
        focusStateRef.current[0] ?? null,
        focusStateRef.current.slice(1),
        touchedRef.current,
      );
    };

    // attachData is idempotent, so both paths are safe. The immediate call
    // covers the case where the style resolved before the listener attached;
    // the event covers every later setStyle, which discards sources.
    map.on("style.load", attachData);
    if (map.isStyleLoaded()) attachData();

    map.on("mousemove", "regions-fill", (event: maplibregl.MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (!feature) return;
      map.getCanvas().style.cursor = "pointer";
      const regionId = String(feature.id);
      const match = layerRef.current.values.find((v) => v.region_id === regionId);
      hoverRef.current?.(regionId, match?.detail ?? null);
    });

    map.on("mouseleave", "regions-fill", () => {
      map.getCanvas().style.cursor = "";
      hoverRef.current?.(null, null);
    });

    map.on("click", "regions-fill", (event: maplibregl.MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (feature?.id) selectRef.current?.(String(feature.id));
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // Geometry is static for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap the basemap. Data layers are re-added by the style.load handler.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(buildStyle(basemap));
  }, [basemap]);

  // Repaint when the layer or the isolated component changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const current = mapRef.current;
      if (!current || !current.getLayer("regions-fill")) return false;
      current.setPaintProperty(
        "regions-fill",
        "fill-color",
        fillColour(layer, isolate),
      );
      current.setPaintProperty(
        "regions-texture",
        "fill-pattern",
        patternExpression(layer, isolate),
      );
      current.setPaintProperty(
        "regions-outline",
        "line-color",
        BASEMAPS[basemap].outline,
      );
      pushState(current, layer, isolate);
      applyFocus(current, focused, neighbours, touchedRef.current);
      return true;
    };

    if (apply()) return;
    const handle = setInterval(() => {
      if (apply()) clearInterval(handle);
    }, 120);
    return () => clearInterval(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer, basemap, isolate]);

  // Linked focus: highlight, dim the unrelated, draw neighbour links, and ease
  // to the region if it is outside the current view.
  useEffect(() => {
    focusStateRef.current = focused ? [focused, ...neighbours] : [];
    const map = mapRef.current;
    if (!map || !map.getLayer("regions-fill")) return;

    applyFocus(map, focused, neighbours, touchedRef.current);
    map.setPaintProperty(
      "regions-fill",
      "fill-opacity",
      fillOpacity(BASEMAPS[basemap].fillOpacity, Boolean(focused)),
    );

    // Neighbour links, drawn centroid to centroid.
    const source = map.getSource("neighbour-links") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (source) {
      const origin = focused ? centroids[focused] : undefined;
      const features =
        focused && origin
          ? neighbours
              .map((id) => centroids[id])
              .filter((point): point is [number, number] => Boolean(point))
              .map((point) => ({
                type: "Feature" as const,
                properties: {},
                geometry: {
                  type: "LineString" as const,
                  coordinates: [origin, point],
                },
              }))
          : [];
      source.setData({ type: "FeatureCollection", features });
    }

    // Pan only when the focused region is off screen, and only gently.
    if (focused) {
      const point = centroids[focused];
      if (point && !map.getBounds().contains(point)) {
        map.easeTo({
          center: point,
          duration: 520,
          easing: (t) => 1 - Math.pow(1 - t, 3),
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, neighbours, basemap]);

  return (
    <div className="relative">
      <div
        ref={container}
        style={{ height }}
        className="w-full overflow-hidden rounded-sm bg-canvas"
      />
      {showBasemapSwitch && (
        <div className="absolute top-3 left-3 flex overflow-hidden rounded-sm border border-hairline-strong bg-panel/90 elev-1 backdrop-blur">
          {BASEMAP_ORDER.map((id) => (
            <button
              key={id}
              onClick={() => setBasemap(id)}
              aria-pressed={basemap === id}
              className={`transition-quick px-2.5 py-1 text-[11px] ${
                basemap === id
                  ? "bg-accent/15 text-accent"
                  : "text-ink-dim hover:text-ink"
              }`}
            >
              {BASEMAPS[id].label}
            </button>
          ))}
        </div>
      )}
      {isolate && (
        <div className="absolute right-3 bottom-8 rounded-sm border border-accent/35 bg-panel/95 px-2.5 py-1.5 elev-2 backdrop-blur">
          <span className="label text-accent">isolated component</span>
          <div className="mt-0.5 text-[11.5px] text-ink">{isolate.label}</div>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="numeric text-[10px] text-ink-muted">0</span>
            <span
              className="h-1.5 w-20 rounded-full"
              style={{
                background: `linear-gradient(to right, ${SEQUENTIAL_RAMP.map(
                  ([stop, colour]) => `${colour} ${stop * 100}%`,
                ).join(", ")})`,
              }}
            />
            <span className="numeric text-[10px] text-ink-muted">1</span>
          </div>
        </div>
      )}
    </div>
  );
}

function pushState(
  map: maplibregl.Map,
  layer: MapLayerResponse,
  isolate: IsolateOverlay | null,
) {
  if (!map.getSource("regions")) return;
  for (const value of layer.values) {
    const isolated = isolate ? isolate.values[value.region_id] : undefined;
    map.setFeatureState(
      { source: "regions", id: value.region_id },
      {
        value: value.value,
        onRamp: value.on_colour_ramp,
        category: value.category,
        label: value.label,
        isolate: isolated == null ? -1 : isolated,
      },
    );
  }
}

function applyFocus(
  map: maplibregl.Map,
  focused: string | null,
  neighbours: string[],
  /** Regions currently carrying a non-default focus state, so they can be
      reset. Per map instance, not module-level: two maps must not clash. */
  touched: Set<string>,
) {
  if (!map.getSource("regions") || !map.getLayer("regions-hover")) return;

  map.setFilter("regions-hover", ["==", ["id"], focused ?? ""]);
  map.setFilter("regions-neighbour", [
    "in",
    ["id"],
    ["literal", focused ? neighbours : []],
  ]);

  // Feature state drives the dimming, so this is a GPU repaint rather than a
  // React render. Only the previous and current focus sets are touched.
  for (const regionId of touched) {
    map.setFeatureState({ source: "regions", id: regionId }, { focus: "none" });
  }
  touched.clear();

  if (focused) {
    map.setFeatureState({ source: "regions", id: focused }, { focus: "self" });
    touched.add(focused);
    for (const regionId of neighbours) {
      map.setFeatureState(
        { source: "regions", id: regionId },
        { focus: "neighbour" },
      );
      touched.add(regionId);
    }
  }
}
