"""Glare & Blind-Crest night hazard detector."""

from __future__ import annotations

from typing import Any, Dict, List


def evaluate_glare_blindcrest(stretch: Dict[str, Any]) -> Dict[str, Any]:
    """Flag undivided blind-crest stretches with elevated night crash exposure."""
    blind_crest = bool(int(stretch.get("blind_crest") or 0))
    lane_cfg = str(stretch.get("lane_config") or "two_lane")
    undivided = lane_cfg != "four_lane_divided"
    crashes_total = max(float(stretch.get("crashes_total") or 0.0), 1.0)
    night_crashes = float(stretch.get("night_crashes") or 0.0)
    night_share = night_crashes / crashes_total
    unlit = not bool(int(stretch.get("street_lit") or 0))

    flagged = blind_crest and undivided and (night_crashes >= 1 or night_share >= 0.25 or unlit)
    prescriptions: List[str] = []
    if flagged:
        prescriptions.append("Raised edge delineators along crest vertical curve")
        prescriptions.append("Staggered solar stud placement across high-beam blind zone")
        if lane_cfg in ("two_lane", "intermediate"):
            prescriptions.append("Anti-glare median screens (only where raised median is feasible)")

    return {
        "flagged": flagged,
        "blind_crest": blind_crest,
        "undivided": undivided,
        "night_share": round(night_share, 3),
        "prescriptions": prescriptions,
        "tag": "Suggested" if flagged else "Measured",
    }
