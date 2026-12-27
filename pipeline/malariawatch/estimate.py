"""Beta-Binomial prevalence estimation with cluster and recency adjustment.

Implements ``ARCHITECTURE.md`` §3.1. Three ideas, kept separable so each can be
tested and swept independently:

* **Jeffreys prior** — a single n=1 case report yields a wide posterior, not a
  point estimate of 100%.
* **Cluster adjustment** — deletion prevalence is spatially clustered, so
  pooling sites within a region as independent Bernoulli trials overstates
  precision. A design effect discounts the effective sample size.
* **Recency discounting** — a 1996 survey is weaker evidence about today than a
  2024 one, so survey age down-weights the likelihood. This widens credible
  intervals for stale evidence, which raises surveillance priority through the
  statistics rather than as a bolt-on.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import pandas as pd
from scipy import stats

from . import config, vocab


def recency_weight(
    year: float | None,
    reference_year: int = config.REFERENCE_YEAR,
    half_life: float = config.RECENCY_HALF_LIFE_YEARS,
) -> float:
    """Exponential decay weight for a survey's age.

    ``w(t) = exp(-ln2 * age / half_life)``, so a survey one half-life old counts
    for half as much. Returns 1.0 for an unknown year rather than discarding the
    evidence; the missing year is recorded separately.
    """
    if year is None or (isinstance(year, float) and math.isnan(year)):
        return 1.0
    age = max(0.0, float(reference_year) - float(year))
    return math.exp(-math.log(2.0) * age / half_life)


def design_effect(n_sites: int, icc: float = config.ICC) -> float:
    """Design effect for pooling ``n_sites`` clusters within a region.

    ``deff = 1 + (m - 1) * icc`` with ``m`` the mean cluster size, which under
    equal allocation reduces to the site count. One site means no inflation.
    """
    if n_sites <= 1:
        return 1.0
    return 1.0 + (n_sites - 1) * icc


@dataclass(frozen=True)
class Posterior:
    """A Beta posterior summarised for display."""

    n: float
    k: float
    mean: float
    ci_lower: float
    ci_upper: float
    p_above_threshold: float

    @property
    def ci_width(self) -> float:
        return self.ci_upper - self.ci_lower


def beta_posterior(
    k: float,
    n: float,
    threshold: float = config.PREVALENCE_THRESHOLD,
    prior_alpha: float = config.PRIOR_ALPHA,
    prior_beta: float = config.PRIOR_BETA,
) -> Posterior:
    """Posterior for ``k`` deletions among ``n`` tested, under a Beta prior.

    ``k`` and ``n`` may be fractional after cluster and recency adjustment.
    ``P(prevalence > threshold)`` is the decision-relevant quantity: the WHO
    threshold at which switching away from HRP2-only RDTs is considered.
    """
    k = max(0.0, float(k))
    n = max(k, float(n))
    alpha = prior_alpha + k
    beta = prior_beta + (n - k)
    dist = stats.beta(alpha, beta)
    lower, upper = dist.ppf(0.025), dist.ppf(0.975)
    return Posterior(
        n=n,
        k=k,
        mean=float(alpha / (alpha + beta)),
        ci_lower=float(lower),
        ci_upper=float(upper),
        p_above_threshold=float(dist.sf(threshold)),
    )


def classify_evidence(n_effective: float, ci_width: float, n_deleted: float) -> str:
    """Assign an evidence class.

    A region with little or no usable evidence is classed
    ``insufficient_evidence`` and is never presented as low risk; it is rendered
    off the prevalence colour ramp and scores *high* on surveillance priority.
    """
    if n_effective < config.EVIDENCE_INSUFFICIENT_N:
        return (
            vocab.EVIDENCE_DETECTION_ONLY
            if n_deleted > 0
            else vocab.EVIDENCE_INSUFFICIENT
        )
    if (
        n_effective >= config.EVIDENCE_SUFFICIENT_N
        and ci_width <= config.EVIDENCE_SUFFICIENT_CI_WIDTH
    ):
        return vocab.EVIDENCE_SUFFICIENT
    return vocab.EVIDENCE_LIMITED


def estimate_region_gene(surveys: pd.DataFrame) -> dict[str, object] | None:
    """Estimate prevalence for one region x gene from its WHO MTM surveys.

    ``surveys`` must already be filtered to a single region and gene. Rows with
    ``include_in_prevalence`` false contribute detections but not a denominator.
    """
    if surveys.empty:
        return None

    usable = surveys[surveys["include_in_prevalence"].astype(bool)]
    n_raw = float(surveys["n_tested"].sum())
    k_raw = float(surveys["n_deleted"].sum())

    if usable.empty:
        # Detections may exist, but no denominator may be used for prevalence.
        return {
            "n": n_raw,
            "k": k_raw,
            "observed_frequency": (k_raw / n_raw) if n_raw else None,
            "n_sites": int(surveys["site_name"].nunique()),
            "n_surveys": int(len(surveys)),
            "n_effective": 0.0,
            "mean_survey_year": _mean_year(surveys),
            "posterior_mean": None,
            "ci_lower": None,
            "ci_upper": None,
            "ci_width": None,
            "p_above_threshold": None,
            "posterior_mean_undiscounted": None,
            "ci_lower_undiscounted": None,
            "ci_upper_undiscounted": None,
            "evidence_class": (
                vocab.EVIDENCE_DETECTION_ONLY if k_raw > 0 else vocab.EVIDENCE_INSUFFICIENT
            ),
            "excluded_surveys": int(len(surveys)),
        }

    weights = usable["year_end"].map(recency_weight)
    n_weighted = float((usable["n_tested"] * weights).sum())
    k_weighted = float((usable["n_deleted"] * weights).sum())

    n_sites = int(usable["site_name"].nunique())
    deff = design_effect(n_sites)
    n_effective = n_weighted / deff
    k_effective = k_weighted / deff

    adjusted = beta_posterior(k_effective, n_effective)
    undiscounted = beta_posterior(
        float(usable["n_deleted"].sum()) / deff,
        float(usable["n_tested"].sum()) / deff,
    )

    return {
        "n": float(usable["n_tested"].sum()),
        "k": float(usable["n_deleted"].sum()),
        "observed_frequency": float(usable["n_deleted"].sum())
        / float(usable["n_tested"].sum()),
        "n_sites": n_sites,
        "n_surveys": int(len(usable)),
        "n_effective": n_effective,
        "mean_survey_year": _mean_year(usable),
        "posterior_mean": adjusted.mean,
        "ci_lower": adjusted.ci_lower,
        "ci_upper": adjusted.ci_upper,
        "ci_width": adjusted.ci_width,
        "p_above_threshold": adjusted.p_above_threshold,
        "posterior_mean_undiscounted": undiscounted.mean,
        "ci_lower_undiscounted": undiscounted.ci_lower,
        "ci_upper_undiscounted": undiscounted.ci_upper,
        "evidence_class": classify_evidence(
            n_effective, adjusted.ci_width, float(usable["n_deleted"].sum())
        ),
        "excluded_surveys": int(len(surveys) - len(usable)),
    }


def _mean_year(frame: pd.DataFrame) -> float | None:
    years = pd.to_numeric(frame["year_end"], errors="coerce").dropna()
    if years.empty:
        return None
    return float(years.mean())


def build_estimates(surveys: pd.DataFrame, pf7_calls: pd.DataFrame) -> pd.DataFrame:
    """Estimates table for every region x gene with usable evidence.

    Only the WHO MTM stream yields prevalence. Pf7 contributes a row carrying
    callability and detection counts, with prevalence fields left null and the
    ascertainment caveat attached, so the UI cannot read it as a frequency.
    """
    rows: list[dict] = []

    located = surveys[surveys["region_id"].notna()]
    for (region_id, gene), group in located.groupby(["region_id", "gene"]):
        result = estimate_region_gene(group)
        if result is None:
            continue
        rows.append(
            {
                "region_id": region_id,
                "gene": gene,
                "stream": "who_mtm",
                "kind": "estimate",
                "recency_half_life": config.RECENCY_HALF_LIFE_YEARS,
                "icc": config.ICC,
                "prior_alpha": config.PRIOR_ALPHA,
                "prior_beta": config.PRIOR_BETA,
                **result,
            }
        )

    for _, row in pf7_calls.iterrows():
        rows.append(
            {
                "region_id": row["region_id"],
                "gene": row["gene"],
                "stream": "pf7",
                "kind": "observed",
                "n": float(row["n_callable"]),
                "k": float(row["n_del"]),
                "observed_frequency": (
                    row["n_del"] / row["n_callable"] if row["n_callable"] else None
                ),
                "n_sites": None,
                "n_surveys": int(row["n_studies"]),
                "n_effective": None,
                "mean_survey_year": row["last_year"],
                "posterior_mean": None,
                "ci_lower": None,
                "ci_upper": None,
                "ci_width": None,
                "p_above_threshold": None,
                "posterior_mean_undiscounted": None,
                "ci_lower_undiscounted": None,
                "ci_upper_undiscounted": None,
                "evidence_class": vocab.EVIDENCE_DETECTION_ONLY,
                "excluded_surveys": 0,
                "exclusion_reason": vocab.BIAS_EXCLUDED_FROM_PREVALENCE[
                    vocab.BIAS_RDT_POSITIVE_FRAME
                ],
                "recency_half_life": None,
                "icc": None,
                "prior_alpha": None,
                "prior_beta": None,
            }
        )

    return pd.DataFrame.from_records(rows)
