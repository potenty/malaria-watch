"""Run the pipeline and write the processed dataset plus its manifest."""

from __future__ import annotations

import argparse
import json
import subprocess
from datetime import datetime, timezone

import pandas as pd

from . import config, estimate, geo, ingest, prioritise, sources


def _git_sha() -> str | None:
    try:
        return subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=config.ROOT, text=True
        ).strip()
    except Exception:
        return None


def run(verbose: bool = True) -> dict[str, object]:
    def log(message: str) -> None:
        if verbose:
            print(message)

    config.PROCESSED.mkdir(parents=True, exist_ok=True)

    log("Loading admin-1 geometry ...")
    admin1 = geo.load_admin1()
    regions = geo.build_regions(admin1)
    log(f"  {len(regions)} admin-1 regions")

    log("Ingesting WHO Malaria Threats Map surveys ...")
    surveys, survey_drops = ingest.build_surveys(admin1)
    usable = surveys[surveys["include_in_prevalence"].astype(bool)]
    log(f"  {len(surveys)} survey x gene rows, {len(usable)} usable for prevalence")

    log("Ingesting MalariaGEN Pf7 ...")
    pf7_slim, pf7_calls, pf7_drops = ingest.build_pf7(admin1)
    log(f"  {len(pf7_slim)} analysis-set samples, {len(pf7_calls)} region x gene rows")

    log("Estimating prevalence ...")
    estimates = estimate.build_estimates(surveys, pf7_calls)
    log(f"  {len(estimates)} estimate rows")

    # Keep only regions that carry evidence, so the served dataset stays small.
    referenced = set(surveys["region_id"].dropna()) | set(pf7_calls["region_id"].dropna())
    regions_used = regions[regions["region_id"].isin(referenced)].copy()
    regions_used["has_mtm_survey"] = regions_used["region_id"].isin(
        set(usable["region_id"].dropna())
    )
    regions_used["has_pf7_samples"] = regions_used["region_id"].isin(
        set(pf7_calls["region_id"].dropna())
    )
    log(f"  {len(regions_used)} regions with any evidence")

    log("Scoring surveillance gaps ...")
    adjacency = prioritise.build_adjacency(admin1, set(regions_used["region_id"]))
    components = prioritise.build_components(
        regions_used, estimates, pf7_calls, adjacency
    )
    gap_counts = components["gap_type"].value_counts().to_dict()
    log(f"  {len(components)} regions scored; gap types {gap_counts}")

    tables = {
        "regions": regions_used,
        "surveys": surveys.drop(columns=[c for c in ["geometry"] if c in surveys]),
        "pf7_calls": pf7_calls,
        "pf7_samples_slim": pf7_slim,
        "estimates": estimates,
        "gap_components": components,
    }
    for name, frame in tables.items():
        path = config.PROCESSED / f"{name}.parquet"
        frame.to_parquet(path, index=False)
        log(f"  wrote {path.relative_to(config.ROOT)} ({len(frame)} rows)")

    # Admin-1 geometry for the regions actually served, as GeoJSON for MapLibre.
    # Simplified: the map is viewed at country-to-global zoom, where full
    # Natural Earth detail costs megabytes without being visible.
    served = admin1[admin1["region_id"].isin(regions_used["region_id"])][
        ["region_id", "adm0_a3", "admin", "name", "geometry"]
    ].copy()
    served["geometry"] = (
        served.geometry.simplify(config.GEOMETRY_SIMPLIFY_DEGREES)
        .make_valid()
        .set_precision(config.GEOMETRY_PRECISION_DEGREES)
    )
    served = served[~served.geometry.is_empty & served.geometry.notna()]
    geojson_path = config.PROCESSED / "regions.geojson"
    if geojson_path.exists():
        geojson_path.unlink()
    served.to_file(geojson_path, driver="GeoJSON")
    size_mb = geojson_path.stat().st_size / 1e6
    log(
        f"  wrote {geojson_path.relative_to(config.ROOT)} "
        f"({len(served)} polygons, {size_mb:.1f} MB)"
    )

    adjacency_path = config.PROCESSED / "adjacency.json"
    adjacency_path.write_text(json.dumps(adjacency))
    log(f"  wrote {adjacency_path.relative_to(config.ROOT)}")

    manifest = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "pipeline_git_sha": _git_sha(),
        "sources": {
            "who_mtm": {
                "snapshot_date": config.MTM_SNAPSHOT_DATE,
                "note": (
                    "WHO Malaria Threats Map export redistributed via MRC-IDE/DRpower. "
                    "The live WHO download endpoint redirects and serves no data."
                ),
            },
            "pf7": {"release": config.PF7_RELEASE},
            "admin1": {"source": config.ADMIN1_SOURCE},
        },
        "input_sha256": sources.input_hashes(),
        "parameters": config.analytic_parameters(),
        "row_counts": {name: int(len(frame)) for name, frame in tables.items()},
        "survey_rows_usable_for_prevalence": int(len(usable)),
        "gap_type_counts": {str(k): int(v) for k, v in gap_counts.items()},
        "prioritisation": {
            "components": [
                {
                    "key": c.key,
                    "label": c.label,
                    "formula": c.formula,
                    "default_weight": c.default_weight,
                    "available": c.available,
                }
                for c in prioritise.COMPONENTS
            ],
            "decision_cutoff": prioritise.DECISION_CUTOFF,
            "who_domain_sample_size": prioritise.WHO_DOMAIN_SAMPLE_SIZE,
            "who_sites_per_domain": prioritise.WHO_SITES_PER_DOMAIN,
            "who_cases_per_site": prioritise.WHO_CASES_PER_SITE,
            "staleness_half_life_years": config.RECENCY_HALF_LIFE_YEARS,
            "neighbour_decay": prioritise.NEIGHBOUR_DECAY,
        },
        "dropped": survey_drops + pf7_drops,
    }
    manifest_path = config.PROCESSED / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, default=str))
    log(f"  wrote {manifest_path.relative_to(config.ROOT)}")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the MalariaWatch dataset.")
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    run(verbose=not args.quiet)


if __name__ == "__main__":
    main()
