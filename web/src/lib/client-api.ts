"use client";

import type { Gene, MapLayerName, MapLayerResponse } from "./types";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export async function getLayer(
  layer: MapLayerName,
  gene: Gene = "pfhrp2",
): Promise<MapLayerResponse> {
  const res = await fetch(`${BASE}/api/map/layers/${layer}?gene=${gene}`);
  if (!res.ok) throw new Error(`Layer ${layer} failed: ${res.status}`);
  return res.json();
}

export async function getGaps(
  weights: Record<string, number>,
  gene: Gene = "pfhrp2",
): Promise<import("./types").GapsResponse> {
  const params = new URLSearchParams({ gene });
  for (const [key, value] of Object.entries(weights)) {
    params.set(key, String(value));
  }
  const res = await fetch(`${BASE}/api/gaps?${params}`);
  if (!res.ok) throw new Error(`Gaps failed: ${res.status}`);
  return res.json();
}
