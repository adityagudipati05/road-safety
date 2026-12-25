"""Deterministic headless reference integrator (dt=0.05s) for Simulation v2.

Matches the front-end integrator (web/src/sim/useSimulation.js) so parity tests
verify speed profile, max overspeed, hard-brake counts, headlight overruns, and events.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List


def _section_at(sections: List[Dict[str, Any]], s_m: float) -> Dict[str, Any]:
    for sec in sections:
        if sec["start_m"] <= s_m <= sec["end_m"]:
            return sec
    return sections[-1] if sections else {}


def _safe_speed_for(section: Dict[str, Any], scenario: Dict[str, Any], use_proposed: bool = False) -> float:
    ss_map = section.get("safe_speed_proposed") if (use_proposed and section.get("safe_speed_proposed")) else section.get("safe_speed", {})
    veh = scenario.get("vehicle", "car")
    veh_map = ss_map.get(veh) or ss_map.get("car") or {}
    weather = scenario.get("weather", "clear")
    season = scenario.get("season", "dry")
    hour = scenario.get("hour", 12)
    is_night = hour >= 18 or hour < 6
    if weather == "fog":
        return float(veh_map.get("fog", 45))
    if weather == "dust":
        return float(veh_map.get("dust", 50))
    wet = weather == "rain" or season == "monsoon"
    key = ("wet_" if wet else "dry_") + ("night" if is_night else "day")
    return float(veh_map.get(key, 60))


def _proposed_flags(spec: Dict[str, Any], use_proposed: bool, proposed_fixes: List[str] | None) -> Dict[str, bool]:
    installed = set(spec.get("furniture", {}).get("installed", []))
    pf = set(proposed_fixes if proposed_fixes is not None else spec.get("scenario", {}).get("proposed_fixes", []))
    has_prop = use_proposed and bool(pf)
    return {
        "lights": ("street_lit" in installed) or (use_proposed and (bool(spec.get("lighting_proposed")) or "street_lighting_village" in pf)),
        "studs": bool(spec.get("furniture", {}).get("studs_installed")) or (has_prop and bool(pf & {"solar_studs", "reflective_studs", "fog_dust_active_studs_and_close_chevrons", "speed_step_ladder", "glare_anti_glare_and_delineators"})),
        "signs": ("has_speed_signs" in installed) or (has_prop and bool(pf & {"speed_signs_and_curve_warning", "speed_step_ladder", "village_crossing_calming"})),
        "chevrons": ("has_chevrons" in installed) or (has_prop and bool(pf & {"chevrons", "fog_dust_active_studs_and_close_chevrons"})),
        "rumble": ("has_rumble_strips" in installed) or (has_prop and bool(pf & {"rumble_strips", "speed_step_ladder", "village_crossing_calming"})),
        "hfst": bool(spec.get("hfst_proposed") and use_proposed) or (has_prop and "high_friction_surfacing" in pf),
        "patched": has_prop and "pothole_patching" in pf,
    }


def _visible_range_m(
    spec: Dict[str, Any],
    s_m: float,
    scenario: Dict[str, Any],
    use_proposed: bool = False,
    proposed_fixes: List[str] | None = None,
) -> float:
    vis = spec.get("visibility", {})
    flags = _proposed_flags(spec, use_proposed, proposed_fixes)
    weather = scenario.get("weather", "clear")
    season = scenario.get("season", "dry")
    hour = int(scenario.get("hour", 12))
    is_night = hour >= 18 or hour < 6
    wet = weather == "rain" or season == "monsoon"

    if weather == "fog":
        base = float(vis.get("fog_m", 80))
    elif weather == "dust":
        base = float(vis.get("dust_m", 90))
    elif not is_night:
        base = float(vis.get("day_clear", 220))
    else:
        lights = spec.get("furniture", {}).get("street_lights") or []
        if flags["lights"] or any(abs(s_m - lp.get("at_m", -999)) <= 45 for lp in lights):
            base = float(vis.get("lit_m", 120))
        else:
            hb = vis.get("headlight_m", {})
            base = float(hb.get("rain", 40) if wet else hb.get("dry", 60))
        if flags["studs"] and weather not in ("fog", "dust"):
            base = max(base, float(vis.get("stud_guidance_m", 90)))

    # Glare zone reduction on blind crest at night
    if is_night:
        for gz in vis.get("glare_zones", []):
            if gz["at_m"] <= s_m <= gz["at_m"] + gz["len_m"]:
                base *= float(vis.get("glare_penalty_factor", 0.55))
                break
    return round(base, 1)


def run_reference_simulation(
    spec: Dict[str, Any],
    use_proposed: bool = False,
    proposed_fixes: List[str] | None = None,
    override_limit_kmh: float | None = None,
) -> Dict[str, Any]:
    """Deterministically integrate vehicle kinematics along the whole spec corridor."""
    sections = spec.get("sections") or []
    if not sections:
        return {"events": [], "summary": {"distance_m": 0, "duration_s": 0}}

    world_len = float(spec["world"]["length_m"])
    scenario = spec.get("scenario", {})
    phys = spec.get("physics", {})
    drv = spec.get("driver_profiles", {}).get(scenario.get("driver", "compliant"), {})
    spd_factor = float(drv.get("speed_factor", 1.0))

    flags = _proposed_flags(spec, use_proposed, proposed_fixes)
    dt = float(phys.get("dt_reference_s", 0.05))
    g = float(phys.get("gravity_mps2", 9.81))
    wet = scenario.get("weather") == "rain" or scenario.get("season") == "monsoon"
    f_eff = float(phys["friction"]["wet"] if wet else phys["friction"]["dry"])
    if flags["hfst"]:
        f_eff += float(phys.get("hfst_wet_friction_bonus", 0.04)) if wet else 0.01
    if (spec.get("defects", {}).get("potholes_per_km") or 0) >= 4 and wet and not flags["patched"]:
        f_eff = max(0.06, f_eff - float(phys.get("wet_defect_friction_penalty", 0.02)))
    if scenario.get("vehicle") == "two_wheeler" and phys.get("two_wheeler_gravel_active"):
        f_eff = max(0.06, f_eff * float(phys.get("two_wheeler_gravel_friction_factor", 0.70)))

    comfort_a = float(phys["decel_mps2"]["wet"] if wet else phys["decel_mps2"]["dry"])
    is_night = int(scenario.get("hour", 12)) >= 18 or int(scenario.get("hour", 12)) < 6
    unlit = not (any(spec.get("furniture", {}).get("street_lights", [])) or flags["lights"])
    tr = float(phys["reaction_s"]["unlit"] if (is_night and unlit) else phys["reaction_s"]["lit"])

    posted_limit = float(override_limit_kmh if (use_proposed and override_limit_kmh is not None) else spec["posted_speed_limit_kmh"])
    has_signs = flags["signs"]

    # Enforcement camera effect
    cam = spec.get("furniture", {}).get("camera")
    cam_red = float(spec.get("enforcement_cfg", {}).get("camera_overspeed_reduction", 0.65)) if cam else 0.0

    potholes = [] if flags["patched"] else sorted(spec.get("defects", {}).get("potholes", []), key=lambda x: x["at_m"])
    pothole_idx = 0
    in_peak = any(w.get("in_peak") for w in spec.get("road_users", {}).get("village_windows", []))

    s_m = 0.0
    v_ms = (posted_limit * spd_factor) / 3.6
    t_s = 0.0

    events: List[Dict[str, Any]] = []
    cooldowns: Dict[str, float] = {}
    profile: List[Dict[str, Any]] = []

    over_safe_steps = 0
    total_steps = 0
    max_overspeed_kmh = 0.0
    hard_brakes = 0
    min_stopping_margin_m = 999.0
    near_misses = 0

    def _emit(etype: str, msg: str, severity: str = "warn", tag: str = "Calculated") -> None:
        nonlocal hard_brakes, near_misses
        if t_s - cooldowns.get(etype, -10.0) < 3.0 and etype != "POTHOLE_HIT":
            return
        cooldowns[etype] = t_s
        if etype == "PANIC_BRAKE":
            hard_brakes += 1
        if etype in ("MISSED_PEDESTRIAN", "TRACTOR_CONFLICT", "OVERTAKING_CONFLICT"):
            near_misses += 1
        events.append({"t_s": round(t_s, 1), "s_m": round(s_m, 1), "type": etype, "message": msg, "severity": severity, "tag": tag})

    max_steps = int(world_len / max(v_ms, 5.0) / dt) + 8000
    while s_m < world_len and total_steps < max_steps:
        sec = _section_at(sections, s_m)
        safe_kmh = _safe_speed_for(sec, scenario, use_proposed=use_proposed)
        v_kmh = v_ms * 3.6
        vis_m = _visible_range_m(spec, s_m, scenario, use_proposed=use_proposed, proposed_fixes=proposed_fixes)

        # Target speed selection (with advance warning signs/ladder driver slows early; without them driver holds speed until reveal range)
        target_kmh = posted_limit * spd_factor
        if cam and abs(s_m - cam["at_m"]) <= cam.get("half_len_m", 120):
            target_kmh = posted_limit + (target_kmh - posted_limit) * (1.0 - cam_red)

        look_horizon = 260.0 if has_signs else vis_m
        ahead_target = target_kmh
        for cand in sections:
            dist_to = cand["start_m"] - s_m
            if -20.0 <= dist_to <= look_horizon and cand["type"] in ("curve", "village"):
                c_safe = _safe_speed_for(cand, scenario, use_proposed=use_proposed)
                if has_signs or dist_to <= vis_m:
                    req_ms = math.sqrt(max(0.0, (c_safe / 3.6) ** 2 + 2.0 * comfort_a * max(0.0, dist_to - v_ms * tr * 0.4)))
                    ahead_target = min(ahead_target, req_ms * 3.6)
        if has_signs and sec.get("type") in ("curve", "village"):
            ahead_target = min(ahead_target, safe_kmh)
        elif not has_signs and sec.get("type") in ("curve", "village") and (s_m - sec.get("start_m", 0)) >= vis_m * 0.3:
            ahead_target = min(ahead_target, safe_kmh)

        desired_ms = ahead_target / 3.6
        dv = desired_ms - v_ms
        if dv < -0.5:
            # Need deceleration: check if panic braking needed
            decel_req = min(5.5, abs(dv) / 1.5)
            a_long = -max(comfort_a, decel_req)
            if abs(a_long) >= float(phys.get("panic_min", 3.5)):
                _emit("PANIC_BRAKE", f"Hard braking ({abs(a_long):.1f} m/s^2) entering {sec.get('type')}", "danger")
        elif dv > 0.2:
            a_long = min(1.8 if scenario.get("vehicle") != "truck" else 1.0, dv / 1.5)
        else:
            a_long = 0.0

        # Pothole interaction
        while pothole_idx < len(potholes) and potholes[pothole_idx]["at_m"] < s_m - 2.0:
            pothole_idx += 1
        if pothole_idx < len(potholes) and abs(potholes[pothole_idx]["at_m"] - s_m) <= 2.0:
            v_ms = max(4.0, v_ms - float(spec.get("road_users", {}).get("pothole_speed_dip_kmh", 8)) / 3.6 * 0.4)
            _emit("POTHOLE_HIT", f"Pothole impact ({potholes[pothole_idx]['size_cm']} cm) at {int(s_m)} m", "warn", "Illustrative")
            pothole_idx += 1

        # Lateral & friction circle
        r_m = sec.get("radius_m")
        e_frac = (sec.get("superelevation_pct") or 0.0) / 100.0
        a_lat = max(0.0, (v_ms * v_ms) / float(r_m) - g * e_frac) if (sec.get("type") == "curve" and r_m) else 0.0
        grip_ratio = math.sqrt(a_long * a_long + a_lat * a_lat) / max(g * f_eff, 0.5)

        if v_kmh > safe_kmh + 1.0:
            over_safe_steps += 1
            max_overspeed_kmh = max(max_overspeed_kmh, round(v_kmh - safe_kmh, 1))
            _emit("OVER_SAFE_SPEED", f"Doing {v_kmh:.0f} km/h vs safe {safe_kmh:.0f} km/h", "danger")
        if v_kmh > posted_limit + 2.0:
            _emit("OVER_LIMIT", f"Exceeding posted limit ({v_kmh:.0f} > {posted_limit:.0f} km/h)", "warn")
        if grip_ratio > float(phys.get("friction_circle_warn_ratio", 0.8)):
            _emit("SKID_RISK", f"Lateral+braking grip at {grip_ratio*100:.0f}%", "danger")
        if scenario.get("vehicle") == "truck" and r_m and (a_lat / g) > float(phys.get("truck_rollover_lat_g", 0.35)):
            _emit("ROLLOVER_RISK", f"Truck lateral load {a_lat/g:.2f}g exceeds threshold", "danger")

        # Stopping margin vs visibility
        stop_d = v_ms * tr + (v_ms * v_ms) / (2.0 * max(comfort_a, 0.5))
        margin = vis_m - stop_d
        min_stopping_margin_m = min(min_stopping_margin_m, round(margin, 1))
        if margin < 0:
            _emit("HEADLIGHT_OVERRUN", f"Stopping distance ({stop_d:.0f} m) > visible range ({vis_m:.0f} m)", "danger")

        if sec.get("type") == "village" and in_peak and v_kmh > 40:
            _emit("PEDESTRIAN_CONFLICT", f"High approach speed ({v_kmh:.0f} km/h) during school/market window", "warn")

        if scenario.get("weather") in ("fog", "dust") and vis_m <= 95 and v_kmh > safe_kmh:
            _emit("FOG_LOW_VIS", f"Reduced {scenario['weather']} visibility ({vis_m:.0f} m)", "warn")

        if sec.get("crest") and is_night and any(gz["at_m"] <= s_m <= gz["at_m"] + gz["len_m"] for gz in spec.get("visibility", {}).get("glare_zones", [])):
            _emit("GLARE_BLINDED", "Oncoming high-beam glare on blind crest", "warn")

        if total_steps % 40 == 0:
            profile.append({"s_m": round(s_m, 1), "v_kmh": round(v_kmh, 1), "safe_kmh": safe_kmh, "grip_pct": round(min(150.0, grip_ratio * 100.0), 1)})

        v_ms = max(4.0, v_ms + a_long * dt)
        s_m += v_ms * dt
        t_s += dt
        total_steps += 1

    pct_over = round((over_safe_steps / max(total_steps, 1)) * 100.0, 1)
    summary = {
        "distance_m": round(world_len),
        "duration_s": round(t_s, 1),
        "pct_time_over_safe_speed": pct_over,
        "max_overspeed_kmh": round(max_overspeed_kmh, 1),
        "hard_brake_count": hard_brakes,
        "min_stopping_margin_m": round(min_stopping_margin_m, 1) if min_stopping_margin_m < 990 else 0.0,
        "near_miss_count": near_misses,
        "event_counts": {et: sum(1 for e in events if e["type"] == et) for et in sorted({e["type"] for e in events})},
    }
    return {"events": events[:150], "profile": profile, "summary": summary, "tag": "Simulated"}
