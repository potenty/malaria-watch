"""Readers for the raw source files, plus input hashing for reproducibility.

Readers return frames that are faithful to the files on disk. Normalisation and
exclusion logic lives in :mod:`ingest`, so that what was read and what was
decided stay separable.
"""

from __future__ import annotations

import hashlib
from pathlib import Path

import pandas as pd

from . import config

#: WHO country names that differ from Natural Earth's ``admin`` field.
COUNTRY_ALIASES = {
    "United Republic of Tanzania": "Tanzania",
    "Democratic Republic of the Congo": "Democratic Republic of the Congo",
    "Côte d'Ivoire": "Ivory Coast",
    "Cote d'Ivoire": "Ivory Coast",
    "Gambia": "The Gambia",
    "Lao People's Democratic Republic": "Laos",
    "Viet Nam": "Vietnam",
    "Republic of the Congo": "Republic of the Congo",
    "Congo": "Republic of the Congo",
    "Myanmar": "Myanmar",
    "Cabo Verde": "Cape Verde",
    "Eswatini": "eSwatini",
    "Timor-Leste": "East Timor",
    "Sao Tome and Principe": "São Tomé and Principe",
    "Bolivia (Plurinational State of)": "Bolivia",
    "Venezuela (Bolivarian Republic of)": "Venezuela",
    "Iran (Islamic Republic of)": "Iran",
    "Papua New Guinea": "Papua New Guinea",
    "Solomon Islands": "Solomon Islands",
}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def input_hashes() -> dict[str, str]:
    """SHA-256 of every raw input, for the run manifest."""
    paths = {
        "mtm_xlsx": config.MTM_XLSX,
        "mtm_additional": config.MTM_ADDITIONAL,
        "pf7_samples": config.PF7_SAMPLES,
        "pf7_calls": config.PF7_CALLS,
        "pf7_fws": config.PF7_FWS,
        "admin1": config.ADMIN1_ZIP,
    }
    return {k: sha256(p) for k, p in paths.items() if p.exists()}


# --- WHO Malaria Threats Map ---------------------------------------------

def read_mtm() -> pd.DataFrame:
    """Read the ``Data`` sheet of the WHO MTM deletion workbook, verbatim."""
    df = pd.read_excel(config.MTM_XLSX, sheet_name="Data", dtype=str)
    df.columns = [str(c).strip() for c in df.columns]
    return df


def read_mtm_additional() -> pd.DataFrame:
    """Finer-resolution rows extracted from source papers by the DRpower authors.

    Schema differs from the workbook: an explicit deletion *count* rather than a
    proportion, a real ``ADMIN1_NAME``, blank coordinates, and no pfhrp3 or dual
    fields.
    """
    df = pd.read_csv(config.MTM_ADDITIONAL, dtype=str)
    df.columns = [str(c).strip().lstrip("\ufeff") for c in df.columns]
    return df


# --- MalariaGEN Pf7 -------------------------------------------------------

def read_pf7_samples() -> pd.DataFrame:
    return pd.read_csv(config.PF7_SAMPLES, sep="\t", dtype=str)


def read_pf7_calls() -> pd.DataFrame:
    """Per-sample HRP2 / HRP3 / dual deletion calls.

    The first column is unnamed in the drug-resistance file but named ``Sample``
    here; both are handled.
    """
    df = pd.read_csv(config.PF7_CALLS, sep="\t", dtype=str)
    if df.columns[0] != "Sample":
        df = df.rename(columns={df.columns[0]: "Sample"})
    return df


def read_pf7_fws() -> pd.DataFrame:
    return pd.read_csv(config.PF7_FWS, sep="\t", dtype=str)


def to_float(value: object) -> float | None:
    """Permissive float conversion that rejects the dataset's sentinels."""
    if value is None:
        return None
    s = str(value).strip()
    if s.lower() in {"", "undefined", "nan", "na", "not available"}:
        return None
    try:
        return float(s)
    except ValueError:
        return None
