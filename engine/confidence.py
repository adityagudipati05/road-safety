"""Confidence assessment for each stretch's risk score and recommendation."""

from __future__ import annotations

import math
from typing import Any, Dict, List

MISSING_CHECK_COLS = [
    "shoulder_width_m",
    "v85_speed_kmh",
    "min_curve_radius_m",
    "is_curve",
    "superelevation_pct",
    "max_gradient_pct",
    "aadt",
    "heavy_vehicle_share",
    "two_wheeler_share",
    "slow_vehicle_share",
]


def compute_confidence(
    stretch: Dict[str, Any],
    prob_hybrid: float,
    prob_xgb: float | None = None,
    history_years_available: int = 3,
) -> Dict[str, Any]:
    """Classify recommendation confidence (High/Medium/Low) with explicit rationale."""
    missing_count = 0
    for col in MISSING_CHECK_COLS:
        val = stretch.get(col)
        if val is None or (isinstance(val, float) and math.isnan(val)):
            missing_count += 1
    imputed_share = missing_count / float(len(MISSING_CHECK_COLS))

    disagreement = abs(float(prob_hybrid) - float(prob_xgb)) if prob_xgb is not None else 0.0

    reasons: List[str] = []
    score = 100

    if history_years_available < 3:
        score -= 25
        reasons.append(f"Only {history_years_available} prior history years")
    else:
        reasons.append("Full 3-year prior crash history available")

    if imputed_share >= 0.30:
        score -= 35
        reasons.append(f"{missing_count}/{len(MISSING_CHECK_COLS)} roadway inputs imputed")
    elif imputed_share > 0.0:
        score -= 15
        reasons.append(f"{missing_count}/{len(MISSING_CHECK_COLS)} roadway inputs imputed")
    else:
        reasons.append("All core roadway fields measured")

    if disagreement >= 0.15:
        score -= 25
        reasons.append(f"Model disagreement Δp={disagreement:.2f} between Hybrid and XGBoost")
    elif disagreement >= 0.08:
        score -= 10
        reasons.append(f"Moderate model spread Δp={disagreement:.2f}")
    else:
        reasons.append(f"Hybrid and XGBoost agree closely (Δp={disagreement:.2f})")

    reasons.append("Treatment effect sizes are Assumed (config/fixes.yaml), not measured")

    label = "High" if score >= 75 else ("Medium" if score >= 50 else "Low")
    return {
        "label": label,
        "score": max(0, min(100, score)),
        "history_years": history_years_available,
        "imputed_fields": missing_count,
        "imputed_share": round(imputed_share, 2),
        "model_disagreement": round(disagreement, 4),
        "reasons": reasons,
        "tag": "Calculated",
    }
