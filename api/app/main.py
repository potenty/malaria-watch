"""MalariaWatch API.

Serves the pipeline's processed artefacts as typed responses. All scientific
computation happens in the pipeline or here; the frontend only renders.
"""

from __future__ import annotations

import pandas as pd
from fastapi import FastAPI, HTTPException, Query
import os

from fastapi.middleware.cors import CORSMiddleware

from . import gaps as gaps_module
from . import layers
from . import sampling_api
from .models import (
    Alert,
    AllocationResponse,
    GapsResponse,
    SamplingObjective,
    SamplingStrategy,
    ScenarioComparison,
    ScenarioConfig,
    Estimate,
    EvidenceTimelinePoint,
    Gene,
    MapLayer,
    MapLayerResponse,
    Meta,
    Pf7Calls,
    Provenance,
    RegionDetail,
    RegionSummary,
    SourceSummary,
    Survey,
)
from .store import GENES, GLOBAL_LIMITATIONS, PF7_CAVEAT, clean, clean_int, store

app = FastAPI(
    title="MalariaWatch API",
    version="0.2.0",
    description=(
        "Genomic surveillance intelligence for Plasmodium falciparum pfhrp2/pfhrp3 "
        "gene deletions. Does not diagnose malaria."
    ),
)

# Origins allowed in production come from ALLOWED_ORIGINS (comma-separated),
# so the deployed frontend's URL does not have to be hardcoded here. Render's
# blueprint supplies a bare hostname, which is not a valid CORS origin, so a
# missing scheme is filled in.
def _normalise_origin(value: str) -> str:
    value = value.strip().rstrip("/")
    if not value:
        return ""
    if value.startswith(("http://", "https://")):
        return value
    return f"https://{value}"


_env_origins = [
    origin
    for origin in (
        _normalise_origin(part)
        for part in os.environ.get("ALLOWED_ORIGINS", "").split(",")
    )
    if origin
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        *_env_origins,
    ],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


# --- helpers --------------------------------------------------------------

def _estimate_model(row: pd.Series) -> Estimate:
    return Estimate(
        gene=row["gene"],
        stream=row["stream"],
        kind=row["kind"],
        n=float(clean(row["n"]) or 0.0),
        k=float(clean(row["k"]) or 0.0),
        observed_frequency=clean(row["observed_frequency"]),
        n_sites=clean(row.get("n_sites")),
        n_surveys=clean_int(row.get("n_surveys")),
        n_effective=clean(row.get("n_effective")),
        mean_survey_year=clean(row.get("mean_survey_year")),
        posterior_mean=clean(row.get("posterior_mean")),
        ci_lower=clean(row.get("ci_lower")),
        ci_upper=clean(row.get("ci_upper")),
        ci_width=clean(row.get("ci_width")),
        p_above_threshold=clean(row.get("p_above_threshold")),
        posterior_mean_undiscounted=clean(row.get("posterior_mean_undiscounted")),
        ci_lower_undiscounted=clean(row.get("ci_lower_undiscounted")),
        ci_upper_undiscounted=clean(row.get("ci_upper_undiscounted")),
        evidence_class=row["evidence_class"],
        excluded_surveys=clean_int(row.get("excluded_surveys")),
        exclusion_reason=clean(row.get("exclusion_reason")),
    )


def _pf7_model(row: pd.Series) -> Pf7Calls:
    return Pf7Calls(
        gene=row["gene"],
        n_samples=clean_int(row["n_samples"]),
        n_callable=clean_int(row["n_callable"]),
        n_nodel=clean_int(row["n_nodel"]),
        n_del=clean_int(row["n_del"]),
        n_uncallable=clean_int(row["n_uncallable"]),
        callability_rate=clean(row["callability_rate"]),
        first_year=clean(row["first_year"]),
        last_year=clean(row["last_year"]),
        n_studies=clean_int(row["n_studies"]),
        ascertainment_caveat=PF7_CAVEAT,
    )


# --- endpoints ------------------------------------------------------------

@app.get("/api/health")
def health() -> dict[str, object]:
    return {"status": "ok", "dataset_ready": store.is_ready()}


@app.get("/api/meta", response_model=Meta)
def meta() -> Meta:
    """Dataset inventory and the dashboard's headline counters."""
    manifest = store.manifest
    regions = store.regions
    pf7 = store.pf7_calls
    usable = store.usable_surveys
    mtm = store.mtm_estimates

    pfhrp2_usable = usable[usable["gene"] == "pfhrp2"]
    years = pd.to_numeric(pfhrp2_usable["year_end"], errors="coerce").dropna()

    detections: dict[str, int] = {}
    for gene in GENES:
        by_survey = set(
            usable[(usable["gene"] == gene) & (usable["n_deleted"] > 0)][
                "region_id"
            ].dropna()
        )
        by_pf7 = set(pf7[(pf7["gene"] == gene) & (pf7["n_del"] > 0)]["region_id"].dropna())
        detections[gene] = len(by_survey | by_pf7)

    insufficient = mtm[
        (mtm["gene"] == "pfhrp2")
        & (mtm["evidence_class"].isin(["insufficient_evidence", "detection_only"]))
    ]
    # Regions with genomic samples but no usable prevalence survey are also
    # without sufficient evidence, and must never read as low risk.
    no_survey = regions[~regions["has_mtm_survey"].astype(bool)]

    return Meta(
        generated_at=manifest["generated_at"],
        pipeline_git_sha=manifest.get("pipeline_git_sha"),
        sources=[
            SourceSummary(
                stream="who_mtm",
                label="WHO Malaria Threats Map — pfhrp2/3 gene deletions",
                snapshot=manifest["sources"]["who_mtm"]["snapshot_date"],
                role="Primary source for deletion prevalence",
                note=manifest["sources"]["who_mtm"]["note"],
            ),
            SourceSummary(
                stream="pf7",
                label="MalariaGEN Pf7",
                snapshot=manifest["sources"]["pf7"]["release"],
                role="Genomic surveillance coverage and callability only, not prevalence",
                note=PF7_CAVEAT,
            ),
        ],
        parameters=manifest["parameters"],
        total_genomic_samples=int(len(store.pf7_samples)),
        total_callable_calls={
            g: clean_int(pf7[pf7["gene"] == g]["n_callable"].sum()) for g in GENES
        },
        total_uncallable_calls={
            g: clean_int(pf7[pf7["gene"] == g]["n_uncallable"].sum()) for g in GENES
        },
        total_survey_tests=clean_int(pfhrp2_usable["n_tested"].sum()),
        total_survey_deletions=clean_int(pfhrp2_usable["n_deleted"].sum()),
        regions_total=int(len(regions)),
        regions_with_survey_evidence=int(regions["has_mtm_survey"].astype(bool).sum()),
        regions_with_genomic_samples=int(regions["has_pf7_samples"].astype(bool).sum()),
        regions_with_both=int(
            (
                regions["has_mtm_survey"].astype(bool)
                & regions["has_pf7_samples"].astype(bool)
            ).sum()
        ),
        regions_insufficient_evidence=len(
            set(insufficient["region_id"]) | set(no_survey["region_id"])
        ),
        regions_with_detections=detections,
        usable_surveys=int(len(pfhrp2_usable)),
        excluded_surveys=int(
            len(store.surveys[store.surveys["gene"] == "pfhrp2"]) - len(pfhrp2_usable)
        ),
        median_survey_year=float(years.median()) if len(years) else None,
        surveys_since_2021=int((years >= 2021).sum()),
        limitations=GLOBAL_LIMITATIONS,
    )


@app.get("/api/regions", response_model=list[RegionSummary])
def list_regions(
    gene: Gene = "pfhrp2",
    country: str | None = None,
    evidence_class: str | None = None,
) -> list[RegionSummary]:
    """Region list with the selected gene's estimate and genomic coverage."""
    regions = store.regions
    if country:
        regions = regions[regions["country"].str.casefold() == country.casefold()]

    out: list[RegionSummary] = []
    for _, row in regions.iterrows():
        est_row = store.estimate_for(row["region_id"], gene, "who_mtm")
        pf7_row = store.pf7_for(row["region_id"], gene)
        estimate = _estimate_model(est_row) if est_row is not None else None
        if evidence_class and (
            estimate is None or estimate.evidence_class != evidence_class
        ):
            continue
        out.append(
            RegionSummary(
                region_id=row["region_id"],
                iso3=row["iso3"],
                country=row["country"],
                admin1=row["admin1"],
                centroid_lat=float(row["centroid_lat"]),
                centroid_lon=float(row["centroid_lon"]),
                has_survey_evidence=bool(row["has_mtm_survey"]),
                has_genomic_samples=bool(row["has_pf7_samples"]),
                estimate=estimate,
                pf7=_pf7_model(pf7_row) if pf7_row is not None else None,
            )
        )
    return out


@app.get("/api/regions/{region_id}", response_model=RegionDetail)
def region_detail(region_id: str) -> RegionDetail:
    """Full dossier for one region, with all three genes kept distinct."""
    row = store.region_row(region_id)
    if row is None:
        raise HTTPException(status_code=404, detail=f"Unknown region {region_id!r}")

    estimates = [
        _estimate_model(r)
        for _, r in store.estimates[store.estimates["region_id"] == region_id].iterrows()
    ]
    pf7_rows = [
        _pf7_model(r)
        for _, r in store.pf7_calls[
            store.pf7_calls["region_id"] == region_id
        ].iterrows()
    ]

    survey_rows = store.surveys[store.surveys["region_id"] == region_id]
    surveys = [
        Survey(
            survey_id=r["survey_id"],
            study_id=r["study_id"],
            gene=r["gene"],
            site_name=clean(r["site_name"]),
            lat=clean(r["lat"]),
            lon=clean(r["lon"]),
            year_start=clean(r["year_start"]),
            year_end=clean(r["year_end"]),
            n_tested=clean_int(r["n_tested"]),
            n_deleted=clean_int(r["n_deleted"]),
            observed_frequency=clean(r["observed_frequency"]),
            survey_type=r["survey_type"],
            patient_type=r["patient_type"],
            deletion_status=r["deletion_status"],
            ascertainment_bias=r["ascertainment_bias"],
            include_in_prevalence=bool(r["include_in_prevalence"]),
            exclusion_reason=clean(r["exclusion_reason"]),
            citation=clean(r["citation"]),
            citation_url=clean(r["citation_url"]),
        )
        for _, r in survey_rows.iterrows()
    ]

    provenance = [
        Provenance(
            stream="who_mtm",
            source="WHO Malaria Threats Map (via MRC-IDE/DRpower)",
            snapshot=store.manifest["sources"]["who_mtm"]["snapshot_date"],
        )
    ]
    if pf7_rows:
        provenance.append(
            Provenance(
                stream="pf7",
                source="MalariaGEN Pf7",
                snapshot=store.manifest["sources"]["pf7"]["release"],
            )
        )

    limitations = list(GLOBAL_LIMITATIONS)
    excluded = survey_rows[~survey_rows["include_in_prevalence"].astype(bool)]
    for reason in excluded["exclusion_reason"].dropna().unique():
        limitations.append(f"Excluded from prevalence estimation here: {reason}")

    return RegionDetail(
        region_id=row["region_id"],
        iso3=row["iso3"],
        country=row["country"],
        admin1=row["admin1"],
        centroid_lat=float(row["centroid_lat"]),
        centroid_lon=float(row["centroid_lon"]),
        area_km2=float(row["area_km2"]),
        estimates=estimates,
        pf7=pf7_rows,
        surveys=surveys,
        timeline=_timeline(region_id),
        provenance=provenance,
        limitations=limitations,
    )


def _timeline(region_id: str) -> list[EvidenceTimelinePoint]:
    """Evidence available per year — sparse by nature, so shown as points."""
    surveys = store.surveys[
        (store.surveys["region_id"] == region_id) & (store.surveys["gene"] == "pfhrp2")
    ]
    samples = store.pf7_samples[store.pf7_samples["region_id"] == region_id]

    years: set[int] = set()
    years.update(int(y) for y in pd.to_numeric(surveys["year_end"], errors="coerce").dropna())
    years.update(int(y) for y in pd.to_numeric(samples["year"], errors="coerce").dropna())

    points: list[EvidenceTimelinePoint] = []
    for year in sorted(years):
        s = surveys[pd.to_numeric(surveys["year_end"], errors="coerce") == year]
        g = samples[pd.to_numeric(samples["year"], errors="coerce") == year]
        points.append(
            EvidenceTimelinePoint(
                year=year,
                survey_tests=clean_int(s["n_tested"].sum()),
                survey_deletions=clean_int(s["n_deleted"].sum()),
                genomic_samples=int(len(g)),
                genomic_callable=int(g["pfhrp2_call"].isin(["nodel", "del"]).sum()),
            )
        )
    return points


@app.get("/api/map/layers/{layer}", response_model=MapLayerResponse)
def map_layer(layer: MapLayer, gene: Gene = "pfhrp2") -> MapLayerResponse:
    """Values joined to admin-1 geometry for one map layer."""
    return layers.build_layer(layer, gene)


@app.get("/api/map/geometry")
def map_geometry() -> dict:
    """Admin-1 polygons for the regions that carry evidence."""
    return store.regions_geojson


@app.get("/api/gaps", response_model=GapsResponse)
def gaps(
    gene: Gene = "pfhrp2",
    limit: int | None = Query(None, ge=1, le=500),
    gap_type: str | None = None,
    uncertainty: float | None = Query(None, ge=0, le=1),
    signal: float | None = Query(None, ge=0, le=1),
    evidence_deficit: float | None = Query(None, ge=0, le=1),
    staleness: float | None = Query(None, ge=0, le=1),
    neighbourhood: float | None = Query(None, ge=0, le=1),
    callability_deficit: float | None = Query(None, ge=0, le=1),
    burden: float | None = Query(None, ge=0, le=1),
) -> GapsResponse:
    """Prioritised surveillance gaps, with every score fully decomposed.

    Component weights may be overridden per request; omitted components keep
    their default. ``burden`` defaults to 0, so the unweighted ranking is the
    reference view.
    """
    overrides = {
        "uncertainty": uncertainty,
        "signal": signal,
        "evidence_deficit": evidence_deficit,
        "staleness": staleness,
        "neighbourhood": neighbourhood,
        "callability_deficit": callability_deficit,
        "burden": burden,
    }
    overrides = {k: v for k, v in overrides.items() if v is not None}
    return gaps_module.build_gaps(
        gene=gene, overrides=overrides, limit=limit, gap_type=gap_type
    )


@app.get("/api/sampling/allocate", response_model=AllocationResponse)
def sampling_allocate(
    budget: int = Query(500, ge=0, le=50_000),
    gene: Gene = "pfhrp2",
    strategy: SamplingStrategy = "adaptive",
    objective: SamplingObjective = "entropy",
    country: str | None = None,
    gap_type: str | None = None,
    min_batch: int | None = Query(None, ge=1, le=5_000),
    region_cap: int | None = Query(None, ge=25, le=10_000),
    seed: int = 0,
) -> AllocationResponse:
    """Allocate a hypothetical sampling budget and compare against the baselines.

    Results are model-based expectations under stated assumptions, not
    predictions of field outcomes.
    """
    return sampling_api.build_allocation(
        budget=budget,
        gene=gene,
        strategy=strategy,
        objective=objective,
        country=country,
        gap_type=gap_type,
        min_batch=min_batch,
        region_cap=region_cap,
        seed=seed,
    )


@app.post("/api/scenarios/compare", response_model=ScenarioComparison)
def scenarios_compare(configs: list[ScenarioConfig]) -> ScenarioComparison:
    """Compare several hypothetical surveillance configurations side by side."""
    if not configs:
        raise HTTPException(status_code=422, detail="At least one scenario is required")
    if len(configs) > 6:
        raise HTTPException(status_code=422, detail="At most six scenarios per request")
    return sampling_api.build_scenarios(configs)


@app.get("/api/validation", tags=["validation"])
def validation() -> dict:
    """Recorded outputs of the pre-registered retrospective validation.

    Returned verbatim from `data/processed/validation.json`. No figure here is
    computed at request time, and if the experiment has not been run the
    response says so instead of returning placeholders.
    """
    artefact = store.validation
    if not artefact:
        return {
            "available": False,
            "message": (
                "The retrospective validation has not been run in this "
                "deployment. No results are shown because none exist."
            ),
            "preregistration": "docs/PREREGISTRATION.md",
        }
    return {"available": True, **artefact}


@app.get("/api/alerts", response_model=list[Alert])
def alerts(limit: int = Query(12, ge=1, le=100)) -> list[Alert]:
    """Rule-based surveillance alerts, each stating the rule that fired."""
    return layers.build_alerts(limit)
