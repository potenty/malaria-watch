/** Basemap options. Raster sources carry their provider's required attribution. */

export type BasemapId = "dark" | "satellite" | "terrain";

export interface Basemap {
  id: BasemapId;
  label: string;
  /** Null for the vector-free dark canvas, which needs no raster source. */
  tiles: string[] | null;
  attribution: string;
  /** Fill opacity for the choropleth over this basemap. */
  fillOpacity: number;
  outline: string;
}

export const BASEMAPS: Record<BasemapId, Basemap> = {
  dark: {
    id: "dark",
    label: "Dark",
    tiles: null,
    attribution: "Boundaries: Natural Earth",
    fillOpacity: 0.85,
    outline: "rgba(148,163,184,0.35)",
  },
  satellite: {
    id: "satellite",
    label: "Satellite",
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    ],
    attribution:
      "Imagery: Esri, Maxar, Earthstar Geographics · Boundaries: Natural Earth",
    // Lower opacity so terrain stays legible underneath the data layer.
    fillOpacity: 0.6,
    outline: "rgba(226,232,240,0.55)",
  },
  terrain: {
    id: "terrain",
    label: "Terrain",
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}",
    ],
    attribution: "Shaded relief: Esri · Boundaries: Natural Earth",
    fillOpacity: 0.68,
    outline: "rgba(15,23,42,0.5)",
  },
};

export const BASEMAP_ORDER: BasemapId[] = ["dark", "satellite", "terrain"];
