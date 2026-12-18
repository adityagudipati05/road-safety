"""Confidence assessment extended with variant, imputation interval, OOD, and model agreement (§4.4)."""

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
    variant_used: str = "full",
    imputed_count: int | None = None,
    total_model_fields: int = 16,
    interval_width: float = 0.0,
    ood_flags: List[str] | None = None,
) -> Dict[str, Any]:
    """Classify recommendation confidence (High/Medium/Low) with explicit reasons."""
    if imputed_count is not None:
        missing_count = imputed_count
        imputed_share = missing_count / float(max(total_model_fields, 1))
    else:
        missing_count = 0
        for col in MISSING_CHECK_COLS:
            val = stretch.get(col)
            if val is None or (isinstance(val, float) and math.isnan(val)):
                missing_count += 1
        imputed_share = missing_count / float(len(MISSING_CHECK_COLS))

    disagreement = abs(float(prob_hybrid) - float(prob_xgb)) if prob_xgb is not None else 0.0
    ood_list = ood_flags or []

    reasons: List[str] = []
    score = 100

    if ood_list:
        score = min(score, 40)
        reasons.append(f"Out-of-distribution alert ({len(ood_list)} flag(s)): {ood_list[0]}")

    if variant_used == "struct":
        score -= 20
        reasons.append("Cold-start structural model (M-struct, no crash history)")
    elif variant_used == "counts":
        score -= 10
        reasons.append("Partial-history model (M-counts, no time/weather crash breakdown)")
    else:
        reasons.append("Full-history model (M-full)")

    if history_years_available == 0 and variant_used == "struct":
        pass
    elif history_years_available < 3:
        score -= 15
        reasons.append(f"Only {history_years_available} prior history year(s)")

    if imputed_share >= 0.40:
        score -= 25
        reasons.append(f"{missing_count} inputs imputed from nearest training stretches")
    elif imputed_share > 0.0:
        score -= 10
        reasons.append(f"{missing_count} input(s) imputed from training neighbours")
    else:
        reasons.append("All core roadway fields stated")

    if interval_width >= 0.25:
        score -= 20
        reasons.append(f"Wide uncertainty interval (p90-p10 = {interval_width:.2f})")
    elif interval_width >= 0.12:
        score -= 10
        reasons.append(f"Moderate uncertainty interval (p90-p10 = {interval_width:.2f})")

    if disagreement >= 0.15:
        score -= 20
        reasons.append(f"Model spread Δp={disagreement:.2f} between champion and hybrid")
    elif disagreement >= 0.08:
        score -= 8
        reasons.append(f"Moderate model spread Δp={disagreement:.2f}")

    reasons.append("Treatment effect sizes are Assumed (config/fixes.yaml)")

    label = "Low" if ood_list or score < 50 else ("Medium" if score < 75 else "High")
    return {
        "label": label,
        "level": label,
        "score": max(0, min(100, score)),
        "variant_used": variant_used,
        "imputed_fields": missing_count,
        "imputed_share": round(imputed_share, 2),
        "interval_width": round(interval_width, 4),
        "model_disagreement": round(disagreement, 4),
        "ood_flags": ood_list,
        "reasons": reasons,
        "tag": "Calculated",
    }
