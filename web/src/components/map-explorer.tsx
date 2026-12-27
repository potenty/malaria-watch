"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { RegionMap } from "@/components/map";
import { KindTag } from "@/components/primitives";
import { getLayer } from "@/lib/client-api";
import type { Gene, MapLayerName, MapLayerResponse } from "@/lib/types";

const LAYERS: { id: MapLayerName; label: string; geneScoped: boolean }[] = [
  { id: "pfhrp2", label: "pfhrp2 deletions", geneScoped: false },
  { id: "pfhrp3", label: "pfhrp3 deletions", geneScoped: false },
  { id: "dual", label: "Dual deletions", geneScoped: false },
  { id: "sample_density", label: "Sample density", geneScoped: true },
  { id: "coverage", label: "Surveillance coverage", geneScoped: true },
  { id: "uncertainty", label: "Uncertainty", geneScoped: true },
  { id: "coverage_mismatch", label: "Coverage mismatch", geneScoped: false },
];

const LEGENDS: Partial<Record<MapLayerName, { swatch: string; text: string }[]>> = {
  pfhrp2: [
    { swatch: "#0e7490", text: "Below 5%" },
    { swatch: "#f59e0b", text: "5%" },
    { swatch: "#f97316", text: "20%" },
    { swatch: "#dc2626", text: "50%+" },
  ],
  coverage_mismatch: [
    { swatch: "#2dd4bf", text: "Both streams" },
    { swatch: "#f59e0b", text: "Survey only" },
    { swatch: "#0891b2", text: "Genomic only" },
    { swatch: "#1e293b", text: "Neither" },
  ],
};

export function MapExplorer({
  geometry,
  initialLayer,
}: {
  geometry: GeoJSON.FeatureCollection;
  initialLayer: MapLayerResponse;
}) {
  const router = useRouter();
  const [layerId, setLayerId] = useState<MapLayerName>(initialLayer.layer);
  const [gene, setGene] = useState<Gene>("pfhrp2");
  const [layer, setLayer] = useState<MapLayerResponse>(initialLayer);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (layerId === initialLayer.layer && gene === "pfhrp2") {
      // The server already rendered this layer; no fetch needed.
      queueMicrotask(() => {
        if (!cancelled) setLayer(initialLayer);
      });
      return () => {
        cancelled = true;
      };
    }
    getLayer(layerId, gene)
      .then((next) => {
        if (!cancelled) setLayer(next);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    queueMicrotask(() => {
      if (!cancelled) setLoading(true);
    });
    return () => {
      cancelled = true;
    };
  }, [layerId, gene, initialLayer]);

  const geneScoped = LAYERS.find((l) => l.id === layerId)?.geneScoped ?? false;
  const offRamp = layer.values.filter((v) => !v.on_colour_ramp).length;
  const legend = LEGENDS[layerId as keyof typeof LEGENDS];

  return (
    <section className="panel">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline px-5 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[13px] font-semibold tracking-tight text-ink">
              {layer.title}
            </h2>
            <KindTag kind={layer.kind} />
            {loading && <span className="label">updating…</span>}
          </div>
          <p className="mt-0.5 max-w-2xl text-[11px] leading-snug text-ink-muted">
            {layer.description}
          </p>
        </div>
        {geneScoped && (
          <div className="flex items-center gap-1.5">
            <span className="label">Gene</span>
            <div className="flex overflow-hidden rounded-sm border border-hairline">
              {(["pfhrp2", "pfhrp3", "dual"] as Gene[]).map((g) => (
                <button
                  key={g}
                  onClick={() => setGene(g)}
                  className={`transition-quick px-2 py-1 text-[11px] ${
                    gene === g
                      ? "bg-panel-raised text-accent"
                      : "text-ink-dim hover:text-ink"
                  }`}
                >
                  {g === "dual" ? "dual" : g}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      <div className="flex flex-wrap gap-1 border-b border-hairline px-5 py-2.5">
        {LAYERS.map((l) => (
          <button
            key={l.id}
            onClick={() => setLayerId(l.id)}
            aria-pressed={layerId === l.id}
            className={`transition-quick rounded-sm border px-2 py-1 text-[11px] ${
              layerId === l.id
                ? "border-accent/40 bg-accent/10 text-accent"
                : "border-hairline text-ink-dim hover:border-hairline-strong hover:text-ink"
            }`}
          >
            {l.label}
          </button>
        ))}
      </div>

      <RegionMap
        geometry={geometry}
        layer={layer}
        onSelect={(regionId) => router.push(`/regions/${regionId}`)}
      />

      <footer className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-hairline px-5 py-3">
        {legend && (
          <div className="flex items-center gap-2.5">
            {legend.map((item) => (
              <span key={item.text} className="flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ background: item.swatch }}
                />
                <span className="text-[11px] text-ink-dim">{item.text}</span>
              </span>
            ))}
          </div>
        )}
        <span className="flex items-center gap-1.5">
          <span className="hatch h-2.5 w-2.5 rounded-sm bg-unresolved" />
          <span className="text-[11px] text-ink-dim">
            Insufficient evidence — not low risk ({offRamp} of {layer.values.length})
          </span>
        </span>
        <span className="text-[11px] text-ink-muted">{layer.legend_note}</span>
      </footer>
    </section>
  );
}
