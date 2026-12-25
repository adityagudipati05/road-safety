"""Safe Deceleration & Speed-Step Interval Engine ('Curve Trap Detector')."""

from __future__ import annotations

import math
from typing import Any, Dict, List

from engine.safe_speed import load_safespeed_config


def compute_decel_distance_m(
    v1_kmh: float,
    v2_kmh: float,
    decel_mps2: float,
    reaction_time_s: float,
) -> Dict[str, float]:
    """d_decel = (v1^2 - v2^2)/(2a) + v1*t_r with km/h -> m/s."""
    v1 = max(float(v1_kmh), 0.0) / 3.6
    v2 = max(min(float(v2_kmh), float(v1_kmh)), 0.0) / 3.6
    a = max(float(decel_mps2), 0.2)
    tr = max(float(reaction_time_s), 0.0)

    reaction_m = v1 * tr
    braking_m = max(0.0, (v1 * v1 - v2 * v2) / (2.0 * a))
    total_m = reaction_m + braking_m
    return {
        "reaction_distance_m": round(reaction_m, 1),
        "braking_distance_m": round(braking_m, 1),
        "total_distance_m": round(total_m, 1),
    }


def _build_progressive_layout(
    zone_total_m: float,
    target_safe_speed_kmh: float,
    drop: float,
    ladder_cfg: Dict[str, Any],
    base_hardware_cost: float,
) -> Dict[str, Any]:
    """Build geometric anti-complacency staggered spacing layout from safespeed.yaml."""
    prog_cfg = ladder_cfg.get("progressive_stagger", {})
    ratio = float(prog_cfg.get("ratio", 0.72))
    min_sp_cfg = float(prog_cfg.get("min_spacing_m", 12.0))
    max_sp_cfg = float(prog_cfg.get("max_spacing_m", 60.0))
    n_bands = max(2, int(prog_cfg.get("bands", 4)))
    perc_min_s = float(prog_cfg.get("perception_min_time_s", 0.75))
    chevron_near_ratio = float(prog_cfg.get("chevron_extra_near_ratio", 0.70))
    delta_pct = float(prog_cfg.get("material_cost_delta_pct", 12.0))

    v2_ms = max(float(target_safe_speed_kmh) / 3.6, 1.0)
    min_perc_dist = round(v2_ms * perc_min_s, 1)
    effective_min_sp = max(min_sp_cfg, min_perc_dist)

    if drop <= 5 or zone_total_m <= 0:
        return {
            "enabled": False,
            "positions_m_from_hazard": [],
            "band_spacings_m": [],
            "chevron_positions_m_from_hazard": [],
            "count": 0,
            "chevron_count": 0,
            "final_spacing_m": 0.0,
            "final_perception_time_s": 0.0,
            "perception_min_time_s": perc_min_s,
            "perception_ok": True,
            "material_cost_delta_inr": 0,
            "material_cost_delta_pct": 0.0,
            "reason": "No deceleration staggering needed (speed drop <= 5 km/h).",
            "tag": str(prog_cfg.get("tag", "Assumed")),
            "citation": str(prog_cfg.get("citation", "Assumed placeholder")),
        }

    # Build decreasing geometric gaps from far -> near, scaled to fit inside zone_total_m
    raw_gaps = [max(effective_min_sp, min(max_sp_cfg, max_sp_cfg * (ratio ** i))) for i in range(n_bands)]
    total_raw = sum(raw_gaps)
    scale = min(1.0, (zone_total_m * 0.9) / max(total_raw, 1.0)) if total_raw > zone_total_m else 1.0
    gaps = [round(max(effective_min_sp, g * scale), 1) for g in raw_gaps]
    # Enforce non-increasing spacing moving toward the hazard
    for idx in range(1, len(gaps)):
        if gaps[idx] > gaps[idx - 1]:
            gaps[idx] = gaps[idx - 1]

    # Convert gaps to positions (m from hazard, descending toward 0) starting near zone_total_m or cumulative span
    span_sum = sum(gaps)
    anchor = max(min(zone_total_m, span_sum + effective_min_sp), span_sum + effective_min_sp * 0.5)
    positions: List[float] = []
    cur_pos = min(zone_total_m, anchor)
    for g in gaps:
        positions.append(round(max(effective_min_sp * 0.5, cur_pos), 1))
        cur_pos -= g
    positions.append(round(max(effective_min_sp, cur_pos), 1))
    # Deduplicate / keep strictly decreasing positive distances
    clean_pos: List[float] = []
    for p in positions:
        if not clean_pos or p < clean_pos[-1] - 0.5:
            clean_pos.append(p)

    # Geometric chevron positions closer near curve entry
    chev_pos = [round(p * chevron_near_ratio, 1) for p in clean_pos]
    final_sp = round(clean_pos[-1] if len(clean_pos) == 1 else (clean_pos[-2] - clean_pos[-1]), 1)
    perc_time_s = round(final_sp / v2_ms, 2)
    perc_ok = perc_time_s >= perc_min_s
    cost_delta_inr = int(round(base_hardware_cost * (delta_pct / 100.0)))

    return {
        "enabled": True,
        "positions_m_from_hazard": clean_pos,
        "band_spacings_m": gaps,
        "chevron_positions_m_from_hazard": chev_pos,
        "count": len(clean_pos),
        "chevron_count": len(chev_pos),
        "final_spacing_m": final_sp,
        "final_perception_time_s": perc_time_s,
        "perception_min_time_s": perc_min_s,
        "perception_ok": perc_ok,
        "material_cost_delta_inr": cost_delta_inr,
        "material_cost_delta_pct": delta_pct,
        "reason": str(prog_cfg.get("reason", "Tightening spacing increases perceived speed near hazard.")),
        "tag": str(prog_cfg.get("tag", "Assumed")),
        "citation": str(prog_cfg.get("citation", "Assumed placeholder")),
    }


def build_speed_step_ladder(
    approach_speed_kmh: float,
    target_safe_speed_kmh: float,
    mode: str = "dry",
    unlit_night: bool = False,
    vehicle: str = "car",
    cfg: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Generate physics-derived speed-step deceleration ladder and hardware counts."""
    cfg = cfg or load_safespeed_config()
    mode_norm = "wet" if mode in ("monsoon", "wet", "rain") else "dry"
    veh_cfg = cfg["vehicles"].get(vehicle, cfg["vehicles"]["car"])

    base_a = float(cfg["deceleration_mps2"][mode_norm])
    comfort_a = round(base_a * float(veh_cfg["decel_multiplier"]), 2)
    tr = float(cfg["reaction_time_s"]["night_unlit" if unlit_night else "day_or_lit"])

    v1 = float(approach_speed_kmh)
    v2 = min(float(target_safe_speed_kmh), v1)
    drop = max(0.0, v1 - v2)

    kin = compute_decel_distance_m(v1, v2, comfort_a, tr)
    d_decel = kin["total_distance_m"]

    # Panic-braking decel if driver recognizes curve only ~45 m ahead (late braking)
    v1_ms, v2_ms = v1 / 3.6, v2 / 3.6
    late_brake_window_m = 45.0
    panic_a = (v1_ms * v1_ms - v2_ms * v2_ms) / (2.0 * late_brake_window_m) if drop > 0 else 0.0
    panic_a = round(min(max(panic_a, comfort_a), 6.0), 2)

    # Build speed steps of <= 15-20 km/h when drop > 20 km/h (or single warning step if <= 20)
    ladder_cfg = cfg["decel_ladder"]
    max_step = float(ladder_cfg["max_step_kmh"])
    pref_step = float(ladder_cfg["preferred_step_kmh"])

    if drop <= 5:
        steps_speeds = [int(round(v1)), int(round(v2))]
    elif drop <= max_step:
        steps_speeds = [int(round(v1)), int(round(v2))]
    else:
        n_steps = max(2, int(math.ceil(drop / pref_step)))
        step_size = drop / n_steps
        steps_speeds = [int(round((v1 - i * step_size) / 5.0) * 5) for i in range(n_steps)]
        steps_speeds[0] = int(round(v1))
        steps_speeds.append(int(round(v2)))

    # Transition zone length: computed deceleration distance plus advance-cue perception margin
    zone_total_m = max(d_decel, 120.0) if drop > 5 else 0.0
    n_intervals = max(len(steps_speeds) - 1, 1)

    ladder: List[Dict[str, Any]] = []
    for idx, spd in enumerate(steps_speeds):
        # Compute distance remaining to curve entry using kinematic decel from spd -> v2
        if idx == len(steps_speeds) - 1:
            dist_before = 0
            cue = "Outer-edge chevron alignment markers + HFST if wet-prone"
            why = "Full tire grip reserved for cornering, not panic braking"
            zone_color = "#E5484D" if drop > 20 else "#E8B923"
        elif idx == 0:
            dist_before = int(round(zone_total_m))
            next_spd = steps_speeds[1]
            cue = f"Advance curve warning sign + speed-step plate ({next_spd} km/h ahead)"
            why = "Prompts driver to lift off throttle early without hard braking"
            zone_color = "#38BDF8"
        else:
            step_kin = compute_decel_distance_m(spd, v2, comfort_a, tr * 0.5)
            # Ensure monotonic spacing along the transition zone
            prop_dist = zone_total_m * (n_intervals - idx) / n_intervals
            dist_before = int(round(max(step_kin["total_distance_m"], prop_dist)))
            if idx == 1 and len(steps_speeds) > 2:
                cue = "Wide-spaced transverse bar markings / light rumble strips"
                why = "Visual & tactile speed illusion gently slows the driver down"
                zone_color = "#E8B923"
            else:
                cue = "Closer-spaced rumble strips + transition to 6 m road studs"
                why = "Confirms final entry speed well before steering into the bend"
                zone_color = "#F97316"

        ladder.append(
            {
                "step_index": idx,
                "distance_before_curve_m": dist_before,
                "target_speed_kmh": spd,
                "prescribed_cue": cue,
                "rationale": why,
                "color": zone_color,
            }
        )

    # Hardware counts feeding work order & cost estimate
    sign_plates = max(1, len(steps_speeds) - 1) if drop > 5 else 0
    rumble_sets = max(1, len(steps_speeds) - 2) if drop > 20 else (1 if drop > 5 else 0)
    transition_studs = (
        int(round(3 * (min(zone_total_m, 200.0) / float(ladder_cfg["transition_stud_spacing_m"]))))
        if drop > 10
        else 0
    )

    hardware_cost = (
        sign_plates * float(ladder_cfg["sign_plate_cost_inr"])
        + rumble_sets * float(ladder_cfg["rumble_strip_set_cost_inr"])
        + transition_studs * float(cfg["stud_planner"]["solar_unit_cost_inr"])
    )

    progressive_layout = _build_progressive_layout(
        zone_total_m=zone_total_m,
        target_safe_speed_kmh=v2,
        drop=drop,
        ladder_cfg=ladder_cfg,
        base_hardware_cost=hardware_cost,
    )

    return {
        "approach_speed_kmh": int(round(v1)),
        "target_safe_speed_kmh": int(round(v2)),
        "speed_drop_kmh": int(round(drop)),
        "mode": mode_norm,
        "vehicle": vehicle,
        "comfortable_decel_mps2": comfort_a,
        "reaction_time_s": tr,
        "reaction_distance_m": kin["reaction_distance_m"],
        "braking_distance_m": kin["braking_distance_m"],
        "safe_transition_zone_m": kin["total_distance_m"],
        "panic_braking_decel_mps2": panic_a,
        "panic_risk": panic_a >= float(cfg["deceleration_mps2"]["panic_min"]),
        "ladder": ladder,
        "progressive_layout": progressive_layout,
        "hardware": {
            "sign_plates": sign_plates,
            "rumble_strip_sets": rumble_sets,
            "extra_transition_studs": transition_studs,
            "estimated_cost_inr": int(round(hardware_cost)),
        },
        "tags": {
            "comfortable_decel_mps2": "Assumed",
            "reaction_time_s": "Assumed",
            "safe_transition_zone_m": "Calculated",
            "panic_braking_decel_mps2": "Calculated",
            "estimated_cost_inr": "Assumed",
        },
    }
