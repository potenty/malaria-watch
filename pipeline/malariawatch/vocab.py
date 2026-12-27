"""Controlled vocabularies and the normalisation rules that enforce them.

The integrity rules of CLAUDE.md are implemented here rather than scattered
through the ingestion code, so they can be unit-tested in isolation.
"""

from __future__ import annotations

# --- Pf7 genotype calls ---------------------------------------------------

#: Pf7 reports exactly these three values per gene.
CALL_NODEL = "nodel"
CALL_DEL = "del"
CALL_UNCALLABLE = "uncallable"
CALLS = (CALL_NODEL, CALL_DEL, CALL_UNCALLABLE)

#: Calls that contribute a denominator. ``uncallable`` is deliberately absent:
#: no genotype could be determined, which is not evidence of an intact gene.
CALLABLE_CALLS = (CALL_NODEL, CALL_DEL)


def is_callable(call: str) -> bool:
    """True only for calls that resolved to a genotype.

    ``uncallable`` is never treated as an intact gene (CLAUDE.md rule 4).
    """
    return call in CALLABLE_CALLS


# --- ascertainment bias ---------------------------------------------------

BIAS_REPRESENTATIVE = "representative"
BIAS_DENSITY_FILTERED = "density_filtered"
BIAS_DISCORDANT_ONLY = "discordant_only"
BIAS_NON_REPRESENTATIVE = "non_representative"
BIAS_TRAVELLER_ORIGIN = "traveller_origin"
BIAS_RDT_POSITIVE_FRAME = "rdt_positive_frame"
BIAS_UNKNOWN = "unknown"

#: Ascertainment categories excluded from prevalence estimation. Rows are kept
#: as detection-only evidence with the reason shown to the user, never dropped
#: silently.
BIAS_EXCLUDED_FROM_PREVALENCE = {
    BIAS_DISCORDANT_ONLY: (
        "Samples pre-selected for HRP2-negative / pLDH-positive RDT discordance, "
        "so the deletion proportion is upward-biased by design."
    ),
    BIAS_NON_REPRESENTATIVE: (
        "Source describes the sample selection as non-representative."
    ),
    BIAS_TRAVELLER_ORIGIN: (
        "Returning-traveller study: the site is the diagnosing clinic, not the "
        "location of transmission, so the result is geographically uninterpretable."
    ),
    BIAS_RDT_POSITIVE_FRAME: (
        "Sampling frame is conditioned on HRP2-RDT positivity, so parasites with "
        "pfhrp2 deleted are systematically less likely to be enrolled. Yields a "
        "lower bound of unknown tightness, not a prevalence estimate."
    ),
}


def _text(value: object) -> str:
    """Coerce a possibly-NaN cell to a stripped string."""
    if value is None:
        return ""
    s = str(value).strip()
    return "" if s.lower() in {"nan", "none"} else s


def classify_ascertainment(type_sampled: object, sample_origin: object) -> str:
    """Classify a WHO MTM row's ascertainment from its free-text bias fields."""
    t = _text(type_sampled).lower()
    origin = _text(sample_origin)

    if "discordant" in t:
        return BIAS_DISCORDANT_ONLY
    if "non-representative" in t or "non representative" in t:
        return BIAS_NON_REPRESENTATIVE
    if origin and "undefined" not in origin.lower():
        # Non-empty SAMPLE_ORIGIN in this dataset always denotes imported cases
        # diagnosed away from the transmission site.
        return BIAS_TRAVELLER_ORIGIN
    if "parasite density" in t:
        return BIAS_DENSITY_FILTERED
    if t.startswith("all samples"):
        return BIAS_REPRESENTATIVE
    return BIAS_UNKNOWN


def includes_in_prevalence(bias: str) -> bool:
    return bias not in BIAS_EXCLUDED_FROM_PREVALENCE


def exclusion_reason(bias: str) -> str | None:
    return BIAS_EXCLUDED_FROM_PREVALENCE.get(bias)


# --- evidence classes -----------------------------------------------------

EVIDENCE_SUFFICIENT = "sufficient"
EVIDENCE_LIMITED = "limited"
EVIDENCE_INSUFFICIENT = "insufficient_evidence"
EVIDENCE_DETECTION_ONLY = "detection_only"

#: Classes that must never be rendered on the prevalence colour ramp.
EVIDENCE_OFF_RAMP = (EVIDENCE_INSUFFICIENT, EVIDENCE_DETECTION_ONLY)


# --- survey and patient type normalisation --------------------------------

_SURVEY_TYPE_MAP = {
    "convenience survey": "convenience",
    "cross-sectional prospective survey": "cross_sectional_prospective",
    "demographic and health surveys (dhs)": "dhs",
    "malaria indicator survey": "malaria_indicator_survey",
    "therapeutic efficacy study": "therapeutic_efficacy_study",
    "reactive case detection": "reactive_case_detection",
    "mixed sampling methods": "mixed_methods",
    "case report": "case_report",
}

_PATIENT_TYPE_MAP = {
    "symptomatic": "symptomatic",
    "asymptomatic": "asymptomatic",
    "mixed (asymptomatic, symptomatic, unknown)": "mixed",
}

_NULLISH = {"", "undefined", "not available", "na", "none"}


def normalise_survey_type(value: object) -> str:
    v = _text(value).lower()
    if v in _NULLISH:
        return "unknown"
    return _SURVEY_TYPE_MAP.get(v, "unknown")


def normalise_patient_type(value: object) -> str:
    v = _text(value).lower()
    if v in _NULLISH:
        return "unknown"
    return _PATIENT_TYPE_MAP.get(v, "unknown")


def is_nullish(value: object) -> bool:
    """True for blanks and the dataset's ``undefined`` sentinel."""
    return _text(value).lower() in _NULLISH
