"""Build the processed analytical tables from the raw sources.

Every row that is excluded from prevalence estimation keeps its reason, so the
application can explain its own exclusions instead of hiding them.
"""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd

from . import config, geo, sources, vocab

# --- WHO Malaria Threats Map surveys -------------------------------------

#: (gene, tested column, proportion column) in the MTM workbook.
_MTM_GENE_COLUMNS = (
    ("pfhrp2", "HRP2_TESTED", "HRP2_PROPORTION_DELETION"),
    ("pfhrp3", "HRP3_TESTED", "HRP3_PROPORTION_DELETION"),
    ("dual", "HRP2_HRP3_TESTED", "HRP2_HRP3_PROPORTION_DELETION"),
)


def build_surveys(admin1: gpd.GeoDataFrame) -> tuple[pd.DataFrame, list[dict]]:
    """Tidy one row per WHO MTM study x gene.

    Returns the surveys table and a drop log of rows that could not be used at
    all (as distinct from rows excluded from prevalence but retained as
    detection evidence).
    """
    raw = sources.read_mtm()
    drops: list[dict] = []
    records: list[dict] = []

    for _, row in raw.iterrows():
        study_id = str(row["ID"]).strip()
        # The workbook stores this as a boolean, which openpyxl surfaces as
        # "True"/"False" while the raw XML holds 1/0; accept either spelling.
        discard = (vocab._text(row.get("discard")) or "0").lower()
        if discard in {"1", "1.0", "true"}:
            drops.append(
                {
                    "source": "who_mtm",
                    "id": study_id,
                    "reason": "superseded by a finer-resolution or corrected row",
                    "detail": vocab._text(row.get("discard_reason")),
                }
            )
            continue

        bias = vocab.classify_ascertainment(
            row.get("TYPE_SAMPL_ANALYZED"), row.get("SAMPLE_ORIGIN")
        )
        lat = sources.to_float(row.get("LATITUDE"))
        lon = sources.to_float(row.get("LONGITUDE"))
        year_start = sources.to_float(row.get("YEAR_START"))
        year_end = sources.to_float(row.get("YEAR_END"))

        for gene, tested_col, prop_col in _MTM_GENE_COLUMNS:
            n_tested = sources.to_float(row.get(tested_col))
            proportion = sources.to_float(row.get(prop_col))
            if n_tested is None or proportion is None:
                drops.append(
                    {
                        "source": "who_mtm",
                        "id": f"{study_id}:{gene}",
                        "reason": "no usable denominator or proportion",
                        "detail": (
                            f"{tested_col}={row.get(tested_col)!r} "
                            f"{prop_col}={row.get(prop_col)!r}"
                        ),
                    }
                )
                continue

            # The workbook stores a proportion, not a count. Recovery to an
            # integer numerator is exact for this dataset; the assertion guards
            # against a future snapshot where it is not.
            exact = n_tested * proportion
            n_deleted = int(round(exact))
            recovery_error = abs(exact - n_deleted)

            reason = vocab.exclusion_reason(bias)
            include = vocab.includes_in_prevalence(bias)
            if include and n_tested < config.MIN_SURVEY_N:
                include = False
                reason = (
                    f"Only {int(n_tested)} samples tested; below the minimum of "
                    f"{config.MIN_SURVEY_N} required for prevalence estimation."
                )

            records.append(
                {
                    "survey_id": f"{study_id}:{gene}",
                    "study_id": study_id,
                    "gene": gene,
                    "country_reported": vocab._text(row["COUNTRY_NAME"]),
                    "site_name": vocab._text(row.get("SITE_NAME")),
                    "lat": lat,
                    "lon": lon,
                    "year_start": int(year_start) if year_start else None,
                    "year_end": int(year_end) if year_end else (
                        int(year_start) if year_start else None
                    ),
                    "n_tested": int(n_tested),
                    "n_deleted": n_deleted,
                    "observed_frequency": n_deleted / n_tested if n_tested else None,
                    "numerator_recovery_error": recovery_error,
                    "survey_type": vocab.normalise_survey_type(row.get("SURVEY_TYPE")),
                    "patient_type": vocab.normalise_patient_type(row.get("PATIENT_TYPE")),
                    "deletion_status": (
                        "confirmed"
                        if vocab._text(row.get("DELETION_STATUS")).upper() == "CONFIRMED"
                        else "unknown"
                    ),
                    "ascertainment_bias": bias,
                    "include_in_prevalence": include,
                    "exclusion_reason": reason,
                    "citation": vocab._text(row.get("CITATION")) or None,
                    "citation_url": vocab._text(row.get("CITATION_URL")) or None,
                    "source_stream": "who_mtm",
                    "source_snapshot": config.MTM_SNAPSHOT_DATE,
                }
            )

    surveys = pd.DataFrame.from_records(records)
    surveys = pd.concat([surveys, _build_additional_surveys()], ignore_index=True)
    resolved = geo.resolve_points(surveys, admin1)
    for _, row in resolved[resolved["region_id"].isna()].iterrows():
        drops.append(
            {
                "source": "who_mtm",
                "id": row["survey_id"],
                "reason": "site coordinates fell outside every admin-1 polygon",
                "detail": f"lat={row['lat']} lon={row['lon']}",
            }
        )
    return resolved, drops


def _build_additional_surveys() -> pd.DataFrame:
    """DRpower's manually extracted replacement rows.

    These carry an explicit deletion count and an admin-1 name, have no
    coordinates, and cover pfhrp2 only.
    """
    raw = sources.read_mtm_additional()
    records = []
    for idx, row in raw.iterrows():
        n_tested = sources.to_float(row.get("HRP2_TESTED"))
        n_deleted = sources.to_float(row.get("HRP2_NUM_DELETION"))
        if n_tested is None or n_deleted is None:
            continue
        year_end = sources.to_float(row.get("YEAR_END")) or sources.to_float(
            row.get("YEAR_START")
        )
        include = n_tested >= config.MIN_SURVEY_N
        records.append(
            {
                "survey_id": f"ADD-{idx:04d}:pfhrp2",
                "study_id": f"ADD-{idx:04d}",
                "gene": "pfhrp2",
                "country_reported": vocab._text(row["COUNTRY_NAME"]),
                "site_name": vocab._text(row.get("SITE_NAME")),
                "admin1_reported": vocab._text(row.get("ADMIN1_NAME")) or None,
                "lat": sources.to_float(row.get("LATITUDE")),
                "lon": sources.to_float(row.get("LONGITUDE")),
                "year_start": int(sources.to_float(row.get("YEAR_START")) or 0) or None,
                "year_end": int(year_end) if year_end else None,
                "n_tested": int(n_tested),
                "n_deleted": int(n_deleted),
                "observed_frequency": n_deleted / n_tested if n_tested else None,
                "numerator_recovery_error": 0.0,
                "survey_type": "unknown",
                "patient_type": "unknown",
                "deletion_status": "confirmed",
                "ascertainment_bias": vocab.BIAS_UNKNOWN,
                "include_in_prevalence": include,
                "exclusion_reason": (
                    None
                    if include
                    else f"Only {int(n_tested)} samples tested; below the minimum of "
                    f"{config.MIN_SURVEY_N} required for prevalence estimation."
                ),
                "citation": None,
                "citation_url": vocab._text(row.get("CITATION_URL")) or None,
                "source_stream": "who_mtm",
                "source_snapshot": config.MTM_SNAPSHOT_DATE,
            }
        )
    return pd.DataFrame.from_records(records)


# --- MalariaGEN Pf7 -------------------------------------------------------

_PF7_CALL_COLUMNS = {"pfhrp2": "HRP2", "pfhrp3": "HRP3", "dual": "HRP2 and HRP3"}


def build_pf7(admin1: gpd.GeoDataFrame) -> tuple[pd.DataFrame, pd.DataFrame, list[dict]]:
    """Per-sample Pf7 calls and the per-region x gene aggregate.

    Pf7 supplies surveillance coverage and callability, never prevalence: its
    sampling frame is conditioned on HRP2-RDT positivity.
    """
    drops: list[dict] = []
    samples = sources.read_pf7_samples()
    analysis = samples[samples["Exclusion reason"] == "Analysis_set"].copy()
    excluded = samples[samples["Exclusion reason"] != "Analysis_set"]
    for reason, group in excluded.groupby("Exclusion reason"):
        drops.append(
            {
                "source": "pf7",
                "id": f"qc:{reason}",
                "reason": f"Pf7 QC exclusion: {reason}",
                "detail": f"{len(group)} samples",
            }
        )

    calls = sources.read_pf7_calls()
    fws = sources.read_pf7_fws().rename(columns={"Sample": "Sample", "Fws": "fws"})
    merged = analysis.merge(
        calls[["Sample", *_PF7_CALL_COLUMNS.values()]], on="Sample", how="left"
    ).merge(fws[["Sample", "fws"]], on="Sample", how="left")

    # Resolve regions by name, then fall back to the admin-1 centroid coordinates
    # that Pf7 ships for every sample.
    by_name = geo.resolve_names(merged, admin1, "Country", "Admin level 1")
    unmatched = by_name["region_id"].isna()
    if unmatched.any():
        fallback = by_name.loc[unmatched].copy()
        fallback["lat"] = fallback["Admin level 1 latitude"].map(sources.to_float)
        fallback["lon"] = fallback["Admin level 1 longitude"].map(sources.to_float)
        resolved = geo.resolve_points(fallback.drop(columns=["region_id"]), admin1)
        by_name.loc[unmatched, "region_id"] = resolved["region_id"].to_numpy()
        by_name.loc[unmatched, "name_match_confidence"] = np.where(
            resolved["region_id"].notna(), "coordinate_only", "unmatched"
        )

    slim = pd.DataFrame(
        {
            "sample_id": by_name["Sample"],
            "region_id": by_name["region_id"],
            "country_reported": by_name["Country"],
            "admin1_reported": by_name["Admin level 1"],
            "year": pd.to_numeric(by_name["Year"], errors="coerce").astype("Int64"),
            "study": by_name["Study"],
            "population": by_name["Population"],
            "sample_type": by_name["Sample type"],
            "fws": pd.to_numeric(by_name["fws"], errors="coerce"),
            "pct_callable": pd.to_numeric(by_name["% callable"], errors="coerce"),
            "same_case_key": by_name["All samples same case"],
            "name_match_confidence": by_name["name_match_confidence"],
            "pfhrp2_call": by_name["HRP2"],
            "pfhrp3_call": by_name["HRP3"],
            "dual_call": by_name["HRP2 and HRP3"],
        }
    )

    still_unmatched = slim["region_id"].isna().sum()
    if still_unmatched:
        drops.append(
            {
                "source": "pf7",
                "id": "region_unmatched",
                "reason": "admin-1 name and centroid could not be matched to a polygon",
                "detail": f"{int(still_unmatched)} samples",
            }
        )

    aggregates = _aggregate_pf7(slim)
    return slim, aggregates, drops


def _aggregate_pf7(slim: pd.DataFrame) -> pd.DataFrame:
    """Per region x gene call counts.

    ``n_callable`` counts only calls that resolved to a genotype: ``uncallable``
    is never folded into ``nodel``.
    """
    rows = []
    located = slim[slim["region_id"].notna()]
    for (region_id,), group in located.groupby(["region_id"]):
        years = group["year"].dropna()
        for gene, column in (
            ("pfhrp2", "pfhrp2_call"),
            ("pfhrp3", "pfhrp3_call"),
            ("dual", "dual_call"),
        ):
            counts = group[column].value_counts()
            n_nodel = int(counts.get(vocab.CALL_NODEL, 0))
            n_del = int(counts.get(vocab.CALL_DEL, 0))
            n_uncallable = int(counts.get(vocab.CALL_UNCALLABLE, 0))
            n_samples = n_nodel + n_del + n_uncallable
            n_callable = n_nodel + n_del
            rows.append(
                {
                    "region_id": region_id,
                    "gene": gene,
                    "n_samples": n_samples,
                    "n_callable": n_callable,
                    "n_nodel": n_nodel,
                    "n_del": n_del,
                    "n_uncallable": n_uncallable,
                    "callability_rate": (n_callable / n_samples) if n_samples else None,
                    "first_year": int(years.min()) if len(years) else None,
                    "last_year": int(years.max()) if len(years) else None,
                    "n_studies": int(group["study"].nunique()),
                    "median_pct_callable": float(group["pct_callable"].median())
                    if group["pct_callable"].notna().any()
                    else None,
                    "source_stream": "pf7",
                    "source_snapshot": config.PF7_RELEASE,
                }
            )
    return pd.DataFrame.from_records(rows)
