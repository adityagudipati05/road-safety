"""Vulnerable Road User (VRU) conflict scoring and village peak-hour alerts."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Dict, List

import yaml

ROOT = Path(__file__).resolve().parent.parent
APP_CFG_PATH = ROOT / "config" / "app.yaml"
LOCAL_OVERRIDES_PATH = ROOT / "config" / "local_overrides.json"


_VRU_WEIGHTS_CACHE: Dict[str, float] | None = None


def _get_vru_weights() -> Dict[str, float]:
    global _VRU_WEIGHTS_CACHE
    if _VRU_WEIGHTS_CACHE is None:
        with open(APP_CFG_PATH, "r", encoding="utf-8") as f:
            _VRU_WEIGHTS_CACHE = yaml.safe_load(f)["vru_weights"]
    return _VRU_WEIGHTS_CACHE


def load_local_village_windows() -> List[Dict[str, Any]]:
    if LOCAL_OVERRIDES_PATH.exists():
        try:
            data = json.loads(LOCAL_OVERRIDES_PATH.read_text(encoding="utf-8"))
            if "village_peak_windows" in data:
                return data["village_peak_windows"]
        except Exception:
            pass
    with open(APP_CFG_PATH, "r", encoding="utf-8") as f:
        return yaml.safe_load(f).get("village_peak_windows", [])


def compute_vru_score(
    stretch: Dict[str, Any],
    weights: Dict[str, float] | None = None,
    village_windows: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    """Score VRU conflict risk (0-100) prioritizing unpaved shoulders and unlit village crossings."""
    if weights is None:
        weights = _get_vru_weights()

    def _num(key: str, default: float) -> float:
        v = stretch.get(key)
        if v is None or (isinstance(v, float) and math.isnan(v)):
            return default
        return float(v)

    twov = min(_num("two_wheeler_share", 0.35), 0.8) / 0.8
    ped_c = min(_num("pedestrian_crashes", 0.0), 3.0) / 3.0
    village = 1.0 if _num("village_crossing", 0.0) >= 0.5 else 0.0
    school = 1.0 if _num("school_or_market_nearby", 0.0) >= 0.5 else 0.0
    unlit = 1.0 if _num("street_lit", 0.0) < 0.5 else 0.0
    unpaved = 1.0 if _num("shoulder_paved", 0.0) < 0.5 else 0.0
    slow = min(_num("slow_vehicle_share", 0.06), 0.25) / 0.25
    jct_dens = min(_num("junction_count", 1.0) / max(_num("length_km", 1.0), 0.5), 4.0) / 4.0
    speed_fac = min(max(_num("posted_speed_limit_kmh", 60.0) - 30.0, 0.0) / 70.0, 1.0)

    raw_score = (
        weights["two_wheeler_share"] * twov
        + weights["pedestrian_crash_rate"] * ped_c
        + weights["village_crossing"] * village
        + weights["school_or_market_nearby"] * school
        + weights["unlit"] * (unlit * (0.5 + 0.5 * village))
        + weights["unpaved_shoulder"] * (unpaved * (0.5 + 0.5 * village))
        + weights["slow_vehicle_share"] * slow
        + weights["junction_density"] * jct_dens
        + weights["speed_factor"] * speed_fac
    )
    vru_score = int(round(max(0.0, min(100.0, raw_score))))
    tier = "High" if vru_score >= 65 else ("Medium" if vru_score >= 40 else "Low")

    windows = (village_windows if village_windows is not None else load_local_village_windows()) if (village or school) else []

    return {
        "vru_score": vru_score,
        "vru_tier": tier,
        "village_crossing": bool(village),
        "school_or_market_nearby": bool(school),
        "unlit_village": bool(village and unlit),
        "unpaved_shoulder_village": bool(village and unpaved),
        "village_peak_windows": windows,
        "tag": "Calculated",
    }
