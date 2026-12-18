"""IRC:64 carriageway capacity tiers and mixed-traffic friction scoring."""

from __future__ import annotations

import math
from typing import Any, Dict


IRC64_LABELS = {
    "single": "Single Lane (3.75 m)",
    "intermediate": "Intermediate Lane (5.5 m)",
    "two_lane": "Two Lane (7.0 m)",
    "four_lane_divided": "Four Lane Divided (14.0 m)",
}


def evaluate_irc64_friction(stretch: Dict[str, Any]) -> Dict[str, Any]:
    """Compute IRC:64 mixed-traffic friction index and narrow-tarmac conflict warning."""
    def _num(key: str, default: float) -> float:
        v = stretch.get(key)
        if v is None or (isinstance(v, float) and math.isnan(v)):
            return default
        return float(v)

    lane_cfg = str(stretch.get("lane_config") or "two_lane")
    width_m = _num("carriageway_width_m", 7.0)
    heavy = _num("heavy_vehicle_share", 0.18)
    twov = _num("two_wheeler_share", 0.38)
    slow = _num("slow_vehicle_share", 0.06)

    width_factor = max(width_m / 3.75, 1.0)
    friction_index = round((heavy + twov + 2.0 * slow) / width_factor, 3)

    narrow_tractor_truck_flag = (width_m <= 5.5) and (slow >= 0.05 or heavy >= 0.15)
    note = (
        "Narrow tarmac with tractors + heavy trucks: high overtaking & edge-drop conflict"
        if narrow_tractor_truck_flag
        else "Traffic mix aligned with carriageway tier"
    )

    return {
        "lane_config": lane_cfg,
        "irc64_tier_label": IRC64_LABELS.get(lane_cfg, lane_cfg),
        "carriageway_width_m": round(width_m, 2),
        "friction_index": friction_index,
        "narrow_tarmac_conflict": narrow_tractor_truck_flag,
        "note": note,
        "tag": "Calculated",
    }
