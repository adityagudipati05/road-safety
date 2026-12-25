"""Vulnerable Road User (VRU) conflict scoring and village peak-hour alerts."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Dict, List

import yaml

from engine.utils import as_bool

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


WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def _normalize_day(day: str | None) -> str | None:
    if not day:
        return None
    d = str(day).strip().lower()[:3]
    for canon in WEEKDAYS:
        if canon.lower() == d:
            return canon
    return None


def _window_active_at(w: Dict[str, Any], weekday: str | None, hour: int) -> bool:
    s = int(w["start_hour"])
    e = int(w["end_hour"])
    h = int(hour) % 24
    raw_days = w.get("days")
    norm_days = [_normalize_day(d) for d in raw_days if _normalize_day(d)] if raw_days else None
    day_canon = _normalize_day(weekday)

    if s <= e:
        in_hour = s <= h <= e
        if not in_hour:
            return False
        return True if (not norm_days or not day_canon) else (day_canon in norm_days)

    # Midnight wrap (e.g. start=22, end=4)
    if h >= s:
        return True if (not norm_days or not day_canon) else (day_canon in norm_days)
    if h <= e:
        if not norm_days or not day_canon:
            return True
        prev_day = WEEKDAYS[(WEEKDAYS.index(day_canon) - 1) % 7]
        return prev_day in norm_days
    return False


def evaluate_village_window_advisory(
    weekday: str | None,
    hour: int,
    village_windows: List[Dict[str, Any]] | None = None,
    ss_cfg: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Return active advisory speed = min(active window speeds, village_crossing_cap) + next window info."""
    windows = village_windows if village_windows is not None else load_local_village_windows()
    if ss_cfg is None:
        with open(ROOT / "config" / "safespeed.yaml", "r", encoding="utf-8") as f:
            ss_cfg = yaml.safe_load(f)
    village_cap = int(ss_cfg["adjustments_kmh"]["village_crossing_cap"])
    h = int(hour) % 24
    day_canon = _normalize_day(weekday) or "Mon"

    active = [w for w in windows if _window_active_at(w, day_canon if weekday is not None else None, h)]
    advisory_speed = min([village_cap] + [int(w["suggested_speed_kmh"]) for w in active]) if active else None

    # Find next upcoming window within 7 days (starting from +1h ahead)
    next_win = None
    if windows:
        start_idx = WEEKDAYS.index(day_canon)
        for offset in range(1, 7 * 24 + 1):
            abs_h = h + offset
            cand_h = abs_h % 24
            cand_day = WEEKDAYS[(start_idx + (abs_h // 24)) % 7]
            starting = [
                w
                for w in windows
                if int(w["start_hour"]) == cand_h
                and (not w.get("days") or cand_day in [_normalize_day(d) for d in w["days"] if _normalize_day(d)])
            ]
            if starting:
                best = min(starting, key=lambda x: int(x["suggested_speed_kmh"]))
                next_win = {
                    "label": best.get("label", "Village peak"),
                    "day": cand_day,
                    "start_hour": cand_h,
                    "suggested_speed_kmh": min(village_cap, int(best["suggested_speed_kmh"])),
                    "in_hours": offset,
                }
                break

    return {
        "in_peak": len(active) > 0,
        "advisory_speed_kmh": advisory_speed,
        "village_cap_kmh": village_cap,
        "active_windows": active,
        "next_window": next_win,
        "tag": "Assumed",
    }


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


def evaluate_animal_crossing(
    stretch: Dict[str, Any],
    ss_cfg: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Rule overlay (F4): stray cattle/wildlife corridor night advisory."""
    if not as_bool(stretch.get("animal_crossing_corridor"), False):
        return {"active": False, "animal_type": None, "night_advisory_speed_kmh": None, "tag": "Stated"}
    if ss_cfg is None:
        with open(ROOT / "config" / "safespeed.yaml", "r", encoding="utf-8") as f:
            ss_cfg = yaml.safe_load(f)
    adj = ss_cfg.get("adjustments_kmh", {})
    cap = int(adj.get("animal_crossing_night_cap_kmh", 50))
    posted = stretch.get("posted_speed_limit_kmh")
    adv = min(cap, int(float(posted))) if posted is not None else cap
    animal_type = str(stretch.get("animal_type") or "cattle")
    return {
        "active": True,
        "animal_type": animal_type,
        "night_advisory_speed_kmh": adv,
        "reason": f"Night advisory {adv} km/h due to stated {animal_type} crossing corridor (Assumed cap {cap} km/h).",
        "tag": "Assumed",
    }


def evaluate_bus_stop_audit(stretch: Dict[str, Any]) -> Dict[str, Any]:
    """Rule overlay (F5): informal bus stop and safe pull-off audit."""
    in_lane = as_bool(stretch.get("informal_bus_stop_in_lane"), False)
    on_curve = as_bool(stretch.get("bus_stop_on_curve_or_crest"), False)
    cnt_raw = stretch.get("bus_stop_count")
    cnt = int(cnt_raw) if cnt_raw is not None and not (isinstance(cnt_raw, float) and math.isnan(cnt_raw)) else None
    has_bus_stop = in_lane or on_curve or (cnt is not None and cnt > 0)
    if not has_bus_stop:
        return {
            "active": False,
            "severity": "None",
            "bus_stop_count": cnt,
            "needs_count_input": False,
            "tag": "Stated",
        }
    geom_hazard = on_curve or as_bool(stretch.get("is_curve"), False) or as_bool(stretch.get("blind_crest"), False)
    severity = "High" if (on_curve or (in_lane and geom_hazard)) else "Medium"
    reason = (
        "Bus stop located on curve or blind crest — severe rear-end & pedestrian conflict hazard."
        if severity == "High"
        else "Informal in-lane bus stop stops traffic in carriageway without a pull-off bay."
    )
    return {
        "active": True,
        "severity": severity,
        "informal_in_lane": in_lane,
        "on_curve_or_crest": on_curve,
        "bus_stop_count": cnt,
        "needs_count_input": cnt is None,
        "reason": reason,
        "tag": "Calculated",
    }


def evaluate_gravel_skid(
    stretch: Dict[str, Any],
    ss_cfg: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Rule overlay (F6): two-wheeler skid and loose gravel/agricultural turn-off alert."""
    gravel = as_bool(stretch.get("loose_gravel_or_mud_near_junction"), False)
    agri = as_bool(stretch.get("agricultural_turnoffs"), False)
    if not (gravel or agri):
        return {"active": False, "status": "not_triggered", "tag": "Stated"}
    if ss_cfg is None:
        with open(ROOT / "config" / "safespeed.yaml", "r", encoding="utf-8") as f:
            ss_cfg = yaml.safe_load(f)
    gcfg = ss_cfg.get("two_wheeler_gravel", {})
    thresh = float(gcfg.get("two_wheeler_share_threshold", 0.25))
    ffac = float(gcfg.get("friction_factor", 0.70))
    tw = stretch.get("two_wheeler_share")
    if tw is None or (isinstance(tw, float) and math.isnan(tw)):
        return {
            "active": False,
            "status": "needs_input",
            "missing": ["two_wheeler_share"],
            "reason": "Loose gravel / agricultural turn-offs noted; provide two-wheeler share (%) to assess corner skid threshold.",
            "tag": "Stated",
        }
    tw_val = float(tw)
    if tw_val <= thresh:
        return {
            "active": False,
            "status": "below_threshold",
            "two_wheeler_share": round(tw_val, 3),
            "threshold": thresh,
            "tag": "Calculated",
        }
    from engine.safe_speed import compute_safe_speed_profile

    tw_prof = compute_safe_speed_profile(stretch, mode="dry", vehicle="two_wheeler", night=False, cfg=ss_cfg)
    tw_base_stretch = {**stretch, "loose_gravel_or_mud_near_junction": False, "agricultural_turnoffs": False}
    tw_norm_prof = compute_safe_speed_profile(tw_base_stretch, mode="dry", vehicle="two_wheeler", night=False, cfg=ss_cfg)
    return {
        "active": True,
        "status": "triggered",
        "two_wheeler_share": round(tw_val, 3),
        "threshold": thresh,
        "friction_factor": ffac,
        "two_wheeler_gravel_safe_speed_kmh": tw_prof.get("recommended_safe_speed_kmh"),
        "two_wheeler_normal_safe_speed_kmh": tw_norm_prof.get("recommended_safe_speed_kmh"),
        "reason": f"Loose gravel/agricultural turn-offs + {round(tw_val * 100):.0f}% two-wheelers raises corner skid risk (Assumed friction ×{ffac:.2f}).",
        "tag": "Assumed",
    }


def evaluate_slow_vehicle_conspicuity(
    stretch: Dict[str, Any],
    fixes_res: Dict[str, Any],
    app_cfg: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Rule overlay (F7): slow-vehicle conspicuity kit summary (vehicle-side fix, not road asphalt)."""
    if app_cfg is None:
        with open(APP_CFG_PATH, "r", encoding="utf-8") as f:
            app_cfg = yaml.safe_load(f)
    scfg = app_cfg.get("slow_vehicle_conspicuity", {})
    min_slow = float(scfg.get("min_slow_vehicle_share", 0.08))
    min_night = float(scfg.get("min_night_share", 0.25))

    slow_raw = stretch.get("slow_vehicle_share")
    tot_raw = stretch.get("crashes_total")
    night_raw = stretch.get("night_crashes")
    slow_v = float(slow_raw) if slow_raw is not None and not (isinstance(slow_raw, float) and math.isnan(slow_raw)) else None
    night_sh = (
        round(float(night_raw) / max(float(tot_raw), 1.0), 3)
        if tot_raw is not None and night_raw is not None and float(tot_raw) > 0
        else None
    )
    vs_fixes = [f for f in (fixes_res.get("vehicle_side_fixes") or []) if f.get("id") == "slow_vehicle_conspicuity_drive"]
    if not vs_fixes:
        return {
            "active": False,
            "slow_vehicle_share": slow_v,
            "night_share": night_sh,
            "thresholds": {"slow_vehicle_share": min_slow, "night_share": min_night},
            "tag": "Calculated",
        }
    fix_item = vs_fixes[0]
    return {
        "active": True,
        "label": fix_item.get("vehicle_side_label", "vehicle-side fix, not road asphalt"),
        "slow_vehicle_share": slow_v,
        "night_share": night_sh,
        "village_count": fix_item.get("village_count"),
        "cost_inr": fix_item.get("cost_inr"),
        "cost_status": fix_item.get("cost_status", "ok"),
        "needs_input_field": fix_item.get("needs_input_field"),
        "expected_fs_avoided_yr": fix_item.get("expected_fs_avoided_yr"),
        "reason": fix_item.get("reason"),
        "tag": "Suggested",
    }
