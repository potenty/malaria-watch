"""In-memory dataset loaded from the pipeline's processed artefacts.

The served dataset is small — a few hundred regions and surveys — so it is held
in memory and no database is warranted. The store owns all reads of
``data/processed`` so the route handlers stay thin.
"""

from __future__ import annotations

import json
from functools import cached_property
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
PROCESSED = ROOT / "data" / "processed"

GENES = ("pfhrp2", "pfhrp3", "dual")

PF7_CAVEAT = (
    "MalariaGEN Pf7 samples are drawn largely from patients who tested positive on an "
    "HRP2-based RDT, so parasites with pfhrp2 deleted are systematically less likely to "
    "have been enrolled and sequenced. These counts are a lower bound of unknown "
    "tightness and are not a prevalence estimate."
)

GLOBAL_LIMITATIONS = [
    "The WHO Malaria Threats Map snapshot is dated 2023-11-27; the upstream map reports "
    "roughly 470 studies as of August 2026, so newer surveys are absent. WHO's live "
    "download endpoint no longer serves data.",
    "MalariaGEN Pf7 collection ends in 2018 and says nothing about 2019 onward.",
    "Most surviving survey rows leave the sampling-representativeness field blank, so "
    "representativeness is unverifiable for the majority of the evidence.",
    "Survey evidence has a median year of 2013 and only two usable surveys since 2021, so "
    "statements about current prevalence rest on ageing evidence.",
    "Prevalence evidence and genomic surveillance capacity are concentrated in different "
    "places: only 24 admin-1 regions have both.",
    "Pf7 sampling is study-driven convenience sampling, not population-representative.",
    "Admin-1 boundary vintages differ between Natural Earth and the source studies, so "
    "some site-to-region assignments are imperfect and carry a match-confidence flag.",
]


class Store:
    """Lazily loaded, process-wide dataset."""

    def __init__(self, processed: Path = PROCESSED) -> None:
        self.processed = processed

    # --- raw tables -------------------------------------------------

    @cached_property
    def manifest(self) -> dict:
        return json.loads((self.processed / "manifest.json").read_text())

    @cached_property
    def regions(self) -> pd.DataFrame:
        return pd.read_parquet(self.processed / "regions.parquet")

    @cached_property
    def surveys(self) -> pd.DataFrame:
        return pd.read_parquet(self.processed / "surveys.parquet")

    @cached_property
    def pf7_calls(self) -> pd.DataFrame:
        return pd.read_parquet(self.processed / "pf7_calls.parquet")

    @cached_property
    def pf7_samples(self) -> pd.DataFrame:
        return pd.read_parquet(self.processed / "pf7_samples_slim.parquet")

    @cached_property
    def estimates(self) -> pd.DataFrame:
        return pd.read_parquet(self.processed / "estimates.parquet")

    @cached_property
    def gap_components(self) -> pd.DataFrame:
        return pd.read_parquet(self.processed / "gap_components.parquet")

    @cached_property
    def validation(self) -> dict:
        """Recorded validation outputs. The Evidence Center displays only this
        artefact and computes nothing: if the experiment has not been run, the
        page says so rather than inventing figures."""
        path = self.processed / "validation.json"
        if not path.exists():
            return {}
        return json.loads(path.read_text())

    @cached_property
    def adjacency(self) -> dict[str, list[str]]:
        """Admin-1 shared-border graph, used for the neighbourhood component."""
        return json.loads((self.processed / "adjacency.json").read_text())

    @cached_property
    def regions_geojson(self) -> dict:
        return json.loads((self.processed / "regions.geojson").read_text())

    # --- derived indices --------------------------------------------

    @cached_property
    def usable_surveys(self) -> pd.DataFrame:
        return self.surveys[self.surveys["include_in_prevalence"].astype(bool)]

    @cached_property
    def mtm_estimates(self) -> pd.DataFrame:
        return self.estimates[self.estimates["stream"] == "who_mtm"]

    def region_row(self, region_id: str) -> pd.Series | None:
        match = self.regions[self.regions["region_id"] == region_id]
        return None if match.empty else match.iloc[0]

    def estimate_for(self, region_id: str, gene: str, stream: str) -> pd.Series | None:
        match = self.estimates[
            (self.estimates["region_id"] == region_id)
            & (self.estimates["gene"] == gene)
            & (self.estimates["stream"] == stream)
        ]
        return None if match.empty else match.iloc[0]

    def pf7_for(self, region_id: str, gene: str) -> pd.Series | None:
        match = self.pf7_calls[
            (self.pf7_calls["region_id"] == region_id)
            & (self.pf7_calls["gene"] == gene)
        ]
        return None if match.empty else match.iloc[0]

    def is_ready(self) -> bool:
        return (self.processed / "manifest.json").exists()


store = Store()


def clean(value):
    """Convert pandas/NumPy nulls and scalars to plain JSON-safe Python."""
    if value is None:
        return None
    if isinstance(value, float) and pd.isna(value):
        return None
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    if hasattr(value, "item"):
        return value.item()
    return value


def clean_int(value) -> int:
    cleaned = clean(value)
    return 0 if cleaned is None else int(cleaned)
