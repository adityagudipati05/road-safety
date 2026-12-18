"""Cause-matched, low-cost-first fix recommender grounded in config/fixes.yaml."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Dict, List

import yaml

from engine.decel_ladder import build_speed_step_ladder
from engine.safe_speed import compute_safe_speed_profile
from engine.stud_planner import compute_stud_plan
from engine.utils import as_bool, as_float, as_int

ROOT = Path(__file__).resolve().parent.parent
FIXES_CFG_PATH = ROOT / "config" / "fixes.yaml"


_FIXES_CFG_CACHE: Dict[str, Any] | None = None


def load_fixes_config() -> Dict[str, Any]:
    global _FIXES_CFG_CACHE
    if _FIXES_CFG_CACHE is None:
        with open(FIXES_CFG_PATH, "r", encoding="utf-8") as f:
            _FIXES_CFG_CACHE = yaml.safe_load(f)
    return _FIXES_CFG_CACHE


def _is_applicable(fix: Dict[str, Any], stretch: Dict[str, Any], safe_info: Dict[str, Any]) -> bool:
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

    is_curve = bool(safe_info["is_curve"])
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

    if cond.get("is_curve") and not is_curve:
        return False
    if cond.get("min_speed_drop_kmh") is not None:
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
        r = float(safe_info["curve_radius_m"])
        if not ((is_curve and r < 180) or (is_curve and terrain == "hilly")):
            return False
    return True


def _estimate_fix_cost_inr(
    fix: Dict[str, Any],
    stretch: Dict[str, Any],
    stud_plan: Dict[str, Any],
    ladder_info: Dict[str, Any],
) -> int:
    basis = fix["cost_basis"]
    unit_cost = float(fix["unit_cost_inr"])
    length_km = max(float(stretch.get("length_km") or 1.0), 0.2)
    jct = max(int(stretch.get("junction_count") or 1), 1)

    if basis == "fixed_per_stretch":
        return int(round(unit_cost))
    if basis == "stud_planner_reflective":
        return int(stud_plan["reflective_total_cost_inr"])
    if basis == "stud_planner_solar":
        return int(stud_plan["solar_total_cost_inr"])
    if basis == "per_curve_km_scaled":
        return int(round(unit_cost * min(max(length_km, 0.5), 1.5)))
    if basis == "per_approach_set":
        sets = 2 if bool(int(stretch.get("is_curve") or 0)) or int(stretch.get("junction_count") or 0) >= 2 else 1
        return int(round(unit_cost * sets))
    if basis == "decel_ladder":
        return max(int(ladder_info["hardware"]["estimated_cost_inr"]), int(round(unit_cost)))
    if basis == "per_junction":
        return int(round(unit_cost * min(jct, 4)))
    if basis == "per_km":
        return int(round(unit_cost * length_km))
    if basis == "per_km_capped":
        return int(round(unit_cost * min(length_km, 1.0)))
    return int(round(unit_cost))


def _target_share(target_key: str, stretch: Dict[str, Any], safe_info: Dict[str, Any]) -> tuple[float, str]:
    """Compute targeted crash share (using smoothed empirical share so 0-crash risky stretches stay estimable)."""
    tot = float(stretch.get("crashes_total") or 0.0)
    prior_night = 0.38 if not bool(int(stretch.get("street_lit") or 0)) else 0.25
    prior_wet = 0.22 if bool(int(stretch.get("drainage_poor") or 0)) else 0.12
    prior_vru = 0.45 if bool(int(stretch.get("village_crossing") or 0)) else 0.25

    def _smoothed(col: str, prior: float) -> float:
        val = float(stretch.get(col) or 0.0)
        return (val + 1.0 * prior) / (tot + 1.0)

    is_curve = bool(safe_info["is_curve"])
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
        vru_c = float(stretch.get("two_wheeler_crashes") or 0.0) + float(stretch.get("pedestrian_crashes") or 0.0)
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
) -> Dict[str, Any]:
    """Recommend cause-matched fixes sorted low-cost-first & efficiency-ranked."""
    fixes_cfg = fixes_cfg or load_fixes_config()
    safe_info = compute_safe_speed_profile(stretch, mode=mode, vehicle="car", night=True)
    stud_plan = compute_stud_plan(stretch, mode=mode, vehicle="car")
    ladder_info = build_speed_step_ladder(
        approach_speed_kmh=safe_info["posted_speed_limit_kmh"],
        target_safe_speed_kmh=safe_info["curve_safe_speed_kmh"] if safe_info["is_curve"] else safe_info["straight_safe_speed_kmh"],
        mode=mode,
        unlit_night=not bool(int(stretch.get("street_lit") or 0)),
    )

    # Expected baseline fatal/serious crashes per year: blend model probability & recent history
    p_fs = float(risk_prob if risk_prob is not None else stretch.get("risk_prob") or 0.25)
    hist_fs = float(stretch.get("fatal_serious_prev_3y") or 0.0) / 3.0
    curr_fs = float(stretch.get("fatal_serious_crashes") or 0.0)
    baseline_expected_fs = max(0.15, 0.55 * p_fs + 0.30 * hist_fs + 0.15 * curr_fs)

    # Determine SHAP driver boost for cause matching
    top_pos_feats = set()
    if shap_info:
        for item in shap_info.get("top_positive", []):
            top_pos_feats.add(str(item.get("feature", "")))

    recommended: List[Dict[str, Any]] = []
    for fix in fixes_cfg["fixes"]:
        if not _is_applicable(fix, stretch, safe_info):
            continue

        cost_inr = _estimate_fix_cost_inr(fix, stretch, stud_plan, ladder_info)
        share, cause_label = _target_share(fix["targets"], stretch, safe_info)
        red_pct = float(fix["crash_reduction_pct"])
        avoided_yr = round(baseline_expected_fs * share * red_pct, 4)
        efficiency = round(avoided_yr / max(cost_inr / 100000.0, 0.05), 4)

        # Cause alignment score (boost if SHAP highlighted matching drivers)
        cause_match_boost = 1.0
        fid = fix["id"]
        if fid in ("chevrons", "solar_studs", "reflective_studs", "street_lighting_village") and (
            {"night_share", "night_crashes", "unlit_village", "street_lit"} & top_pos_feats
        ):
            cause_match_boost = 1.25
        elif fid in ("speed_signs_and_curve_warning", "speed_step_ladder", "rumble_strips") and (
            {"speed_gap", "limit_exceeds_safe_speed", "overspeed_share", "v85_speed_kmh"} & top_pos_feats
        ):
            cause_match_boost = 1.25
        elif fid in ("village_crossing_calming", "shoulder_paving") and (
            {"village_crossing", "unlit_village", "unpaved_shoulder_village", "ped_share_crashes"} & top_pos_feats
        ):
            cause_match_boost = 1.25

        cost_lakh = cost_inr / 100000.0
        chain = f"{cause_label} -> {fix['short_name']} -> ₹{cost_lakh:.2f}L -> est. -{avoided_yr:.2f} FS crashes/yr (Assumed)"

        recommended.append(
            {
                "id": fid,
                "name": fix["name"],
                "short_name": fix["short_name"],
                "cost_inr": cost_inr,
                "cost_lakh": round(cost_lakh, 3),
                "targeted_cause": cause_label,
                "targeted_share": round(share, 3),
                "crash_reduction_pct": red_pct,
                "expected_fs_avoided_yr": avoided_yr,
                "efficiency_avoided_per_lakh": efficiency,
                "cause_match_score": round(efficiency * cause_match_boost, 4),
                "priority_cost_tier": int(fix.get("priority_cost_tier", 2)),
                "excludes": fix.get("excludes", []),
                "chain": chain,
                "tag": fix.get("tag", "Assumed"),
                "source": fix.get("source", fixes_cfg["default_source"]),
                "evidence_note": fix.get("evidence_note", ""),
            }
        )

    # Low-cost-first ordering: sort by (cost_tier, -cause_match_score, cost_inr)
    recommended.sort(key=lambda d: (d["priority_cost_tier"], -d["cause_match_score"], d["cost_inr"]))

    # Resolve mutual exclusions (e.g. keep solar_studs if fog/unlit curve, else cheapest)
    selected_clean: List[Dict[str, Any]] = []
    excluded_ids = set()
    # If solar_studs is higher cause_match or fog corridor, prefer solar over reflective; otherwise keep cheapest non-excluded
    fog = bool(int(stretch.get("fog_dust_corridor") or 0))
    for item in recommended:
        if item["id"] in excluded_ids:
            continue
        if item["id"] == "reflective_studs" and (fog or safe_info["is_curve"]):
            continue
        selected_clean.append(item)
        for ex in item["excludes"]:
            excluded_ids.add(ex)

    # Aggregate low-cost bundle (top up to 3 non-conflicting low-cost/medium fixes)
    bundle = selected_clean[:3]
    # Diminishing combined reduction cap at 60% of baseline_expected_fs
    bundle_cost = sum(x["cost_inr"] for x in bundle)
    raw_avoided = sum(x["expected_fs_avoided_yr"] for x in bundle)
    bundle_avoided = round(min(raw_avoided, baseline_expected_fs * 0.60), 4)

    return {
        "baseline_expected_fs_yr": round(baseline_expected_fs, 4),
        "recommended_fixes": selected_clean,
        "all_applicable_fixes": recommended,
        "default_bundle": {
            "fix_ids": [x["id"] for x in bundle],
            "fix_names": [x["short_name"] for x in bundle],
            "total_cost_inr": bundle_cost,
            "expected_fs_avoided_yr": bundle_avoided,
        },
        "tag": "Assumed",
    }
