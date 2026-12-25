"""Safe speed physics & IRC-inspired rule engine for curves and straights."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Dict

import yaml

from engine.utils import as_bool, as_float, is_missing

ROOT = Path(__file__).resolve().parent.parent
CFG_PATH = ROOT / "config" / "safespeed.yaml"
SIM_CFG_PATH = ROOT / "config" / "sim.yaml"


_SAFESPEED_CFG_CACHE: Dict[str, Any] | None = None
_SIM_CFG_CACHE: Dict[str, Any] | None = None


def load_safespeed_config() -> Dict[str, Any]:
    global _SAFESPEED_CFG_CACHE
    if _SAFESPEED_CFG_CACHE is None:
        with open(CFG_PATH, "r", encoding="utf-8") as f:
            _SAFESPEED_CFG_CACHE = yaml.safe_load(f)
    return _SAFESPEED_CFG_CACHE


def load_sim_config() -> Dict[str, Any]:
    global _SIM_CFG_CACHE
    if _SIM_CFG_CACHE is None and SIM_CFG_PATH.exists():
        with open(SIM_CFG_PATH, "r", encoding="utf-8") as f:
            _SIM_CFG_CACHE = yaml.safe_load(f)
    return _SIM_CFG_CACHE or {}


def _floor_to_5(val: float) -> int:
    return int(math.floor(val / 5.0) * 5)


def compute_curve_safe_speed_raw(radius_m: float, superelevation_pct: float, side_friction: float) -> float:
    """Exact formula V_safe = sqrt(127 * R * (e + f)) in km/h."""
    r = max(float(radius_m), 15.0)
    e = max(0.0, min(float(superelevation_pct), 10.0)) / 100.0
    f = max(0.05, float(side_friction))
    return math.sqrt(127.0 * r * (e + f))


def compute_safe_speed_profile(
    stretch: Dict[str, Any],
    mode: str = "dry",
    vehicle: str = "car",
    night: bool = False,
    cfg: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Compute safe speeds, violations, and tagged parameters for a stretch."""
    cfg = cfg or load_safespeed_config()
    mode_norm = "wet" if mode in ("monsoon", "wet", "rain") else "dry"
    sim_cfg = load_sim_config()
    if vehicle == "tractor":
        phys = sim_cfg.get("physics", {})
        veh_cfg = {
            "label": "Tractor / Slow Vehicle",
            "friction_multiplier": float(phys.get("tractor_friction_multiplier", 0.85)),
            "decel_multiplier": float(phys.get("tractor_decel_multiplier", 0.72)),
            "speed_cap_kmh": int(phys.get("tractor_speed_cap_kmh", 35)),
            "rollover_risk_note": "Slow agricultural vehicle; high overtaking conflict on narrow roads",
        }
    else:
        veh_cfg = cfg["vehicles"].get(vehicle, cfg["vehicles"]["car"])

    if is_missing(stretch.get("posted_speed_limit_kmh")):
        return {"status": "needs_input", "missing": ["posted_speed_limit_kmh"]}

    posted = float(stretch["posted_speed_limit_kmh"])
    radius_raw = stretch.get("min_curve_radius_m")
    is_curve_raw = stretch.get("is_curve")

    if is_missing(radius_raw) and is_missing(is_curve_raw):
        return {"status": "needs_input", "missing": ["min_curve_radius_m or is_curve"]}

    is_curve = as_bool(is_curve_raw, False)
    if not is_missing(radius_raw):
        radius_val = float(radius_raw)
        if radius_val < float(cfg["curve_radius_threshold_m"]):
            is_curve = True
    elif is_curve:
        return {"status": "needs_input", "missing": ["min_curve_radius_m"]}
    else:
        radius_val = 2000.0

    e_pct = stretch.get("superelevation_pct")
    e_val = float(e_pct) if not is_missing(e_pct) else (5.0 if is_curve else 2.5)
    grad = stretch.get("max_gradient_pct")
    grad_val = float(grad) if not is_missing(grad) else 1.5
    village = as_bool(stretch.get("village_crossing"), False)

    base_f = float(cfg["friction"][mode_norm])
    veh_f = base_f * float(veh_cfg["friction_multiplier"])

    gravel_cfg = cfg.get("two_wheeler_gravel") or {}
    tw_thresh = float(gravel_cfg.get("two_wheeler_share_threshold", 0.25))
    tw_share_val = float(stretch.get("two_wheeler_share") or 0.0) if not is_missing(stretch.get("two_wheeler_share")) else None
    gravel_trigger = as_bool(stretch.get("loose_gravel_or_mud_near_junction"), False) or as_bool(
        stretch.get("agricultural_turnoffs"), False
    )
    gravel_tw_active = bool(
        vehicle == "two_wheeler" and gravel_trigger and tw_share_val is not None and tw_share_val > tw_thresh
    )
    if gravel_tw_active:
        veh_f = veh_f * float(gravel_cfg.get("friction_factor", 0.70))

    adj = cfg["adjustments_kmh"]
    night_penalty = int(adj["night_visibility_penalty"]) if night else 0
    min_speed = int(adj["min_safe_speed_kmh"])
    veh_cap = int(veh_cfg["speed_cap_kmh"])

    # Straight/segment safe speed
    straight_v = min(posted, float(veh_cap))
    if mode_norm == "wet":
        straight_v -= float(adj["rain_straight_penalty"])
    if grad_val >= float(adj["steep_gradient_threshold_pct"]):
        straight_v -= float(adj["steep_gradient_penalty"])
    if village:
        straight_v = min(straight_v, float(adj["village_crossing_cap"]))
    straight_v -= night_penalty
    straight_safe_kmh = max(min_speed, _floor_to_5(straight_v))

    # Curve safe speed (dry car reference + scenario/vehicle)
    dry_curve_raw = compute_curve_safe_speed_raw(radius_val, e_val, float(cfg["friction"]["dry"]))
    scen_curve_raw = compute_curve_safe_speed_raw(radius_val, e_val, veh_f)
    curve_v = min(scen_curve_raw, float(veh_cap)) - night_penalty
    if grad_val >= float(adj["steep_gradient_threshold_pct"]):
        curve_v -= 5.0
    curve_safe_kmh = max(min_speed, _floor_to_5(curve_v))

    active_safe_kmh = min(straight_safe_kmh, curve_safe_kmh) if is_curve else straight_safe_kmh
    violation = bool(is_curve and posted > curve_safe_kmh)
    exceedance_kmh = max(0.0, round(posted - curve_safe_kmh, 1)) if is_curve else 0.0

    animal_active = bool(night and as_bool(stretch.get("animal_crossing_corridor"), False))
    animal_cap = int(adj.get("animal_crossing_night_cap_kmh", 50))
    animal_night_advisory_kmh = min(active_safe_kmh, animal_cap) if animal_active else None

    # Compare dry car formula to dataset safe_speed_dry_kmh if present
    ds_safe = stretch.get("safe_speed_dry_kmh")
    ds_safe_val = float(ds_safe) if (ds_safe is not None and not (isinstance(ds_safe, float) and math.isnan(ds_safe))) else None

    return {
        "mode": mode_norm,
        "vehicle": vehicle,
        "vehicle_label": veh_cfg["label"],
        "night": night,
        "is_curve": is_curve,
        "posted_speed_limit_kmh": int(round(posted)),
        "curve_radius_m": round(radius_val, 1),
        "superelevation_pct": round(e_val, 1),
        "side_friction_used": round(veh_f, 3),
        "curve_safe_speed_dry_raw_kmh": round(dry_curve_raw, 1),
        "dataset_safe_speed_dry_kmh": round(ds_safe_val, 1) if ds_safe_val is not None else None,
        "curve_safe_speed_kmh": curve_safe_kmh,
        "straight_safe_speed_kmh": straight_safe_kmh,
        "recommended_safe_speed_kmh": active_safe_kmh,
        "safe_speed_violation": violation,
        "exceedance_kmh": exceedance_kmh,
        "gravel_two_wheeler_active": gravel_tw_active,
        "animal_crossing_active": animal_active,
        "animal_night_advisory_kmh": animal_night_advisory_kmh,
        "rollover_risk_note": veh_cfg["rollover_risk_note"],
        "tags": {
            "posted_speed_limit_kmh": "Measured",
            "curve_radius_m": "Measured" if stretch.get("min_curve_radius_m") is not None else "Assumed",
            "superelevation_pct": "Assumed",
            "side_friction_used": "Assumed",
            "recommended_safe_speed_kmh": "Calculated" if (mode_norm == "dry" and vehicle == "car" and not night and is_curve) else "Assumed",
        },
    }


def compute_safe_speed_matrix(
    stretch: Dict[str, Any],
    hfst_applied: bool = False,
    fog_dust: bool = False,
    village_peak_active: bool = False,
    village_suggested_cap_kmh: int | None = None,
) -> Dict[str, Dict[str, int]]:
    """Compute the full vehicle x condition safe-speed matrix (single engine truth for UI & Sim)."""
    cfg = load_safespeed_config()
    sim_cfg = load_sim_config()
    fog_pen = int(sim_cfg.get("fog_dust", {}).get("fog_speed_penalty_kmh", 15))
    min_speed = int(cfg["adjustments_kmh"]["min_safe_speed_kmh"])

    eff_stretch = dict(stretch)
    if hfst_applied:
        # Deep copy adjusted cfg when HFST adds wet friction
        import copy

        adj_cfg = copy.deepcopy(cfg)
        bonus = float(sim_cfg.get("physics", {}).get("hfst_wet_friction_bonus", 0.04))
        adj_cfg["friction"]["wet"] = round(float(adj_cfg["friction"]["wet"]) + bonus, 3)
    else:
        adj_cfg = cfg

    matrix: Dict[str, Dict[str, int]] = {}
    for veh in ("car", "truck", "two_wheeler", "tractor"):
        dry_day = compute_safe_speed_profile(eff_stretch, mode="dry", vehicle=veh, night=False, cfg=adj_cfg)
        dry_night = compute_safe_speed_profile(eff_stretch, mode="dry", vehicle=veh, night=True, cfg=adj_cfg)
        wet_day = compute_safe_speed_profile(eff_stretch, mode="monsoon", vehicle=veh, night=False, cfg=adj_cfg)
        wet_night = compute_safe_speed_profile(eff_stretch, mode="monsoon", vehicle=veh, night=True, cfg=adj_cfg)

        if dry_day.get("status") == "needs_input":
            return {}

        dd_v = int(dry_day["recommended_safe_speed_kmh"])
        dn_v = int(dry_night["recommended_safe_speed_kmh"])
        wd_v = int(wet_day["recommended_safe_speed_kmh"])
        wn_v = int(wet_night["recommended_safe_speed_kmh"])

        fog_v = max(min_speed, _floor_to_5(dd_v - fog_pen))
        dust_pen = int(sim_cfg.get("fog_dust", {}).get("dust_speed_penalty_kmh", 10))
        dust_v = max(min_speed, _floor_to_5(dd_v - dust_pen))

        if village_peak_active and village_suggested_cap_kmh is not None:
            cap = int(village_suggested_cap_kmh)
            dd_v = min(dd_v, cap)
            dn_v = min(dn_v, max(min_speed, cap - 5))
            wd_v = min(wd_v, max(min_speed, cap - 5))
            wn_v = min(wn_v, max(min_speed, cap - 5))
            fog_v = min(fog_v, max(min_speed, cap - 5))
            dust_v = min(dust_v, max(min_speed, cap - 5))

        if not fog_dust:
            # Keep fog cell populated so switching Weather=Fog works seamlessly
            pass

        matrix[veh] = {
            "dry_day": dd_v,
            "dry_night": dn_v,
            "wet_day": wd_v,
            "wet_night": wn_v,
            "fog": fog_v,
            "dust": dust_v,
        }
    return matrix
