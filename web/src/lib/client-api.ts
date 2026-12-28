"use client";

import { resolveBase } from "./api-base";
import type {
  Gene,
  MapLayerName,
  MapLayerResponse,
  RegionSummary,
} from "./types";

// Browser-side: only NEXT_PUBLIC_* is available, inlined at build time.
const BASE = resolveBase([
  { value: process.env.NEXT_PUBLIC_API_URL, source: "NEXT_PUBLIC_API_URL" },
]).url;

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

export async function getAllocation(params: {
  budget: number;
  gene?: Gene;
  strategy?: string;
  objective?: string;
  gap_type?: string;
  region_cap?: number;
}): Promise<import("./types").AllocationResponse> {
  const query = new URLSearchParams({
    budget: String(params.budget),
    gene: params.gene ?? "pfhrp2",
    strategy: params.strategy ?? "adaptive",
    objective: params.objective ?? "entropy",
  });
  if (params.gap_type) query.set("gap_type", params.gap_type);
  if (params.region_cap) query.set("region_cap", String(params.region_cap));
  const res = await fetch(`${BASE}/api/sampling/allocate?${query}`);
  if (!res.ok) throw new Error(`Allocation failed: ${res.status}`);
  return res.json();
}

export async function compareScenarios(
  configs: import("./types").ScenarioConfig[],
): Promise<import("./types").ScenarioComparison> {
  const res = await fetch(`${BASE}/api/scenarios/compare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(configs),
  });
  if (!res.ok) throw new Error(`Scenario comparison failed: ${res.status}`);
  return res.json();
}

/** Region list for the hero's typeahead, fetched after mount. */
export async function getRegionsClient(
  gene: Gene = "pfhrp2",
): Promise<RegionSummary[]> {
  const response = await fetch(`${BASE}/api/regions?gene=${gene}`);
  if (!response.ok) throw new Error(`API /api/regions failed: ${response.status}`);
  return response.json();
}
