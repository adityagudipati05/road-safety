"""Cause-matched, low-cost-first fix recommender with optional config/sor_costs.csv override."""

from __future__ import annotations

import csv
from pathlib import Path
from typing import Any, Dict, List

import yaml

from engine.decel_ladder import build_speed_step_ladder
from engine.safe_speed import compute_safe_speed_profile, load_safespeed_config
from engine.stud_planner import compute_stud_plan
from engine.utils import as_bool, as_float, as_int, is_missing

ROOT = Path(__file__).resolve().parent.parent
FIXES_CFG_PATH = ROOT / "config" / "fixes.yaml"
APP_CFG_PATH = ROOT / "config" / "app.yaml"
SOR_CSV_PATH = ROOT / "config" / "sor_costs.csv"

_FIXES_CFG_CACHE: Dict[str, Any] | None = None
_APP_CFG_CACHE: Dict[str, Any] | None = None


def load_fixes_config() -> Dict[str, Any]:
    global _FIXES_CFG_CACHE
    if _FIXES_CFG_CACHE is None:
        with open(FIXES_CFG_PATH, "r", encoding="utf-8") as f:
            _FIXES_CFG_CACHE = yaml.safe_load(f)
    return _FIXES_CFG_CACHE


def _load_app_config() -> Dict[str, Any]:
    global _APP_CFG_CACHE
    if _APP_CFG_CACHE is None:
        with open(APP_CFG_PATH, "r", encoding="utf-8") as f:
            _APP_CFG_CACHE = yaml.safe_load(f)
    return _APP_CFG_CACHE


def load_sor_overrides() -> Dict[str, Dict[str, Any]]:
    """Load real PWD Schedule of Rates overrides if config/sor_costs.csv exists (never invented)."""
    if not SOR_CSV_PATH.exists():
        return {}
    out: Dict[str, Dict[str, Any]] = {}
    with open(SOR_CSV_PATH, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            item = (row.get("item") or "").strip()
            if item and row.get("rate_inr"):
                out[item] = {
                    "rate_inr": float(row["rate_inr"]),
                    "district": row.get("district", ""),
                    "sor_year": row.get("sor_year", ""),
                    "source": row.get("source", "PWD SOR"),
                }
    return out


def compute_lifecycle_metrics(
    initial_cost_inr: int | None,
    avoided_fs_yr: float,
    fix: Dict[str, Any],
) -> Dict[str, Any]:
    """Compute F8 Assumed life-cycle cost and FS avoided per lakh per year."""
    life_yrs = max(1.0, float(fix.get("service_life_years", 5)))
    maint_pct = float(fix.get("annual_maintenance_pct", 0.05))
    loss_pct = float(fix.get("loss_pct_per_year", 0.02))
    if initial_cost_inr is None:
        return {
            "service_life_years": int(round(life_yrs)),
            "annual_maintenance_pct": maint_pct,
            "loss_pct_per_year": loss_pct,
            "annualised_cost_inr": None,
            "cost_per_protected_year_inr": None,
            "avoided_fs_per_lakh_per_year": None,
            "tag": "Assumed",
        }
    total_over_life = float(initial_cost_inr) * (1.0 + (maint_pct + loss_pct) * life_yrs)
    annualised = int(round(total_over_life / life_yrs))
    eff_per_lakh_yr = round(avoided_fs_yr / max(annualised / 100000.0, 0.05), 4)
    return {
        "service_life_years": int(round(life_yrs)),
        "annual_maintenance_pct": maint_pct,
        "loss_pct_per_year": loss_pct,
        "annualised_cost_inr": annualised,
        "cost_per_protected_year_inr": annualised,
        "avoided_fs_per_lakh_per_year": eff_per_lakh_yr,
        "tag": "Assumed",
    }


def _is_applicable(
    fix: Dict[str, Any],
    stretch: Dict[str, Any],
    safe_info: Dict[str, Any],
    ss_cfg: Dict[str, Any] | None = None,
    app_cfg: Dict[str, Any] | None = None,
) -> bool:
    flag = fix.get("already_flag")
    if flag:
        if flag == "is_hfst_surface":
            if str(stretch.get("surface_type") or "") == "bitumen_hfst":
                return False
        elif as_bool(stretch.get(flag), False):
            return False

    cond = fix.get("applicable_if", {})
    if cond.get("always"):
        return True

    ss_cfg = ss_cfg or load_safespeed_config()
    app_cfg = app_cfg or _load_app_config()

    is_curve = bool(safe_info.get("is_curve"))
    unlit = not as_bool(stretch.get("street_lit"), False)
    village = as_bool(stretch.get("village_crossing"), False)
    jct = as_int(stretch.get("junction_count"), 0)
    drain_poor = as_bool(stretch.get("drainage_poor"), False)
    fog = as_bool(stretch.get("fog_dust_corridor"), False) or as_int(stretch.get("fog_dust_crashes"), 0) > 0
    crest = as_bool(stretch.get("blind_crest"), False)
    lane_cfg = str(stretch.get("lane_config") or "two_lane")
    sh_paved = as_bool(stretch.get("shoulder_paved"), False)
    terrain = str(stretch.get("terrain") or "plain")
    crashes_tot = max(as_float(stretch.get("crashes_total"), 0.0), 1.0)
    night_share = as_float(stretch.get("night_crashes"), 0.0) / crashes_tot
    wet_share = as_float(stretch.get("wet_crashes"), 0.0) / crashes_tot
    rain = as_float(stretch.get("annual_rainfall_mm"), 950.0)

    # Defect-based applicability (§15)
    potholes = stretch.get("potholes_per_km")
    cracking = stretch.get("cracking_level")
    rutting = stretch.get("rutting_depth_cm")
    markings = stretch.get("markings_condition")
    edge_break = as_bool(stretch.get("edge_breaking"), False)
    edge_drop = stretch.get("edge_dropoff_cm")

    if cond.get("has_potholes") and not (potholes is not None and float(potholes) > 0):
        return False
    if cond.get("has_cracking") and cracking not in ("some", "alligator"):
        return False
    if cond.get("faded_markings") and markings not in ("faded", "none"):
        return False
    if cond.get("edge_defect") and not (edge_break or (edge_drop is not None and float(edge_drop) >= 5.0)):
        return False
    if cond.get("severe_surface_distress") and not (
        cracking == "alligator"
        or (rutting is not None and float(rutting) >= 2.5)
        or (potholes is not None and float(potholes) > 5)
    ):
        return False

    # F4: Animal crossing corridor (context-stated only)
    if cond.get("animal_crossing_corridor") and not as_bool(stretch.get("animal_crossing_corridor"), False):
        return False

    # F5: Bus stop & safe pull-off (context-stated only)
    if cond.get("has_informal_bus_stop"):
        has_stop = (
            as_bool(stretch.get("informal_bus_stop_in_lane"), False)
            or as_bool(stretch.get("bus_stop_on_curve_or_crest"), False)
            or (stretch.get("bus_stop_count") is not None and float(stretch.get("bus_stop_count")) > 0)
        )
        if not has_stop:
            return False

    # F6: Two-wheeler loose gravel & agricultural turn-offs (stated field AND two_wheeler_share > threshold)
    if cond.get("gravel_two_wheeler_skid"):
        gravel_stated = as_bool(stretch.get("loose_gravel_or_mud_near_junction"), False) or as_bool(
            stretch.get("agricultural_turnoffs"), False
        )
        tw_share = stretch.get("two_wheeler_share")
        tw_thresh = float(ss_cfg.get("two_wheeler_gravel", {}).get("two_wheeler_share_threshold", 0.25))
        if not (gravel_stated and tw_share is not None and float(tw_share) > tw_thresh):
            return False

    # F7: Slow-vehicle conspicuity drive (existing slow_vehicle_share & night_share above config thresholds)
    if cond.get("slow_vehicle_night_conspicuity"):
        sv_cfg = app_cfg.get("slow_vehicle_conspicuity", {})
        min_slow = float(sv_cfg.get("min_slow_vehicle_share", 0.08))
        min_night = float(sv_cfg.get("min_night_share", 0.25))
        slow_val = stretch.get("slow_vehicle_share")
        if slow_val is None or float(slow_val) <= min_slow or night_share <= min_night:
            return False

    if cond.get("is_curve") and not is_curve:
        return False
    if cond.get("min_speed_drop_kmh") is not None:
        if safe_info.get("status") == "needs_input":
            return False
        drop = float(safe_info["posted_speed_limit_kmh"]) - float(safe_info["curve_safe_speed_kmh"])
        if drop < float(cond["min_speed_drop_kmh"]):
            return False
    if cond.get("min_night_share") is not None and night_share < float(cond["min_night_share"]):
        return False
    if cond.get("unlit_or_curve") and not (unlit or is_curve):
        return False
    if cond.get("unlit_or_curve_or_night") and not (unlit or is_curve or night_share >= 0.25):
        return False
    if cond.get("curve_or_junction_or_village") and not (is_curve or jct >= 1 or village):
        return False
    if cond.get("village_crossing") and not village:
        return False
    if cond.get("min_junctions") is not None and jct < int(cond["min_junctions"]):
        return False
    if cond.get("fog_dust_corridor") and not fog:
        return False
    if cond.get("blind_crest") and not crest:
        return False
    if cond.get("not_four_lane_divided") and lane_cfg == "four_lane_divided":
        return False
    if cond.get("curve_or_wet_prone") and not (is_curve or wet_share >= 0.15 or (drain_poor and rain >= 1000)):
        return False
    if cond.get("drainage_poor") and not drain_poor:
        return False
    if cond.get("unlit") and not unlit:
        return False
    if cond.get("village_or_high_night") and not (village or night_share >= 0.35):
        return False
    if cond.get("unpaved_shoulder") and sh_paved:
        return False
    if cond.get("sharp_curve_or_hilly"):
        r = safe_info.get("curve_radius_m")
        if r is None:
            return False
        if not ((is_curve and float(r) < 180) or (is_curve and terrain == "hilly")):
            return False
    return True


def _estimate_fix_cost_inr(
    fix: Dict[str, Any],
    unit_cost_override: float | None,
    stretch: Dict[str, Any],
    stud_plan: Dict[str, Any],
    ladder_info: Dict[str, Any],
) -> tuple[int | None, str, str | None]:
    basis = fix["cost_basis"]
    unit_cost = float(unit_cost_override if unit_cost_override is not None else fix["unit_cost_inr"])
    length_km = max(as_float(stretch.get("length_km"), 1.0), 0.2)
    jct = max(as_int(stretch.get("junction_count"), 1), 1)

    if basis == "per_village":
        vc_raw = stretch.get("village_count")
        if is_missing(vc_raw) or float(vc_raw) <= 0:
            return None, "needs_input", "village_count"
        return int(round(unit_cost * int(round(float(vc_raw))))), "ok", None

    if basis == "per_bus_stop":
        bc_raw = stretch.get("bus_stop_count")
        if is_missing(bc_raw) or float(bc_raw) <= 0:
            return None, "needs_input", "bus_stop_count"
        b_cnt = max(as_int(bc_raw, 1), 1)
        return int(round(unit_cost * min(b_cnt, 10))), "ok", None
    if basis == "fixed_per_stretch":
        return int(round(unit_cost)), "ok", None
    if basis == "stud_planner_reflective":
        return int(stud_plan.get("reflective_total_cost_inr", unit_cost * 168)), "ok", None
    if basis == "stud_planner_solar":
        return int(stud_plan.get("solar_total_cost_inr", unit_cost * 168)), "ok", None
    if basis == "per_curve_km_scaled":
        return int(round(unit_cost * min(max(length_km, 0.5), 1.5))), "ok", None
    if basis == "per_approach_set":
        sets = 2 if as_bool(stretch.get("is_curve"), False) or jct >= 2 else 1
        return int(round(unit_cost * sets)), "ok", None
    if basis == "decel_ladder":
        hw_cost = ladder_info.get("hardware", {}).get("estimated_cost_inr", 0)
        return max(int(hw_cost), int(round(unit_cost))), "ok", None
    if basis == "per_junction":
        return int(round(unit_cost * min(jct, 4))), "ok", None
    if basis == "per_km":
        return int(round(unit_cost * length_km)), "ok", None
    if basis == "per_km_capped":
        return int(round(unit_cost * min(length_km, 1.0))), "ok", None
    return int(round(unit_cost)), "ok", None


def _target_share(target_key: str, stretch: Dict[str, Any], safe_info: Dict[str, Any]) -> tuple[float, str]:
    tot = as_float(stretch.get("crashes_total"), 0.0)
    prior_night = 0.38 if not as_bool(stretch.get("street_lit"), False) else 0.25
    prior_wet = 0.22 if as_bool(stretch.get("drainage_poor"), False) else 0.12
    prior_vru = 0.45 if as_bool(stretch.get("village_crossing"), False) else 0.25

    def _smoothed(col: str, prior: float) -> float:
        val = as_float(stretch.get(col), 0.0)
        return (val + 1.0 * prior) / (tot + 1.0)

    is_curve = bool(safe_info.get("is_curve"))
    if target_key == "all_crashes":
        return 1.0, "All crash types"
    if target_key == "night_crashes":
        return _smoothed("night_crashes", prior_night), "Night crashes"
    if target_key == "night_crashes_curve":
        return (_smoothed("night_crashes", prior_night) if is_curve else 0.0), "Night crashes on curve"
    if target_key == "wet_crashes":
        return _smoothed("wet_crashes", prior_wet), "Wet-road crashes"
    if target_key == "wet_crashes_curve":
        return (_smoothed("wet_crashes", prior_wet) if is_curve else 0.0), "Wet crashes on curve"
    if target_key == "fog_dust_crashes":
        return max(_smoothed("fog_dust_crashes", 0.20), 0.15), "Fog/dust visibility crashes"
    if target_key == "vru_crashes":
        vru_c = as_float(stretch.get("two_wheeler_crashes"), 0.0) + as_float(stretch.get("pedestrian_crashes"), 0.0)
        return (vru_c + 1.0 * prior_vru) / (tot + 1.0), "Two-wheeler & pedestrian crashes"
    if target_key == "overspeed_crashes_curve":
        return (_smoothed("overspeed_crashes", 0.65) if is_curve else 0.0), "Over-speeding on sharp curve"
    if target_key == "fatal_serious_curve":
        return (1.0 if is_curve else 0.0), "Severe run-off-road crashes on curve"
    return 1.0, "All crash types"


def recommend_fixes(
    stretch: Dict[str, Any],
    shap_info: Dict[str, Any] | None = None,
    risk_prob: float | None = None,
    mode: str = "dry",
    fixes_cfg: Dict[str, Any] | None = None,
    off_grid_only: bool | None = None,
    rank_by_lifecycle: bool = False,
) -> Dict[str, Any]:
    """Recommend cause-matched fixes sorted low-cost-first & efficiency-ranked."""
    if is_missing(stretch.get("length_km")) or is_missing(stretch.get("posted_speed_limit_kmh")):
        missing = [k for k in ("length_km", "posted_speed_limit_kmh") if is_missing(stretch.get(k))]
        return {
            "status": "needs_input",
            "missing": missing,
            "recommended_fixes": [],
            "vehicle_side_fixes": [],
            "excluded_off_grid": [],
            "off_grid_mode": False,
            "default_bundle": {"fix_ids": [], "fix_names": [], "total_cost_inr": 0, "expected_fs_avoided_yr": 0.0},
        }

    fixes_cfg = fixes_cfg or load_fixes_config()
    ss_cfg = load_safespeed_config()
    app_cfg = _load_app_config()
    sor_map = load_sor_overrides()

    off_grid_active = bool(off_grid_only) if off_grid_only is not None else as_bool(stretch.get("off_grid_mode"), False)

    safe_info = compute_safe_speed_profile(stretch, mode=mode, vehicle="car", night=True, cfg=ss_cfg)
    if safe_info.get("status") == "needs_input":
        safe_info = {
            "is_curve": as_bool(stretch.get("is_curve"), False),
            "posted_speed_limit_kmh": as_float(stretch.get("posted_speed_limit_kmh"), 60.0),
            "curve_safe_speed_kmh": as_float(stretch.get("posted_speed_limit_kmh"), 60.0),
            "straight_safe_speed_kmh": as_float(stretch.get("posted_speed_limit_kmh"), 60.0),
            "curve_radius_m": stretch.get("min_curve_radius_m"),
        }

    stud_plan = compute_stud_plan(stretch, mode=mode, vehicle="car", cfg=ss_cfg)
    ladder_info = build_speed_step_ladder(
        approach_speed_kmh=safe_info["posted_speed_limit_kmh"],
        target_safe_speed_kmh=safe_info["curve_safe_speed_kmh"] if safe_info["is_curve"] else safe_info["straight_safe_speed_kmh"],
        mode=mode,
        unlit_night=not as_bool(stretch.get("street_lit"), False),
        cfg=ss_cfg,
    )

    p_fs = float(risk_prob if risk_prob is not None else stretch.get("risk_prob") or 0.25)
    hist_fs = as_float(stretch.get("fatal_serious_prev_3y"), 0.0) / 3.0
    curr_fs = as_float(stretch.get("fatal_serious_crashes"), 0.0)
    baseline_expected_fs = max(0.15, 0.55 * p_fs + 0.30 * hist_fs + 0.15 * curr_fs)

    top_pos_feats = set()
    if shap_info:
        for item in shap_info.get("top_positive", []):
            top_pos_feats.add(str(item.get("feature", "")))

    recommended: List[Dict[str, Any]] = []
    vehicle_side_fixes: List[Dict[str, Any]] = []
    excluded_off_grid: List[Dict[str, Any]] = []

    for fix in fixes_cfg["fixes"]:
        if not _is_applicable(fix, stretch, safe_info, ss_cfg=ss_cfg, app_cfg=app_cfg):
            continue

        fid = fix["id"]
        sor_entry = sor_map.get(fid)
        cost_source_type = "local_SOR" if sor_entry else fix.get("source_type", "assumed")
        cost_citation = sor_entry["source"] if sor_entry else fix.get("citation", fixes_cfg["default_source"])
        cost_inr, cost_status, missing_input = _estimate_fix_cost_inr(
            fix, sor_entry["rate_inr"] if sor_entry else None, stretch, stud_plan, ladder_info
        )

        share, cause_label = _target_share(fix["targets"], stretch, safe_info)
        red_pct = float(fix["crash_reduction_pct"])
        avoided_yr = round(baseline_expected_fs * share * red_pct, 4)
        efficiency = round(avoided_yr / max((cost_inr or 0) / 100000.0, 0.05), 4) if cost_inr is not None else 0.0

        cause_match_boost = 1.0
        if fid in ("chevrons", "solar_studs", "reflective_studs", "street_lighting_village") and (
            {"night_share", "night_crashes", "unlit_village", "street_lit"} & top_pos_feats
        ):
            cause_match_boost = 1.25
        elif fid in ("speed_signs_and_curve_warning", "speed_step_ladder", "rumble_strips") and (
            {"speed_gap", "limit_exceeds_safe_speed", "overspeed_share", "v85_speed_kmh"} & top_pos_feats
        ):
            cause_match_boost = 1.25
        elif fid in ("village_crossing_calming", "shoulder_paving", "pothole_patching") and (
            {"village_crossing", "unlit_village", "unpaved_shoulder_village", "ped_share_crashes"} & top_pos_feats
        ):
            cause_match_boost = 1.25

        cost_lakh = (cost_inr / 100000.0) if cost_inr is not None else None
        cost_label = "SOR" if sor_entry else "Assumed placeholder"
        cost_str = f"₹{cost_lakh:.2f}L ({cost_label})" if cost_lakh is not None else f"Needs input ({missing_input})"
        chain = f"{cause_label} -> {fix['short_name']} -> {cost_str} -> est. -{avoided_yr:.2f} FS crashes/yr (Assumed)"

        lifecycle = compute_lifecycle_metrics(cost_inr, avoided_yr, fix)
        og_compat = bool(fix.get("off_grid_compatible", True))
        needs_net = bool(fix.get("needs_network", False))
        maint_burden = str(fix.get("maintenance_burden", "low"))

        entry = {
            "id": fid,
            "name": fix["name"],
            "short_name": fix["short_name"],
            "unit_cost_inr": int(round(float(sor_entry["rate_inr"] if sor_entry else fix["unit_cost_inr"]))),
            "cost_inr": cost_inr,
            "cost_lakh": round(cost_lakh, 3) if cost_lakh is not None else None,
            "cost_status": cost_status,
            "missing_input": missing_input,
            "needs_input_field": missing_input,
            "village_count": int(round(float(stretch["village_count"]))) if not is_missing(stretch.get("village_count")) else None,
            "cost_source_type": cost_source_type,
            "effect_source_type": fix.get("source_type", "assumed"),
            "citation": cost_citation,
            "targeted_cause": cause_label,
            "targeted_share": round(share, 3),
            "crash_reduction_pct": red_pct,
            "expected_fs_avoided_yr": avoided_yr,
            "efficiency_avoided_per_lakh": efficiency,
            "cause_match_score": round(efficiency * cause_match_boost, 4),
            "priority_cost_tier": int(fix.get("priority_cost_tier", 2)),
            "excludes": fix.get("excludes", []),
            "chain": chain,
            "off_grid_compatible": og_compat,
            "maintenance_burden": maint_burden,
            "needs_network": needs_net,
            "off_grid_reason": fix.get("off_grid_reason"),
            "is_vehicle_side": bool(fix.get("is_vehicle_side", False)),
            "vehicle_side_label": fix.get("vehicle_side_label"),
            "service_life_years": lifecycle["service_life_years"],
            "annual_maintenance_pct": lifecycle["annual_maintenance_pct"],
            "loss_pct_per_year": lifecycle["loss_pct_per_year"],
            "annualised_cost_inr": lifecycle["annualised_cost_inr"],
            "cost_per_protected_year_inr": lifecycle["cost_per_protected_year_inr"],
            "avoided_fs_per_lakh_per_year": lifecycle["avoided_fs_per_lakh_per_year"],
            "lifecycle": lifecycle,
            "tag": "Assumed",
            "source": cost_citation,
            "evidence_note": cost_citation,
        }

        if entry["is_vehicle_side"]:
            vehicle_side_fixes.append(entry)
            continue

        if not (og_compat and not needs_net) and off_grid_active:
            excluded_off_grid.append(
                {
                    "id": fid,
                    "name": fix["name"],
                    "reason": fix.get("off_grid_reason") or (
                        "Requires network connectivity" if needs_net else "Requires powered equipment or heavy electrical maintenance"
                    ),
                    "maintenance_burden": maint_burden,
                }
            )
            continue

        recommended.append(entry)

    recommended.sort(key=lambda d: (d["priority_cost_tier"], -d["cause_match_score"], d["cost_inr"] or 0))

    selected_clean: List[Dict[str, Any]] = []
    excluded_ids = set()
    fog = as_bool(stretch.get("fog_dust_corridor"), False)
    for item in recommended:
        if item["id"] in excluded_ids:
            continue
        if item["id"] == "reflective_studs" and (fog or safe_info.get("is_curve")):
            continue
        selected_clean.append(item)
        for ex in item["excludes"]:
            excluded_ids.add(ex)

    lifecycle_ranked = sorted(
        selected_clean,
        key=lambda d: (-(d.get("avoided_fs_per_lakh_per_year") or 0.0), d.get("annualised_cost_inr") or 0),
    )

    if rank_by_lifecycle:
        selected_clean = lifecycle_ranked

    bundle = selected_clean[:3]
    bundle_cost = sum(int(x["cost_inr"] or 0) for x in bundle)
    raw_avoided = sum(x["expected_fs_avoided_yr"] for x in bundle)
    bundle_avoided = round(min(raw_avoided, baseline_expected_fs * 0.60), 4)

    return {
        "status": "ok",
        "baseline_expected_fs_yr": round(baseline_expected_fs, 4),
        "recommended_fixes": selected_clean,
        "recommended_fixes_by_lifecycle": lifecycle_ranked,
        "vehicle_side_fixes": vehicle_side_fixes,
        "all_applicable_fixes": recommended,
        "off_grid_mode": off_grid_active,
        "excluded_off_grid": excluded_off_grid,
        "default_bundle": {
            "fix_ids": [x["id"] for x in bundle],
            "fix_names": [x["short_name"] for x in bundle],
            "total_cost_inr": bundle_cost,
            "expected_fs_avoided_yr": bundle_avoided,
        },
        "tag": "Assumed",
    }
