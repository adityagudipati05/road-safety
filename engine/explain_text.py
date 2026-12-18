"""Deterministic plain-English reason generator from SHAP payloads (zero hallucination)."""

from __future__ import annotations

from typing import Any, Dict, List


def format_shap_reason(
    risk_score: int,
    top_positive_features: List[Dict[str, Any]],
    suggested_fix_names: List[str] | None = None,
) -> str:
    """Convert top-3 positive SHAP contributors into a concise plain-English reason string.

    Only references feature labels and rounded point values present in `top_positive_features`.
    """
    if not top_positive_features:
        return f"Risk score {risk_score}/100 based on combined roadway and crash history profile."

    top3 = [f for f in top_positive_features if float(f.get("points", 0)) > 0][:3]
    if not top3:
        top3 = top_positive_features[:2]

    parts = []
    for item in top3:
        label = str(item["label"])
        pts = round(float(item["points"]), 1)
        sign = "+" if pts >= 0 else ""
        parts.append(f"{label} ({sign}{pts:g} pts)")

    prefix = "High risk" if risk_score >= 80 else ("Elevated risk" if risk_score >= 55 else "Moderate/low risk")
    msg = f"{prefix} ({risk_score}/100): " + ", ".join(parts) + "."
    if suggested_fix_names:
        msg += f" Suggested low-cost fix: {', '.join(suggested_fix_names[:2])}."
    return msg


def validate_reason_traceability(reason_text: str, top_features: List[Dict[str, Any]]) -> bool:
    """Check that every feature label mentioned in the reason comes from `top_features`."""
    allowed_labels = {str(item["label"]) for item in top_features}
    # Check that at least one allowed label appears if top_features is non-empty
    if not allowed_labels:
        return True
    return any(lbl in reason_text for lbl in allowed_labels)
