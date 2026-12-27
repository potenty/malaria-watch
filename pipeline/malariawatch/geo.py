"""Admin-1 geometry: the canonical region universe and site resolution.

Two jobs:

1. Build the region table from Natural Earth admin-1 polygons.
2. Resolve WHO MTM survey coordinates, and Pf7 admin-1 names, onto those
   regions — recording a match confidence rather than silently dropping or
   silently guessing.
"""

from __future__ import annotations

import re
import unicodedata

import geopandas as gpd
import pandas as pd

from . import config
from .sources import COUNTRY_ALIASES

_WEB_MERCATOR = 3857


def slugify(value: str) -> str:
    """ASCII slug used in ``region_id``."""
    norm = unicodedata.normalize("NFKD", str(value))
    ascii_only = norm.encode("ascii", "ignore").decode("ascii")
    ascii_only = re.sub(r"[^A-Za-z0-9]+", "-", ascii_only).strip("-").lower()
    return ascii_only or "unknown"


def region_id(iso3: str, admin1: str) -> str:
    return f"{iso3}.{slugify(admin1)}"


def load_admin1() -> gpd.GeoDataFrame:
    """Natural Earth admin-1 polygons, reduced to the fields we use."""
    gdf = gpd.read_file(config.ADMIN1_ZIP)
    gdf = gdf[["adm0_a3", "admin", "name", "name_en", "geometry"]].copy()
    # A handful of polygons carry no name; they cannot be addressed as regions.
    gdf["name"] = gdf["name"].fillna(gdf["name_en"])
    gdf = gdf[gdf["name"].notna()].copy()
    gdf["region_id"] = [
        region_id(a3, nm) for a3, nm in zip(gdf["adm0_a3"], gdf["name"])
    ]
    # Natural Earth occasionally repeats a name within a country; keep the
    # largest polygon so region_id stays unique.
    gdf["_area"] = gdf.to_crs(_WEB_MERCATOR).geometry.area
    gdf = (
        gdf.sort_values("_area", ascending=False)
        .drop_duplicates("region_id", keep="first")
        .drop(columns="_area")
        .reset_index(drop=True)
    )
    return gdf


def build_regions(admin1: gpd.GeoDataFrame) -> pd.DataFrame:
    """The ``regions`` table: one row per admin-1 polygon."""
    projected = admin1.to_crs(_WEB_MERCATOR)
    centroids = projected.geometry.centroid.to_crs("EPSG:4326")
    return pd.DataFrame(
        {
            "region_id": admin1["region_id"],
            "iso3": admin1["adm0_a3"],
            "country": admin1["admin"],
            "admin1": admin1["name"],
            "centroid_lat": centroids.y.to_numpy(),
            "centroid_lon": centroids.x.to_numpy(),
            "area_km2": (projected.geometry.area / 1e6).to_numpy(),
        }
    )


def resolve_points(
    frame: pd.DataFrame,
    admin1: gpd.GeoDataFrame,
    lat_col: str = "lat",
    lon_col: str = "lon",
) -> pd.DataFrame:
    """Resolve coordinates to admin-1 regions.

    Points inside a polygon match exactly. Points outside every polygon —
    coastal sites, or coordinates offset by rounding — fall back to the nearest
    polygon within :data:`config.GEO_NEAREST_MAX_METRES`. Anything still
    unresolved is returned with a null ``region_id`` and
    ``name_match_confidence = 'unmatched'`` rather than being dropped.
    """
    out = frame.copy()
    has_coords = out[lat_col].notna() & out[lon_col].notna()
    out["region_id"] = pd.Series([None] * len(out), dtype="object")
    out["name_match_confidence"] = pd.Series([None] * len(out), dtype="object")

    if not has_coords.any():
        out.loc[~has_coords, "name_match_confidence"] = "unmatched"
        return out

    subset = out.loc[has_coords]
    points = gpd.GeoDataFrame(
        subset[[]].copy(),
        geometry=gpd.points_from_xy(subset[lon_col], subset[lat_col]),
        crs="EPSG:4326",
    )

    within = gpd.sjoin(
        points, admin1[["region_id", "geometry"]], how="left", predicate="within"
    )
    within = within[~within.index.duplicated(keep="first")]
    matched = within["region_id"]

    out.loc[matched.index, "region_id"] = matched.to_numpy()
    out.loc[matched[matched.notna()].index, "name_match_confidence"] = "exact"

    # Nearest-polygon fallback for points outside every polygon.
    stray = matched[matched.isna()].index
    if len(stray):
        near = gpd.sjoin_nearest(
            points.loc[stray].to_crs(_WEB_MERCATOR),
            admin1[["region_id", "geometry"]].to_crs(_WEB_MERCATOR),
            how="left",
            max_distance=config.GEO_NEAREST_MAX_METRES,
        )
        near = near[~near.index.duplicated(keep="first")]
        out.loc[near.index, "region_id"] = near["region_id"].to_numpy()
        resolved = near["region_id"].notna()
        out.loc[near.index[resolved], "name_match_confidence"] = "coordinate_nearest"

    out.loc[out["region_id"].isna(), "name_match_confidence"] = "unmatched"
    return out


def resolve_names(
    frame: pd.DataFrame,
    admin1: gpd.GeoDataFrame,
    country_col: str,
    admin1_col: str,
) -> pd.DataFrame:
    """Resolve (country, admin-1 name) pairs — the Pf7 join — to region ids.

    Exact name match first, then a slug match, which absorbs accent and
    punctuation differences (``Côte d'Ivoire`` / ``Cote dIvoire``). Remaining
    mismatches are genuine vocabulary differences between MalariaGEN and Natural
    Earth (``Kilifi``, ``Quang Nam``, ``Nzerekore``) and are reported as
    ``unmatched`` for coordinate fallback by the caller.
    """
    by_country_name: dict[tuple[str, str], str] = {}
    by_country_slug: dict[tuple[str, str], str] = {}
    for _, row in admin1.iterrows():
        country = row["admin"]
        by_country_name[(country, row["name"])] = row["region_id"]
        by_country_slug[(country, slugify(row["name"]))] = row["region_id"]

    ids: list[str | None] = []
    confidence: list[str] = []
    for country, admin_name in zip(frame[country_col], frame[admin1_col]):
        ne_country = COUNTRY_ALIASES.get(country, country)
        key_exact = (ne_country, admin_name)
        key_slug = (ne_country, slugify(admin_name or ""))
        if key_exact in by_country_name:
            ids.append(by_country_name[key_exact])
            confidence.append("exact")
        elif key_slug in by_country_slug:
            ids.append(by_country_slug[key_slug])
            confidence.append("slug")
        else:
            ids.append(None)
            confidence.append("unmatched")

    out = frame.copy()
    out["region_id"] = ids
    out["name_match_confidence"] = confidence
    return out
