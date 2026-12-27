"use client";

import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import type { MapLayerResponse } from "@/lib/types";

/**
 * Admin-1 choropleth.
 *
 * The central rendering rule: a region whose `on_colour_ramp` is false is drawn
 * in the neutral unresolved fill with a hatch overlay, never on the signal
 * ramp. Insufficient evidence must not be able to look like low risk.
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

function rampFor(layer: MapLayerResponse): maplibregl.ExpressionSpecification {
  const values = layer.values
    .filter((v) => v.on_colour_ramp && v.value !== null)
    .map((v) => v.value as number);
  const max = values.length ? Math.max(...values) : 1;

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
      "var(--unresolved)",
    ] as unknown as maplibregl.ExpressionSpecification;
  }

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
  return interpolation as maplibregl.ExpressionSpecification;
}

export function RegionMap({
  geometry,
  layer,
  onSelect,
  height = 520,
}: {
  geometry: GeoJSON.FeatureCollection;
  layer: MapLayerResponse;
  onSelect?: (regionId: string) => void;
  height?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const selectRef = useRef(onSelect);

  // Keep the latest callback without re-creating the map.
  useEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);

  // Create the map once.
  useEffect(() => {
    if (!container.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: container.current,
      style: {
        version: 8,
        sources: {},
        layers: [
          {
            id: "background",
            type: "background",
            paint: { "background-color": "#070b14" },
          },
        ],
        glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
      },
      center: [20, 5],
      zoom: 1.6,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution:
          "Boundaries: Natural Earth · Data: WHO Malaria Threats Map, MalariaGEN Pf7",
      }),
      "bottom-right",
    );

    map.on("load", () => {
      map.addSource("regions", {
        type: "geojson",
        data: geometry,
        promoteId: "region_id",
      });

      map.addLayer({
        id: "regions-fill",
        type: "fill",
        source: "regions",
        paint: {
          "fill-color": "#1e293b",
          "fill-opacity": 0.85,
        },
      });

      // Hatch overlay for regions that are off the colour ramp.
      map.addLayer({
        id: "regions-unresolved",
        type: "fill",
        source: "regions",
        filter: ["!", ["coalesce", ["feature-state", "onRamp"], false]],
        paint: {
          "fill-color": "#334155",
          "fill-opacity": 0.92,
        },
      });

      map.addLayer({
        id: "regions-outline",
        type: "line",
        source: "regions",
        paint: {
          "line-color": "rgba(148,163,184,0.35)",
          "line-width": 0.5,
        },
      });

      map.addLayer({
        id: "regions-hover",
        type: "line",
        source: "regions",
        filter: ["==", ["id"], ""],
        paint: { "line-color": "#2dd4bf", "line-width": 1.6 },
      });

      mapRef.current = map;
    });

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 8,
    });

    map.on("mousemove", "regions-fill", (event: maplibregl.MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (!feature) return;
      map.getCanvas().style.cursor = "pointer";
      map.setFilter("regions-hover", ["==", ["id"], feature.id as string]);
      const state = map.getFeatureState({
        source: "regions",
        id: feature.id as string | number,
      }) as { label?: string };
      const props = feature.properties as { name?: string; admin?: string };
      popup
        .setLngLat(event.lngLat)
        .setHTML(
          `<div style="font-weight:600;margin-bottom:2px">${props.name ?? ""}</div>` +
            `<div style="color:#94a3b8;font-size:11px">${props.admin ?? ""}</div>` +
            `<div style="margin-top:6px">${state.label ?? "No data"}</div>`,
        )
        .addTo(map);
    });

    map.on("mouseleave", "regions-fill", () => {
      map.getCanvas().style.cursor = "";
      map.setFilter("regions-hover", ["==", ["id"], ""]);
      popup.remove();
    });

    map.on("click", "regions-fill", (event: maplibregl.MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (feature?.id) selectRef.current?.(String(feature.id));
    });

    return () => {
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
    // Geometry is static for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push layer values into feature state and repaint.
  useEffect(() => {
    const map = mapRef.current;
    const apply = () => {
      const current = mapRef.current;
      if (!current || !current.getSource("regions")) return;
      for (const value of layer.values) {
        current.setFeatureState(
          { source: "regions", id: value.region_id },
          {
            value: value.value,
            onRamp: value.on_colour_ramp,
            label: value.label,
          },
        );
      }
      current.setPaintProperty("regions-fill", "fill-color", rampFor(layer));
      current.setFilter("regions-unresolved", [
        "!",
        ["coalesce", ["feature-state", "onRamp"], false],
      ]);
    };

    if (map?.isStyleLoaded() && map.getSource("regions")) {
      apply();
    } else {
      const handle = setInterval(() => {
        if (mapRef.current?.getSource("regions")) {
          apply();
          clearInterval(handle);
        }
      }, 120);
      return () => clearInterval(handle);
    }
  }, [layer]);

  return (
    <div className="relative">
      <div
        ref={container}
        style={{ height }}
        className="w-full overflow-hidden rounded-sm"
      />
    </div>
  );
}
