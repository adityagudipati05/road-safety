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
