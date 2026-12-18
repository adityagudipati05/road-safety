"""Night-visibility stud planner & stopping-distance vs headlight range calculator."""

from __future__ import annotations

import math
from typing import Any, Dict

from engine.safe_speed import load_safespeed_config
from engine.utils import as_bool, as_float


def compute_stud_plan(
    stretch: Dict[str, Any],
    mode: str = "dry",
    vehicle: str = "car",
    cfg: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Plan IRC:35-style stud spacing (18 m straight / 6 m curve), count, cost, and headlight stopping bar."""
    cfg = cfg or load_safespeed_config()
    sp = cfg["stud_planner"]
    mode_norm = "wet" if mode in ("monsoon", "wet", "rain") else "dry"

    length_km = as_float(stretch.get("length_km"), 1.0)
    length_m = max(100.0, length_km * 1000.0)
    radius = stretch.get("min_curve_radius_m")
    is_curve = as_bool(stretch.get("is_curve"), False)
    if radius is not None and not (isinstance(radius, float) and math.isnan(radius)):
        if float(radius) < float(cfg["curve_radius_threshold_m"]):
            is_curve = True

    lane_cfg = str(stretch.get("lane_config") or "two_lane")
    lines = int(sp["lines_by_lane_config"].get(lane_cfg, 3))
    spacing_m = int(sp["curve_spacing_m"] if is_curve else sp["straight_spacing_m"])

    # Fencepost spacing count: 1000 m two-lane straight -> 3 * (55 + 1) = 168; curve -> 3 * (166 + 1) = 501
    studs_per_line = int(length_m // spacing_m) + 1
    stud_count = lines * studs_per_line

    refl_unit = float(sp["reflective_unit_cost_inr"])
    solar_unit = float(sp["solar_unit_cost_inr"])
    inst_pct = float(sp["installation_pct"])

    reflective_material_inr = int(round(stud_count * refl_unit))
    solar_material_inr = int(round(stud_count * solar_unit))
    reflective_total_inr = int(round(reflective_material_inr * (1.0 + inst_pct)))
    solar_total_inr = int(round(solar_material_inr * (1.0 + inst_pct)))

    # Fog/dust upgrade recommendation
    fog_corridor = bool(int(stretch.get("fog_dust_corridor") or 0))
    recommended_stud_type = "solar" if (fog_corridor or is_curve or not bool(int(stretch.get("street_lit") or 0))) else "reflective"

    # Stopping-distance vs headlight range per vehicle
    speed_kmh = float(stretch.get("v85_speed_kmh") or stretch.get("posted_speed_limit_kmh") or 60.0)
    if math.isnan(speed_kmh):
        speed_kmh = float(stretch.get("posted_speed_limit_kmh") or 60.0)
    v_ms = speed_kmh / 3.6
    unlit = not bool(int(stretch.get("street_lit") or 0))
    tr = float(cfg["reaction_time_s"]["night_unlit" if unlit else "day_or_lit"])

    vis_cfg = cfg["headlight_visibility_m"]
    headlight_m = float(vis_cfg["low_beam_rain"] if mode_norm == "wet" else vis_cfg["low_beam_dry"])
    stud_extended_m = float(vis_cfg["stud_guidance_extension_m"])

    # Longitudinal braking friction (~0.35 dry, ~0.22 wet, scaled by vehicle decel_multiplier)
    long_f_base = 0.22 if mode_norm == "wet" else 0.35
    stopping_by_vehicle = {}
    for v_key, v_cfg in cfg["vehicles"].items():
        eff_f = long_f_base * float(v_cfg["decel_multiplier"])
        d_react = v_ms * tr
        d_brake = (v_ms * v_ms) / (2.0 * 9.81 * eff_f)
        d_stop = round(d_react + d_brake, 1)
        stopping_by_vehicle[v_key] = {
            "label": v_cfg["label"],
            "stopping_distance_m": d_stop,
            "reaction_m": round(d_react, 1),
            "braking_m": round(d_brake, 1),
            "can_stop_within_headlight": d_stop <= headlight_m,
            "margin_headlight_m": round(headlight_m - d_stop, 1),
            "can_stop_with_studs": d_stop <= stud_extended_m,
            "margin_with_studs_m": round(stud_extended_m - d_stop, 1),
        }

    # Night priority = night crash risk / stud cost (per lakh INR)
    night_crashes = float(stretch.get("night_crashes") or 0.0)
    risk_prob = float(stretch.get("risk_prob") or 0.2)
    night_risk_proxy = max(night_crashes, 0.25) * (0.5 + risk_prob)
    night_priority = round(night_risk_proxy / max(solar_total_inr / 100000.0, 0.1), 3)

    return {
        "is_curve": is_curve,
        "lane_config": lane_cfg,
        "length_m": int(round(length_m)),
        "spacing_m": spacing_m,
        "lines": lines,
        "stud_count": stud_count,
        "recommended_stud_type": recommended_stud_type,
        "reflective_unit_cost_inr": int(refl_unit),
        "solar_unit_cost_inr": int(solar_unit),
        "installation_pct": inst_pct,
        "reflective_material_cost_inr": reflective_material_inr,
        "solar_material_cost_inr": solar_material_inr,
        "reflective_total_cost_inr": reflective_total_inr,
        "solar_total_cost_inr": solar_total_inr,
        "speed_assumed_kmh": int(round(speed_kmh)),
        "headlight_visibility_m": headlight_m,
        "stud_extended_visibility_m": stud_extended_m,
        "stopping_by_vehicle": stopping_by_vehicle,
        "selected_vehicle": stopping_by_vehicle.get(vehicle, stopping_by_vehicle["car"]),
        "night_priority_score": night_priority,
        "tags": {
            "spacing_m": "Assumed",
            "stud_count": "Calculated",
            "reflective_total_cost_inr": "Assumed",
            "solar_total_cost_inr": "Assumed",
            "headlight_visibility_m": "Assumed",
            "stopping_distance_m": "Calculated",
        },
    }
