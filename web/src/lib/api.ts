import type {
  Alert,
  Gene,
  MapLayerName,
  MapLayerResponse,
  Meta,
  RegionDetail,
  RegionSummary,
} from "./types";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

async function get<T>(path: string, revalidate = 300): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { next: { revalidate } });
  if (!res.ok) {
    throw new Error(`API ${path} failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const getMeta = () => get<Meta>("/api/meta");

export const getRegions = (gene: Gene = "pfhrp2") =>
  get<RegionSummary[]>(`/api/regions?gene=${gene}`);

export const getRegion = (regionId: string) =>
  get<RegionDetail>(`/api/regions/${encodeURIComponent(regionId)}`);

export const getLayer = (layer: MapLayerName, gene: Gene = "pfhrp2") =>
  get<MapLayerResponse>(`/api/map/layers/${layer}?gene=${gene}`);

export const getGeometry = () =>
  get<GeoJSON.FeatureCollection>("/api/map/geometry", 3600);

export const getAlerts = (limit = 12) =>
  get<Alert[]>(`/api/alerts?limit=${limit}`);

export { BASE as API_BASE };

export const getGaps = (gene: Gene = "pfhrp2") =>
  get<import("./types").GapsResponse>(`/api/gaps?gene=${gene}`);

export const getAllocation = (budget = 900, gene: Gene = "pfhrp2") =>
  get<import("./types").AllocationResponse>(
    `/api/sampling/allocate?budget=${budget}&gene=${gene}`,
  );

export async function getDefaultScenarios() {
  const res = await fetch(`${BASE}/api/scenarios/compare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify([
      {
        name: "Adaptive, resolve threshold",
        budget: 1500,
        gene: "pfhrp2",
        strategy: "adaptive",
        objective: "entropy",
      },
      {
        name: "Random baseline",
        budget: 1500,
        gene: "pfhrp2",
        strategy: "random",
        objective: "entropy",
      },
    ]),
    next: { revalidate: 300 },
  });
  if (!res.ok) throw new Error(`Scenarios failed: ${res.status}`);
  return res.json() as Promise<import("./types").ScenarioComparison>;
}

export const getValidation = () =>
  get<import("./types").ValidationResponse>("/api/validation");
