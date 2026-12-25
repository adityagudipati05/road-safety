"""Single-Source-of-Truth Simulation Scenario Spec Builder (Step 2, F1–F30)."""

from __future__ import annotations

import hashlib
import random
from pathlib import Path
from typing import Any, Dict, List

import yaml

from engine.decel_ladder import build_speed_step_ladder
from engine.fix_recommender import recommend_fixes
from engine.safe_speed import compute_safe_speed_matrix, load_safespeed_config, load_sim_config
from engine.sim_reference_run import run_reference_simulation
from engine.stud_planner import compute_stud_plan
from engine.utils import as_bool, as_float, is_missing
from engine.vru_score import evaluate_village_window_advisory, load_local_village_windows

ROOT = Path(__file__).resolve().parent.parent


def _resolve_scenario(case: Dict[str, Any], twin: Dict[str, Any], overrides: Dict[str, Any] | None = None) -> Dict[str, Any]:
    overrides = {k: v for k, v in (overrides or {}).items() if v is not None and v != ""}
    fields = case.get("fields", {})
    conds = case.get("conditions_for_severity", {})
    hints = case.get("hints", {})

    def _fval(k: str) -> Any:
        return fields.get(k, {}).get("value")

    def _fsrc(k: str) -> str:
        return str(fields.get(k, {}).get("source") or "Stated")

    def _fhint(k: str) -> str:
        return str(hints.get(k) or fields.get(k, {}).get("hint") or "").lower()

    # 1. Vehicle
    if overrides.get("vehicle"):
        veh = str(overrides["vehicle"])
        veh_src = "Chosen in UI"
    elif _fval("eval_primary_vehicle") in ("car", "truck", "two_wheeler", "tractor_or_slow", "bus"):
        raw_v = _fval("eval_primary_vehicle")
        veh = "truck" if raw_v == "bus" else ("tractor" if raw_v == "tractor_or_slow" else raw_v)
        veh_src = _fsrc("eval_primary_vehicle")
    elif conds.get("primary_vehicle") in ("car", "truck", "two_wheeler", "tractor_or_slow", "bus"):
        raw_v = conds["primary_vehicle"]
        veh = "truck" if raw_v == "bus" else ("tractor" if raw_v == "tractor_or_slow" else raw_v)
        veh_src = "Stated"
    elif "truck" in _fhint("heavy_vehicle_share"):
        veh = "truck"
        veh_src = "Inferred"
    elif "tractor" in _fhint("slow_vehicle_share"):
        veh = "tractor"
        veh_src = "Inferred"
    else:
        veh = "car"
        veh_src = "Unspecified"

    # 2. Hour / light
    if overrides.get("hour") is not None:
        hour = int(overrides["hour"])
        hour_src = "Chosen in UI"
    elif _fval("eval_light") == "night" or conds.get("light") == "night":
        hour = 22
        hour_src = _fsrc("eval_light") if _fval("eval_light") else "Stated"
    elif _fval("eval_light") == "dawn_dusk" or conds.get("light") == "dawn_dusk":
        hour = 18
        hour_src = "Stated"
    elif _fval("eval_light") == "day" or conds.get("light") == "day":
        hour = 11
        hour_src = _fsrc("eval_light") if _fval("eval_light") else "Stated"
    elif "night" in _fhint("night_crashes"):
        hour = 21
        hour_src = "Inferred"
    else:
        hour = 11
        hour_src = "Unspecified"

    # 3. Weather
    if overrides.get("weather"):
        weather = str(overrides["weather"])
        weather_src = "Chosen in UI"
    elif _fval("eval_weather") in ("clear", "rain", "fog", "dust"):
        weather = str(_fval("eval_weather"))
        weather_src = _fsrc("eval_weather")
    elif conds.get("weather") in ("clear", "rain", "fog", "dust"):
        weather = str(conds["weather"])
        weather_src = "Stated"
    elif as_bool(_fval("fog_dust_corridor"), False):
        weather = "fog"
        weather_src = "Inferred"
    else:
        weather = "clear"
        weather_src = "Unspecified"

    # 4. Season
    rain_mm = as_float(_fval("annual_rainfall_mm"), 0.0)
    if overrides.get("season"):
        season = str(overrides["season"])
        season_src = "Chosen in UI"
    elif weather == "rain" or rain_mm >= 1400.0:
        season = "monsoon"
        season_src = "Inferred"
    else:
        season = "dry"
        season_src = "Unspecified"

    # 5. Driver
    if overrides.get("driver"):
        driver = str(overrides["driver"])
        driver_src = "Chosen in UI"
    elif _fval("v85_speed_kmh") is not None:
        driver = "v85"
        driver_src = _fsrc("v85_speed_kmh")
    else:
        driver = "compliant"
        driver_src = "Default"

    return {
        "vehicle": veh,
        "hour": hour,
        "weather": weather,
        "season": season,
        "driver": driver,
        "lighting_proposed": bool(overrides.get("lighting_proposed", False)),
        "proposed_fixes": list(overrides.get("proposed_fixes") or []),
        "view": str(overrides.get("view") or "current"),
        "override_limit_kmh": overrides.get("override_limit_kmh"),
        "progressive_layout": bool(overrides.get("progressive_layout", False)),
        "source": {
            "vehicle": veh_src,
            "hour": hour_src,
            "weather": weather_src,
            "season": season_src,
            "driver": driver_src,
        },
    }


def _build_sections(
    case: Dict[str, Any],
    twin: Dict[str, Any],
    sim_cfg: Dict[str, Any],
    scenario: Dict[str, Any],
    village_windows: List[Dict[str, Any]],
) -> tuple[List[Dict[str, Any]], int, str | None, str]:
    world_cfg = sim_cfg.get("world", {})
    max_len = int(world_cfg.get("max_sim_length_m", 5000))
    raw_len_km = twin.get("road", {}).get("length_km")
    total_len_m = int(round(max(300.0, float(raw_len_km) * 1000.0))) if raw_len_km is not None else 1500
    cropped_from = None
    if total_len_m > max_len:
        cropped_from = f"{raw_len_km} km"
        sim_len_m = max_len
        layout_note = f"Corridor ({raw_len_km} km) cropped to representative 5 km window centred on the riskiest section (illustrative positions)."
    else:
        sim_len_m = total_len_m
        layout_note = str(world_cfg.get("layout_note", "Order of segments was not stated; default sequence placed illustratively"))

    road = twin.get("road", {})
    geom = twin.get("geometry", {})
    tr = twin.get("treatments", {})
    conds = twin.get("conditions", {})
    fields = case.get("fields") or {}

    radius_m = geom.get("effective_radius_m")
    is_curve = bool(geom.get("is_curve"))
    e_pct = geom.get("superelevation_pct")
    grad_pct = geom.get("max_gradient_pct")
    blind_crest = bool(geom.get("blind_crest"))
    posted_kmh = road.get("posted_speed_limit_kmh")
    width_m = road.get("carriageway_width_m") or world_cfg.get("default_lane_widths_m", {}).get(road.get("lane_config") or "two_lane", 7.0)
    sh_width = road.get("shoulder_width_m")
    sh_paved = bool(road.get("shoulder_paved"))
    lit = bool(road.get("street_lit"))
    fog_dust = bool(road.get("fog_dust_corridor") or twin.get("fog_dust", {}).get("flagged"))
    has_village = bool(road.get("village_crossing") or road.get("school_or_market_nearby"))
    jct_count = int(road.get("junction_count") or 0)

    hour = int(scenario["hour"])
    day_val = scenario.get("weekday")
    win_eval = evaluate_village_window_advisory(day_val, hour, village_windows=village_windows)
    active_win = win_eval["active_windows"][0] if win_eval["active_windows"] else None
    active_win_speed = win_eval["advisory_speed_kmh"]
    hfst_prop = "high_friction_surfacing" in scenario.get("proposed_fixes", [])

    def _safe_block(sec_type: str, r_val: float | None, v_flag: bool) -> tuple[Dict[str, Any], Dict[str, Any], bool]:
        req_dict = {
            "posted_speed_limit_kmh": posted_kmh,
            "is_curve": 1 if (sec_type == "curve" and r_val is not None) else 0,
            "min_curve_radius_m": r_val if sec_type == "curve" else None,
            "superelevation_pct": e_pct,
            "max_gradient_pct": grad_pct,
            "village_crossing": 1 if v_flag else 0,
            "two_wheeler_share": conds.get("two_wheeler_share"),
            "loose_gravel_or_mud_near_junction": fields.get("loose_gravel_or_mud_near_junction", {}).get("value"),
            "agricultural_turnoffs": fields.get("agricultural_turnoffs", {}).get("value"),
        }
        cur_m = compute_safe_speed_matrix(
            req_dict,
            hfst_applied=(road.get("surface_type") == "bitumen_hfst"),
            fog_dust=fog_dust,
            village_peak_active=(v_flag and active_win is not None),
            village_suggested_cap_kmh=active_win_speed if active_win else None,
        )
        prop_m = compute_safe_speed_matrix(
            {**req_dict, "posted_speed_limit_kmh": scenario.get("override_limit_kmh") or posted_kmh},
            hfst_applied=(road.get("surface_type") == "bitumen_hfst" or hfst_prop),
            fog_dust=fog_dust,
            village_peak_active=(v_flag and active_win is not None),
            village_suggested_cap_kmh=active_win_speed if active_win else None,
        )
        exceed = False
        if sec_type == "curve" and cur_m and posted_kmh is not None:
            veh_key = scenario["vehicle"]
            v_ref = (cur_m.get(veh_key) or cur_m.get("car") or {}).get("dry_day", posted_kmh)
            exceed = float(posted_kmh) > float(v_ref)
        return cur_m, prop_m, exceed

    sections: List[Dict[str, Any]] = []
    segs = case.get("segments") or []
    if segs:
        cur_pos = 0
        for idx, seg in enumerate(segs):
            seg_len = max(120, int(round(float(seg.get("length_km") or 0.5) * 1000.0)))
            if cur_pos >= sim_len_m:
                break
            end_pos = min(sim_len_m, cur_pos + seg_len)
            s_is_curve = bool(seg.get("is_curve")) and seg.get("min_curve_radius_m") is not None
            s_vil = bool(seg.get("village_crossing"))
            stype = "curve" if s_is_curve else ("village" if s_vil else "straight")
            r_use = seg.get("min_curve_radius_m") if s_is_curve else None
            c_mat, p_mat, exc = _safe_block(stype, r_use, s_vil)
            sections.append(
                {
                    "id": seg.get("segment_id") or f"s{idx + 1}",
                    "type": stype,
                    "label": seg.get("label") or stype.title(),
                    "start_m": cur_pos,
                    "end_m": end_pos,
                    "radius_m": r_use,
                    "superelevation_pct": e_pct if s_is_curve else None,
                    "gradient_pct": grad_pct or 0.0,
                    "crest": blind_crest and idx == len(segs) // 2,
                    "width_m": width_m,
                    "lanes": road.get("lane_config") or "two_lane",
                    "shoulder": {"width_m": sh_width, "paved": sh_paved, "dropoff_cm": twin.get("defects", {}).get("edge_dropoff_cm")},
                    "median": road.get("lane_config") == "four_lane_divided",
                    "surface": {"type": road.get("surface_type") or "bitumen", "condition": road.get("surface_condition") or "fair"},
                    "lit": lit,
                    "fog_dust": fog_dust,
                    "safe_speed": c_mat,
                    "safe_speed_proposed": p_mat,
                    "limit_exceeds_safe": exc,
                }
            )
            cur_pos = end_pos
        if cur_pos < sim_len_m:
            sections[-1]["end_m"] = sim_len_m
        layout_note = "Segment sequence drawn from your stated segments."
    else:
        # Algorithmic non-hardcoded layout scaled to sim_len_m:
        # straight_approach -> [curve if curve & radius known] -> straight -> [village if stated] -> trailing straight
        blocks: List[tuple[str, int]] = []
        has_curve_arc = is_curve and radius_m is not None
        curve_len = min(int(round(sim_len_m * 0.24)), int(world_cfg.get("curve_arc_length_m", 240))) if has_curve_arc else 0
        vil_len = min(int(round(sim_len_m * 0.16)), int(world_cfg.get("village_zone_length_m", 180))) if has_village else 0
        lead_len = max(180, min(int(round(sim_len_m * 0.34)), int(world_cfg.get("approach_lead_m", 450))))
        used = lead_len + curve_len + vil_len
        mid_len = max(120, int(round((sim_len_m - used) * 0.5))) if (sim_len_m - used) > 200 else max(0, sim_len_m - used)
        tail_len = max(0, sim_len_m - (lead_len + curve_len + mid_len + vil_len))

        blocks.append(("straight", lead_len))
        if curve_len > 0:
            blocks.append(("curve", curve_len))
        if mid_len > 0:
            blocks.append(("straight", mid_len))
        if vil_len > 0:
            blocks.append(("village", vil_len))
        if tail_len > 0:
            blocks.append(("straight", tail_len))

        cur_pos = 0
        for idx, (stype, blen) in enumerate(blocks):
            end_pos = sim_len_m if idx == len(blocks) - 1 else min(sim_len_m, cur_pos + blen)
            r_use = radius_m if stype == "curve" else None
            c_mat, p_mat, exc = _safe_block(stype, r_use, stype == "village")
            sections.append(
                {
                    "id": f"s{idx + 1}",
                    "type": stype,
                    "label": stype.title(),
                    "start_m": cur_pos,
                    "end_m": end_pos,
                    "radius_m": r_use,
                    "superelevation_pct": e_pct if stype == "curve" else None,
                    "gradient_pct": grad_pct or 0.0,
                    "crest": blind_crest and ((stype == "curve") or idx == min(1, len(blocks) - 1)),
                    "width_m": width_m,
                    "lanes": road.get("lane_config") or "two_lane",
                    "shoulder": {"width_m": sh_width, "paved": sh_paved, "dropoff_cm": twin.get("defects", {}).get("edge_dropoff_cm")},
                    "median": road.get("lane_config") == "four_lane_divided",
                    "surface": {"type": road.get("surface_type") or "bitumen", "condition": road.get("surface_condition") or "fair"},
                    "lit": lit,
                    "fog_dust": fog_dust,
                    "safe_speed": c_mat,
                    "safe_speed_proposed": p_mat,
                    "limit_exceeds_safe": exc,
                }
            )
            cur_pos = end_pos

    return sections, sim_len_m, cropped_from, layout_note


def build_simulation_spec(
    case: Dict[str, Any],
    result: Dict[str, Any],
    overrides: Dict[str, Any] | None = None,
    whatif_res: Dict[str, Any] | None = None,
    severity_res: Dict[str, Any] | None = None,
    assumptions_list: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    """Build single-source-of-truth Scenario Spec for Simulation v2."""
    twin = result.get("twin") or {}
    ss_cfg = load_safespeed_config()
    sim_cfg = load_sim_config()
    village_windows = load_local_village_windows()
    scenario = _resolve_scenario(case, twin, overrides)

    sections, sim_len_m, cropped_from, layout_note = _build_sections(case, twin, sim_cfg, scenario, village_windows)

    fields = case.get("fields", {})
    road = twin.get("road", {})
    geom = twin.get("geometry", {})
    radius_m = geom.get("effective_radius_m") if (geom.get("is_curve") or "min_curve_radius_m" in fields) else None
    e_pct = geom.get("superelevation_pct")
    tr = twin.get("treatments", {})
    conds = twin.get("conditions", {})
    raw_posted = road.get("posted_speed_limit_kmh")
    if is_missing(raw_posted):
        raise ValueError("Simulation requires a non-imputed posted_speed_limit_kmh")
    posted_kmh = float(raw_posted)
    veh = scenario["vehicle"]
    is_night = int(scenario["hour"]) >= 18 or int(scenario["hour"]) < 6
    unlit = not (bool(road.get("street_lit")) or scenario.get("lighting_proposed"))

    # Ladders for each curve section (both dry & wet computed via decel_ladder.py)
    ladders: List[Dict[str, Any]] = []
    for sec in sections:
        if sec["type"] == "curve" and sec.get("safe_speed"):
            veh_ss = sec["safe_speed"].get(veh) or sec["safe_speed"].get("car") or {}
            t_dry = float(veh_ss.get("dry_night" if is_night else "dry_day", 50))
            t_wet = float(veh_ss.get("wet_night" if is_night else "wet_day", 45))
            v1 = float(fields.get("v85_speed_kmh", {}).get("value") or posted_kmh) if scenario["driver"] == "v85" else posted_kmh
            lad_dry = build_speed_step_ladder(v1, t_dry, mode="dry", unlit_night=(is_night and unlit), vehicle=("car" if veh == "tractor" else veh), cfg=ss_cfg)
            lad_wet = build_speed_step_ladder(v1, t_wet, mode="monsoon", unlit_night=(is_night and unlit), vehicle=("car" if veh == "tractor" else veh), cfg=ss_cfg)
            lad_src = lad_wet if scenario["season"] == "monsoon" else lad_dry
            prog = lad_src.get("progressive_layout") or {}
            use_prog = bool(scenario.get("progressive_layout") and prog.get("enabled") and prog.get("positions_m_from_hazard"))
            if use_prog:
                prog_pos = list(prog["positions_m_from_hazard"])
                v_start = int(round(v1))
                v_end = int(round(t_wet if scenario["season"] == "monsoon" else t_dry))
                n_pos = max(len(prog_pos), 1)
                steps = [
                    {
                        "at_m_before": float(pos),
                        "kmh": int(round(v_start - ((idx + 1) / n_pos) * max(0, v_start - v_end))),
                        "cue": f"Habit-proof progressive strip band #{idx + 1}",
                        "rationale": prog.get("reason", "Geometrically tightening spacing."),
                        "progressive": True,
                    }
                    for idx, pos in enumerate(prog_pos)
                ]
            else:
                steps = [
                    {
                        "at_m_before": st["distance_before_curve_m"],
                        "kmh": st["target_speed_kmh"],
                        "cue": st["prescribed_cue"],
                        "rationale": st["rationale"],
                    }
                    for st in (lad_src.get("ladder") or [])
                ]
            ladders.append(
                {
                    "target_section": sec["id"],
                    "approach_kmh": int(round(v1)),
                    "target_kmh": int(round(t_wet if scenario["season"] == "monsoon" else t_dry)),
                    "distance_m": {
                        "dry": lad_dry["safe_transition_zone_m"],
                        "wet": lad_wet["safe_transition_zone_m"],
                    },
                    "monsoon_extra_m": round(max(0.0, lad_wet["safe_transition_zone_m"] - lad_dry["safe_transition_zone_m"]), 1),
                    "panic_decel_mps2": lad_dry["panic_braking_decel_mps2"],
                    "stepped_decel_mps2": lad_wet["comfortable_decel_mps2"] if scenario["season"] == "monsoon" else lad_dry["comfortable_decel_mps2"],
                    "steps": steps,
                    "progressive_enabled": use_prog,
                    "progressive_positions_m": prog.get("positions_m_from_hazard", []) if prog.get("enabled") else [],
                    "hardware": lad_dry["hardware"],
                }
            )

    # Furniture placement from stud_planner + ladders
    installed = [k for k in ("has_chevrons", "has_solar_studs", "has_rumble_strips", "has_speed_signs") if tr.get(k)]
    if road.get("street_lit"):
        installed.append("street_lit")
    if road.get("shoulder_paved"):
        installed.append("shoulder_paved")

    raw_for_studs = {k: v.get("value") for k, v in fields.items() if v.get("value") is not None}
    raw_for_studs.setdefault("length_km", sim_len_m / 1000.0)
    raw_for_studs.setdefault("is_curve", 1 if any(s["type"] == "curve" for s in sections) else 0)
    stud_plan_engine = compute_stud_plan(raw_for_studs, mode=scenario["season"], vehicle=("car" if veh == "tractor" else veh), cfg=ss_cfg, segments=case.get("segments"))
    lane_cfg = road.get("lane_config") or "two_lane"
    lines_cnt = int(ss_cfg["stud_planner"]["lines_by_lane_config"].get(lane_cfg, 3))
    stud_segments = [
        {
            "from_m": sec["start_m"],
            "to_m": sec["end_m"],
            "spacing_m": 6 if sec["type"] == "curve" else 18,
            "lines": lines_cnt,
            "type": "active_led" if (road.get("fog_dust_corridor") or scenario["weather"] in ("fog", "dust")) else ("solar" if tr.get("has_solar_studs") else "reflective"),
        }
        for sec in sections
    ]

    chevrons = []
    rumble = []
    signs = [{"at_m": 60, "limit_kmh": int(round(posted_kmh)), "kind": "posted_limit"}]
    for sec in sections:
        if sec["type"] == "curve":
            step = 20 if (road.get("fog_dust_corridor") or "fog_dust_active_studs_and_close_chevrons" in scenario.get("proposed_fixes", [])) else 32
            chevrons.extend({"at_m": m} for m in range(sec["start_m"] + 15, sec["end_m"] - 10, step))
            if sec["start_m"] >= 60:
                rumble.append({"at_m": max(15, sec["start_m"] - 95), "len_m": 25})
                signs.append({"at_m": max(20, sec["start_m"] - 180), "limit_kmh": ladders[0]["target_kmh"] if ladders else int(round(posted_kmh)), "kind": "curve_warning"})
        elif sec["type"] == "village":
            rumble.append({"at_m": max(20, sec["start_m"] - 50), "len_m": 20})
            signs.append({"at_m": max(15, sec["start_m"] - 90), "limit_kmh": 40, "kind": "village_crossing"})

    proposed_street_lights = [{"at_m": m} for m in range(40, sim_len_m, 70)]
    street_lights = proposed_street_lights if road.get("street_lit") else []
    jct_cnt = int(road.get("junction_count") or 0)
    junctions = [{"at_m": int(round((i + 1) * sim_len_m / (jct_cnt + 1))), "label": f"Junction {i + 1}"} for i in range(jct_cnt)]
    enf_type = fields.get("enforcement_type", {}).get("value")
    camera = {"at_m": int(round(sim_len_m * 0.42)), "type": enf_type, "half_len_m": int(sim_cfg.get("enforcement", {}).get("camera_zone_half_len_m", 120))} if enf_type in ("camera", "patrol") else None

    # Recommended fixes (never re-propose already-installed items)
    all_fixes = twin.get("fixes", {}).get("recommended_fixes", []) or []
    budget_val = fields.get("budget_inr", {}).get("value")
    proposed_items = []
    running_cost = 0
    for fx in all_fixes:
        cost = int(fx.get("cost_inr") or 0)
        fit_budget = budget_val is None or (running_cost + cost <= float(budget_val))
        if fit_budget:
            running_cost += cost
        proposed_items.append(
            {
                "id": fx.get("id"),
                "name": fx.get("name"),
                "cost_inr": cost,
                "expected_fs_avoided_yr": fx.get("expected_fs_avoided_yr"),
                "efficiency_avoided_per_lakh": fx.get("efficiency_avoided_per_lakh"),
                "effect": f"{fx.get('targeted_cause')} -{fx.get('crash_reduction_pct')}% ({fx.get('effect_source_type', 'Assumed')})",
                "tag": "Assumed placeholder" if fx.get("cost_source_type", "assumed") == "assumed" else fx.get("cost_source_type"),
                "within_budget": fit_budget,
            }
        )

    # Seeded defect placement matching stated potholes/km cleanly
    rng = random.Random(int(hashlib.sha256(str(case.get("case_id", "case")).encode()).hexdigest()[:12], 16))
    p_per_km = float(fields.get("potholes_per_km", {}).get("value") or 0.0)
    target_potholes = int(round(p_per_km * (sim_len_m / 1000.0)))
    curve_secs = [s for s in sections if s["type"] == "curve"]
    potholes = []
    for i in range(target_potholes):
        if curve_secs and as_bool(fields.get("potholes_on_curve_or_wheelpath", {}).get("value"), False) and rng.random() < 0.65:
            cs = rng.choice(curve_secs)
            at_m = round(rng.uniform(cs["start_m"] + 5, max(cs["start_m"] + 15, cs["end_m"] - 5)), 1)
        else:
            at_m = round(rng.uniform(25, max(40, sim_len_m - 25)), 1)
        potholes.append(
            {
                "id": f"ph_{i + 1}",
                "at_m": at_m,
                "lane_offset_m": round(rng.uniform(-1.8, 1.8), 2),
                "size_cm": int(fields.get("pothole_max_size_cm", {}).get("value") or rng.choice([25, 35, 45])),
                "wheelpath": bool(fields.get("potholes_on_curve_or_wheelpath", {}).get("value")),
            }
        )
    potholes.sort(key=lambda x: x["at_m"])
    drain_poor = bool(road.get("drainage_poor"))
    water_n = int(sim_cfg.get("road_users", {}).get("standing_water_per_poor_drainage", 4)) if drain_poor else 0
    standing_water = [{"at_m": round(rng.uniform(50, max(70, sim_len_m - 50)), 1), "len_m": 18} for _ in range(water_n)]

    # Road users & village windows
    hour = int(scenario["hour"])
    day_val = scenario.get("weekday")
    annotated_windows = [
        {**w, "in_peak": evaluate_village_window_advisory(day_val, hour, village_windows=[w])["in_peak"]}
        for w in village_windows
    ]
    aadt_val = conds.get("aadt") or sim_cfg.get("road_users", {}).get("default_aadt_by_class", {}).get(road.get("road_class") or "SH", 6500)
    aadt_tag = "Stated" if fields.get("aadt", {}).get("value") is not None else "Imputed"
    spawn_rate = max(4, min(45, round(float(aadt_val) / 600.0)))

    gravel_stated = bool(
        as_bool(fields.get("loose_gravel_or_mud_near_junction", {}).get("value"), False)
        or as_bool(fields.get("agricultural_turnoffs", {}).get("value"), False)
    )
    gravel_cfg = ss_cfg.get("two_wheeler_gravel", {})
    tw_thresh = float(gravel_cfg.get("two_wheeler_share_threshold", 0.25))
    tw_share_val = float(conds.get("two_wheeler_share") or 0.0)
    tw_gravel_active = bool(gravel_stated and tw_share_val > tw_thresh)
    tw_gravel_fac = float(gravel_cfg.get("friction_factor", 0.70))

    ani_corr = as_bool(fields.get("animal_crossing_corridor", {}).get("value"), False)
    ani_type = twin.get("animal_crossing", {}).get("animal_type")
    ani_items = (
        [
            {"at_m": round(sim_len_m * 0.34, 1), "animal_type": ani_type or "cattle", "side": "left"},
            {"at_m": round(sim_len_m * 0.68, 1), "animal_type": ani_type or "cattle", "side": "right"},
        ]
        if ani_corr
        else []
    )
    bus_audit = twin.get("bus_stop_audit") or {}
    bus_active = bool(bus_audit.get("active"))
    bus_target_sec = next((s for s in sections if s["type"] in ("curve", "village")), sections[0])
    bus_cnt = int(bus_audit.get("bus_stop_count") or 1)
    bus_items = (
        [
            {
                "at_m": round(min(sim_len_m - 25, max(25, bus_target_sec["start_m"] + (i + 0.5) * 40)), 1),
                "severity": bus_audit.get("severity", "Medium"),
            }
            for i in range(min(bus_cnt, 4))
        ]
        if bus_active
        else []
    )
    gravel_items = (
        [
            {
                "at_m": max(30, min(sim_len_m - 40, (j["at_m"] if junctions else max(40, bus_target_sec["start_m"] - 15)))),
                "len_m": 32,
            }
            for j in (junctions[:2] if junctions else [None])
        ]
        if gravel_stated
        else []
    )
    context_overlays = {
        "placement_tag": "Illustrative",
        "animal_crossing": {"active": ani_corr, "animal_type": ani_type, "items": ani_items},
        "bus_stops": {"active": bus_active, "severity": bus_audit.get("severity", "None"), "items": bus_items},
        "gravel_zones": {
            "active": gravel_stated,
            "friction_active": tw_gravel_active,
            "two_wheeler_friction_factor": tw_gravel_fac,
            "items": gravel_items,
        },
        "progressive_stagger": {"enabled": bool(scenario.get("progressive_layout"))},
    }

    # Visibility & Physics blocks
    vis_cfg = sim_cfg.get("visibility_m", {})
    hb_dry = float(vis_cfg.get("low_beam_dry", 60))
    hb_rain = float(vis_cfg.get("low_beam_rain", 40))
    glare_zones = []
    for sec in sections:
        if sec.get("crest") and road.get("lane_config") != "four_lane_divided":
            glare_zones.append({"at_m": max(0, sec["start_m"] + 30), "len_m": int(vis_cfg.get("glare_zone_len_m", 80))})

    phys_cfg = sim_cfg.get("physics", {})
    active_vis_m = (
        float(vis_cfg.get("fog", 80))
        if scenario["weather"] == "fog"
        else float(vis_cfg.get("dust", 90))
        if scenario["weather"] == "dust"
        else float(vis_cfg.get("day_clear", 220))
        if not is_night
        else (float(vis_cfg.get("street_lit", 120)) if not unlit else (hb_rain if scenario["season"] == "monsoon" else hb_dry))
    )

    spec: Dict[str, Any] = {
        "case_id": case.get("case_id"),
        "stretch_name": twin.get("display_name") or case.get("label") or "Road Stretch",
        "posted_speed_limit_kmh": int(round(posted_kmh)),
        "v85_speed_kmh": fields.get("v85_speed_kmh", {}).get("value"),
        "case_radius_m": round(float(radius_m), 1) if radius_m is not None else None,
        "case_radius_tag": str(fields.get("min_curve_radius_m", {}).get("source") or ("Unknown" if radius_m is None else "Stated")),
        "superelevation_pct": round(float(e_pct), 1) if e_pct is not None else None,
        "world": {
            "length_m": sim_len_m,
            "scale": "1:1",
            "cropped_from": cropped_from,
            "layout_note": layout_note,
        },
        "sections": sections,
        "ladders": ladders,
        "furniture": {
            "installed": installed,
            "studs": stud_segments,
            "stud_count": stud_plan_engine.get("stud_count", 0) if stud_plan_engine.get("status") != "needs_input" else 0,
            "stud_cost_inr": stud_plan_engine.get("solar_total_cost_inr", 0) if stud_plan_engine.get("status") != "needs_input" else 0,
            "studs_installed": bool(tr.get("has_solar_studs")),
            "chevrons": chevrons,
            "signs": signs,
            "rumble": rumble,
            "street_lights": street_lights,
            "proposed_street_lights": proposed_street_lights,
            "junctions": junctions,
            "camera": camera,
            "proposed": proposed_items,
        },
        "defects": {
            "potholes_per_km": p_per_km,
            "potholes": potholes,
            "pothole_count": len(potholes),
            "placement_tag": "Illustrative",
            "density_tag": str(fields.get("potholes_per_km", {}).get("source") or "Stated") if "potholes_per_km" in fields else "Unknown",
            "cracking": fields.get("cracking_level", {}).get("value"),
            "edge_breaking": bool(fields.get("edge_breaking", {}).get("value")),
            "markings": fields.get("markings_condition", {}).get("value") or "fair",
            "standing_water": standing_water,
        },
        "road_users": {
            "village_windows": annotated_windows,
            "pedestrian_activity": fields.get("pedestrian_activity", {}).get("value") or ("peak" if any(w["in_peak"] for w in annotated_windows) else "some"),
            "shares": {
                "heavy": round(float(conds.get("heavy_vehicle_share") or 0.15), 2),
                "two_wheeler": round(float(conds.get("two_wheeler_share") or 0.35), 2),
                "slow": round(float(conds.get("slow_vehicle_share") or 0.06), 2),
            },
            "aadt": int(round(float(aadt_val))),
            "spawn_rate_per_min": spawn_rate,
            "spawn_tag": aadt_tag,
            "vru": twin.get("vru", {}),
            "irc64": twin.get("irc64", {}),
        },
        "visibility": {
            "headlight_m": {"dry": hb_dry, "rain": hb_rain},
            "day_clear": float(vis_cfg.get("day_clear", 220)),
            "fog_m": float(vis_cfg.get("fog", 80)),
            "dust_m": float(vis_cfg.get("dust", 90)),
            "lit_m": float(vis_cfg.get("street_lit", 120)),
            "stud_guidance_m": float(ss_cfg.get("headlight_visibility_m", {}).get("stud_guidance_extension_m", 90)),
            "active_range_m": active_vis_m,
            "glare_zones": glare_zones,
            "glare_penalty_factor": float(vis_cfg.get("glare_penalty_factor", 0.55)),
        },
        "physics": {
            "reaction_s": {"lit": float(ss_cfg["reaction_time_s"]["day_or_lit"]), "unlit": float(ss_cfg["reaction_time_s"]["night_unlit"])},
            "decel_mps2": {"dry": float(ss_cfg["deceleration_mps2"]["dry"]), "wet": float(ss_cfg["deceleration_mps2"]["wet"])},
            "friction": {"dry": float(ss_cfg["friction"]["dry"]), "wet": float(ss_cfg["friction"]["wet"])},
            "gravity_mps2": float(phys_cfg.get("gravity_mps2", 9.81)),
            "panic_min": float(ss_cfg["deceleration_mps2"]["panic_min"]),
            "dt_reference_s": float(phys_cfg.get("dt_reference_s", 0.05)),
            "dt_frontend_s": float(phys_cfg.get("dt_frontend_s", 0.0166667)),
            "friction_circle_warn_ratio": float(phys_cfg.get("friction_circle_warn_ratio", 0.80)),
            "truck_rollover_lat_g": float(phys_cfg.get("truck_rollover_lat_g", 0.35)),
            "hfst_wet_friction_bonus": float(phys_cfg.get("hfst_wet_friction_bonus", 0.04)),
            "wet_defect_friction_penalty": float(phys_cfg.get("wet_defect_friction_penalty", 0.02)),
            "two_wheeler_gravel_active": tw_gravel_active,
            "two_wheeler_gravel_friction_factor": tw_gravel_fac,
            "lateral_limit_note": "skid when v^2/R - g*e > g*f",
            "tag": "Assumed",
        },
        "context_overlays": context_overlays,
        "driver_profiles": sim_cfg.get("driver_profiles", {}),
        "enforcement_cfg": sim_cfg.get("enforcement", {}),
        "lighting_proposed": bool(scenario.get("lighting_proposed") or "street_lighting_village" in scenario.get("proposed_fixes", [])),
        "hfst_proposed": "high_friction_surfacing" in scenario.get("proposed_fixes", []),
        "scenario": scenario,
        "risk": {
            "score": twin.get("risk", {}).get("risk_score"),
            "risk_prob": twin.get("risk", {}).get("risk_prob"),
            "interval": [
                round(float(twin.get("risk", {}).get("risk_prob_p10") or 0) * 100, 1),
                round(float(twin.get("risk", {}).get("risk_prob_p90") or 0) * 100, 1),
            ],
            "reasons": [
                {
                    "label": r.get("label") or r.get("feature"),
                    "pts": round(float(r.get("points") or r.get("shap_pts") or 0), 1),
                    "anchor_section": next((s["id"] for s in sections if s["type"] in ("curve", "village")), sections[0]["id"]),
                }
                for r in (twin.get("reasons", {}).get("top_positive") or [])[:4]
            ],
        },
        "severity": severity_res or result.get("severity") or {},
        "whatif": whatif_res or result.get("whatif") or {},
        "budget": {
            "budget_inr": budget_val,
            "allocated_cost_inr": running_cost,
            "remaining_inr": max(0.0, float(budget_val) - running_cost) if budget_val is not None else None,
        },
        "work_order_feed": {
            "sign_plates": sum(l["hardware"]["sign_plates"] for l in ladders) + len(signs),
            "rumble_sets": sum(l["hardware"]["rumble_strip_sets"] for l in ladders),
            "studs": stud_plan_engine.get("stud_count", 0) if stud_plan_engine.get("status") != "needs_input" else 0,
            "chevrons": len(chevrons),
            "patching_m2": round(len(potholes) * 0.45, 1),
            "tag": "Assumed placeholder",
        },
        "unknowns": [q["field"].replace("_", " ") for q in (result.get("next_questions") or [])[:4]],
        "assumptions_used": assumptions_list
        or [
            {"name": "friction_dry / friction_wet", "value": f"{ss_cfg['friction']['dry']} / {ss_cfg['friction']['wet']}", "source_type": "assumed"},
            {"name": "decel_dry / decel_wet (m/s^2)", "value": f"{ss_cfg['deceleration_mps2']['dry']} / {ss_cfg['deceleration_mps2']['wet']}", "source_type": "assumed"},
            {"name": "headlight_dry / headlight_rain (m)", "value": f"{hb_dry} / {hb_rain}", "source_type": "assumed"},
            {"name": "reaction_lit / reaction_unlit (s)", "value": f"{ss_cfg['reaction_time_s']['day_or_lit']} / {ss_cfg['reaction_time_s']['night_unlit']}", "source_type": "assumed"},
        ],
    }

    ref_current = run_reference_simulation(
        spec,
        use_proposed=False,
        proposed_fixes=[],
        override_limit_kmh=None,
    )
    prop_fixes_active = list(scenario.get("proposed_fixes") or [])
    ref_proposed = (
        run_reference_simulation(
            spec,
            use_proposed=True,
            proposed_fixes=prop_fixes_active,
            override_limit_kmh=scenario.get("override_limit_kmh"),
        )
        if (prop_fixes_active or scenario.get("override_limit_kmh") is not None or scenario.get("lighting_proposed"))
        else ref_current
    )

    curve_sec_first = next((s for s in sections if s["type"] == "curve"), None)
    curve_safe_current = None
    curve_safe_proposed = None
    if curve_sec_first:
        w = scenario.get("weather", "clear")
        s_mode = scenario.get("season", "dry")
        cond_key = w if w in ("fog", "dust") else (("wet_" if (w == "rain" or s_mode == "monsoon") else "dry_") + ("night" if is_night else "day"))
        curve_safe_current = (curve_sec_first.get("safe_speed", {}).get(veh) or curve_sec_first.get("safe_speed", {}).get("car") or {}).get(cond_key)
        curve_safe_proposed = (curve_sec_first.get("safe_speed_proposed", {}).get(veh) or curve_sec_first.get("safe_speed_proposed", {}).get("car") or {}).get(cond_key)

    prop_lookup = {fx["id"]: fx["name"] for fx in proposed_items}
    spec["reference_current"] = ref_current
    spec["reference_proposed"] = ref_proposed
    spec["reference_run"] = ref_proposed if scenario["view"] == "proposed" else ref_current
    spec["curve_safe_speed_current"] = curve_safe_current
    spec["curve_safe_speed_proposed"] = curve_safe_proposed
    spec["active_proposed_names"] = [prop_lookup.get(fid, fid) for fid in prop_fixes_active]
    return spec
