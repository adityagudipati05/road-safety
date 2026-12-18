"""Physical bounds validator for twin parameters and optional LLM-proposed edits."""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple
from pydantic import BaseModel, Field, ValidationError

BOUNDS: Dict[str, Tuple[float, float]] = {
    "min_curve_radius_m": (15.0, 10000.0),
    "superelevation_pct": (0.0, 10.0),
    "max_gradient_pct": (0.0, 15.0),
    "carriageway_width_m": (2.5, 14.0),
    "shoulder_width_m": (0.0, 4.0),
    "posted_speed_limit_kmh": (20.0, 120.0),
    "v85_speed_kmh": (20.0, 130.0),
    "length_km": (0.1, 50.0),
    "aadt": (50.0, 150000.0),
    "annual_rainfall_mm": (50.0, 6000.0),
}


class LLMProposedParams(BaseModel):
    """Strict schema for any LLM-proposed parameter edits before touching the twin."""

    posted_speed_limit_kmh: Optional[float] = Field(None, ge=20.0, le=120.0)
    superelevation_pct: Optional[float] = Field(None, ge=0.0, le=10.0)
    shoulder_width_m: Optional[float] = Field(None, ge=0.0, le=4.0)
    street_lit: Optional[int] = Field(None, ge=0, le=1)
    shoulder_paved: Optional[int] = Field(None, ge=0, le=1)
    has_solar_studs: Optional[int] = Field(None, ge=0, le=1)
    has_chevrons: Optional[int] = Field(None, ge=0, le=1)
    has_rumble_strips: Optional[int] = Field(None, ge=0, le=1)
    has_speed_signs: Optional[int] = Field(None, ge=0, le=1)


def validate_and_clamp_twin_params(params: Dict[str, Any]) -> Tuple[Dict[str, Any], List[str]]:
    """Clamp out-of-bounds physical values and return sanitized dict + warning log."""
    cleaned = {
        k: (None if isinstance(v, float) and v != v else v)
        for k, v in params.items()
    }
    warnings: List[str] = []

    for key, (lo, hi) in BOUNDS.items():
        if key in cleaned and cleaned[key] is not None:
            try:
                val = float(cleaned[key])
            except (TypeError, ValueError):
                warnings.append(f"{key}: non-numeric value '{cleaned[key]}' reset to {lo}")
                cleaned[key] = lo
                continue
            if val != val:  # NaN
                continue
            if val < lo:
                warnings.append(f"{key}: {val} clamped to min {lo}")
                cleaned[key] = lo
            elif val > hi:
                warnings.append(f"{key}: {val} clamped to max {hi}")
                cleaned[key] = hi

    # Validate non-negative costs if present
    for cost_key in ("cost_inr", "total_cost_inr", "unit_cost_inr"):
        if cost_key in cleaned and cleaned[cost_key] is not None:
            val = float(cleaned[cost_key])
            if val < 0:
                warnings.append(f"{cost_key}: negative cost {val} clamped to 0")
                cleaned[cost_key] = 0.0

    return cleaned, warnings


def validate_llm_proposal(payload: Dict[str, Any]) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Validate optional LLM parameter JSON; reject cleanly with visible note if invalid."""
    try:
        parsed = LLMProposedParams(**payload)
        return parsed.model_dump(exclude_none=True), None
    except ValidationError as exc:
        return None, f"Rejected by validator: {exc.errors()[0]['msg']}"
