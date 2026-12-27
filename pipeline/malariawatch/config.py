"""Paths and analytic constants.

Every constant that affects a number on screen lives here and is written into the
run manifest, so any figure in the application traces back to the parameters that
produced it.
"""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
PROCESSED = ROOT / "data" / "processed"

# --- raw inputs -----------------------------------------------------------
MTM_XLSX = RAW / "who_mtm" / "MTM_PFHRP23_GENE_DELETIONS_20231127_edited.xlsx"
MTM_ADDITIONAL = RAW / "who_mtm" / "additional_data.csv"
MTM_SNAPSHOT_DATE = "2023-11-27"

PF7_SAMPLES = RAW / "Pf7_samples.txt"
PF7_CALLS = RAW / "Pf7_inferred_resistance_status_classification.txt"
PF7_FWS = RAW / "Pf7_fws.txt"
PF7_RELEASE = "Pf7 (2023)"

ADMIN1_ZIP = RAW / "geo" / "ne_10m_admin_1.zip"
ADMIN1_SOURCE = "Natural Earth 10m admin-1 states/provinces"

# --- analytic parameters --------------------------------------------------
#: Jeffreys prior. Chosen so a single n=1 case report yields a wide posterior
#: rather than a point estimate of 100%.
PRIOR_ALPHA = 0.5
PRIOR_BETA = 0.5

#: WHO threshold at which switching away from HRP2-only RDTs is considered.
PREVALENCE_THRESHOLD = 0.05

#: Intra-cluster correlation for the design effect applied when a region pools
#: several survey sites. Default from DRpower (MRC-IDE); swept in robustness analysis.
ICC = 0.05

#: Half-life in years for recency discounting of survey evidence.
RECENCY_HALF_LIFE_YEARS = 10.0

#: Reference year that recency is measured against.
REFERENCE_YEAR = 2026

#: Minimum tested samples for a survey row to enter prevalence estimation.
MIN_SURVEY_N = 10

#: Evidence-class thresholds on effective sample size and credible-interval width.
EVIDENCE_SUFFICIENT_N = 50.0
EVIDENCE_SUFFICIENT_CI_WIDTH = 0.15
EVIDENCE_INSUFFICIENT_N = 10.0

#: Nearest-polygon fallback distance for survey sites that fall outside every
#: admin-1 polygon (coastal or slightly offset coordinates).
GEO_NEAREST_MAX_METRES = 50_000

#: Douglas-Peucker tolerance in degrees for the served admin-1 geometry. The map
#: is viewed at country-to-global zoom, where finer detail is invisible but
#: costs megabytes of payload.
GEOMETRY_SIMPLIFY_DEGREES = 0.02

#: Coordinate rounding for the served geometry, about 100 m at the equator.
GEOMETRY_PRECISION_DEGREES = 0.001

GENES = ("pfhrp2", "pfhrp3", "dual")
STREAMS = ("who_mtm", "pf7")


def analytic_parameters() -> dict[str, object]:
    """Parameters recorded in the manifest alongside every run."""
    return {
        "prior_alpha": PRIOR_ALPHA,
        "prior_beta": PRIOR_BETA,
        "prevalence_threshold": PREVALENCE_THRESHOLD,
        "icc": ICC,
        "recency_half_life_years": RECENCY_HALF_LIFE_YEARS,
        "reference_year": REFERENCE_YEAR,
        "min_survey_n": MIN_SURVEY_N,
        "evidence_sufficient_n": EVIDENCE_SUFFICIENT_N,
        "evidence_sufficient_ci_width": EVIDENCE_SUFFICIENT_CI_WIDTH,
        "evidence_insufficient_n": EVIDENCE_INSUFFICIENT_N,
        "geo_nearest_max_metres": GEO_NEAREST_MAX_METRES,
        "geometry_simplify_degrees": GEOMETRY_SIMPLIFY_DEGREES,
    }
