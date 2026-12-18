"""What-if simulator & Monsoon Mode risk switcher."""

from __future__ import annotations

import copy
from pathlib import Path
from typing import Any, Dict, List

import pandas as pd
import yaml

from engine.decel_ladder import build_speed_step_ladder
from engine.fix_recommender import load_fixes_config, recommend_fixes
from engine.safe_speed import compute_safe_speed_profile
from engine.stud_planner import compute_stud_plan
from engine.validator import validate_and_clamp_twin_params
from engine.utils import as_bool, as_float

ROOT = Path(__file__).resolve().parent.parent
APP_CFG_PATH = ROOT / "config" / "app.yaml"


_MONSOON_CFG_CACHE: Dict[str, Any] | None = None


def load_monsoon_config() -> Dict[str, Any]:
    global _MONSOON_CFG_CACHE
    if _MONSOON_CFG_CACHE is None:
        with open(APP_CFG_PATH, "r", encoding="utf-8") as f:
            _MONSOON_CFG_CACHE = yaml.safe_load(f)["monsoon"]
    return _MONSOON_CFG_CACHE


def compute_monsoon_score(
    row: Dict[str, Any],
    dry_prob: float,
    dry_score: int,
    pipe: Any,
    monsoon_cfg: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Re-score stretch under monsoon feature shifts + documented wet-skid curve adjustment (Assumed)."""
    monsoon_cfg = monsoon_cfg or load_monsoon_config()
    shifted = dict(row)
    rain = float(shifted.get("annual_rainfall_mm") or 950.0)
    shifted["annual_rainfall_mm"] = max(rain * 1.45, float(monsoon_cfg["rainfall_norm_mm"]))

    crashes_tot = max(float(shifted.get("crashes_total") or 0.0), 1.0)
    wet_crashes = float(shifted.get("wet_crashes") or 0.0)
    wet_share = wet_crashes / crashes_tot
    drain_poor = as_bool(shifted.get("drainage_poor"), False)
    is_curve = as_bool(shifted.get("is_curve"), False)

    # Boost wet crashes slightly in shifted scenario input so wet_share & wet_x_poor_surface reflect monsoon exposure
    shifted["wet_crashes"] = max(wet_crashes, round(crashes_tot * min(0.6, wet_share + 0.15), 2))
    df_shifted = pd.DataFrame([shifted])
    model_monsoon_prob = float(pipe.predict_proba(df_shifted)[0])

    # Documented Assumed seasonal multiplier using stretch's own wet_share, drainage_poor, and curve flag
    mult = (
        1.0
        + float(monsoon_cfg["wet_share_multiplier"]) * wet_share
        + (float(monsoon_cfg["drainage_poor_multiplier"]) if drain_poor else 0.0)
        + (float(monsoon_cfg["curve_wet_multiplier"]) if is_curve and (wet_share > 0.1 or drain_poor) else 0.0)
    )
    monsoon_prob = min(0.98, max(dry_prob, model_monsoon_prob) * mult)
    monsoon_score = int(pipe.calibrator.to_risk_score(pd.Series([monsoon_prob]).to_numpy())[0])

    return {
        "monsoon_prob": round(monsoon_prob, 4),
        "monsoon_risk_score": monsoon_score,
        "score_delta": monsoon_score - dry_score,
        "multiplier_applied": round(mult, 3),
        "tag": "Assumed",
    }


def run_whatif_simulation(
    raw_stretch: Dict[str, Any],
    edits: Dict[str, Any],
    pipe: Any,
    fixes_cfg: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Apply parameter/treatment edits, validate, re-run full pipeline, and compare model vs config deltas."""
    fixes_cfg = fixes_cfg or load_fixes_config()
    mode = str(edits.get("mode", "dry"))

    # Baseline
    base_clean, _ = validate_and_clamp_twin_params(raw_stretch)
    df_base = pd.DataFrame([base_clean])
    base_prob = float(pipe.predict_proba(df_base)[0])
    base_score = int(pipe.calibrator.to_risk_score(pd.Series([base_prob]).to_numpy())[0])
    if mode == "monsoon":
        m_base = compute_monsoon_score(base_clean, base_prob, base_score, pipe)
        base_prob = m_base["monsoon_prob"]
        base_score = m_base["monsoon_risk_score"]
    base_safe = compute_safe_speed_profile(base_clean, mode=mode, vehicle="car", night=True)

    # Apply edits
    edited = copy.deepcopy(base_clean)
    editable_fields = [
        "posted_speed_limit_kmh",
        "street_lit",
        "surface_type",
        "shoulder_paved",
        "has_solar_studs",
        "has_chevrons",
        "has_rumble_strips",
        "has_speed_signs",
        "drainage_poor",
        "superelevation_pct",
    ]
    for field in editable_fields:
        if field in edits and edits[field] is not None:
            edited[field] = edits[field]

    edited_clean, warnings = validate_and_clamp_twin_params(edited)
    df_after = pd.DataFrame([edited_clean])
    model_after_prob = float(pipe.predict_proba(df_after)[0])
    model_after_score = int(pipe.calibrator.to_risk_score(pd.Series([model_after_prob]).to_numpy())[0])
    if mode == "monsoon":
        m_after = compute_monsoon_score(edited_clean, model_after_prob, model_after_score, pipe)
        model_after_prob = m_after["monsoon_prob"]
        model_after_score = m_after["monsoon_risk_score"]
    after_safe = compute_safe_speed_profile(edited_clean, mode=mode, vehicle="car", night=True)

    # Authoritative config-based effect size calculation for newly toggled treatments
    fix_map = {f["id"]: f for f in fixes_cfg["fixes"]}
    added_fixes: List[Dict[str, Any]] = []
    stud_plan = compute_stud_plan(edited_clean, mode=mode, vehicle="car")
    ladder = build_speed_step_ladder(
        after_safe["posted_speed_limit_kmh"],
        after_safe["curve_safe_speed_kmh"] if after_safe["is_curve"] else after_safe["straight_safe_speed_kmh"],
        mode=mode,
        unlit_night=not bool(int(edited_clean.get("street_lit") or 0)),
    )

    crashes_tot = max(float(base_clean.get("crashes_total") or 0.0), 1.0)
    night_share = (float(base_clean.get("night_crashes") or 0.0) + 0.38) / (crashes_tot + 1.0)
    wet_share = (float(base_clean.get("wet_crashes") or 0.0) + 0.12) / (crashes_tot + 1.0)

    def _add_if_toggled(flag_key: str, fix_id: str, share: float, cost_override: int | None = None):
        was = bool(int(base_clean.get(flag_key) or 0))
        now = bool(int(edited_clean.get(flag_key) or 0))
        if not was and now and fix_id in fix_map:
            f = fix_map[fix_id]
            cost = cost_override if cost_override is not None else int(f["unit_cost_inr"])
            added_fixes.append(
                {
                    "id": fix_id,
                    "name": f["short_name"],
                    "reduction_pct": float(f["crash_reduction_pct"]),
                    "targeted_share": share,
                    "effective_reduction": float(f["crash_reduction_pct"]) * share,
                    "cost_inr": cost,
                }
            )

    _add_if_toggled("has_solar_studs", "solar_studs", night_share, stud_plan["solar_total_cost_inr"])
    _add_if_toggled("has_chevrons", "chevrons", night_share if after_safe["is_curve"] else 0.0)
    _add_if_toggled("has_rumble_strips", "rumble_strips", 1.0)
    _add_if_toggled("has_speed_signs", "speed_signs_and_curve_warning", 1.0)
    _add_if_toggled("street_lit", "street_lighting_village", night_share)
    _add_if_toggled("shoulder_paved", "shoulder_paving", 0.45)

    # Drainage & HFST edits
    if bool(int(base_clean.get("drainage_poor") or 0)) and not bool(int(edited_clean.get("drainage_poor") or 0)):
        f = fix_map["drainage_improvement"]
        added_fixes.append(
            {
                "id": "drainage_improvement",
                "name": f["short_name"],
                "reduction_pct": float(f["crash_reduction_pct"]),
                "targeted_share": wet_share,
                "effective_reduction": float(f["crash_reduction_pct"]) * wet_share,
                "cost_inr": int(float(f["unit_cost_inr"]) * max(float(edited_clean.get("length_km") or 1.0), 0.5)),
            }
        )
    if str(base_clean.get("surface_type")) != "bitumen_hfst" and str(edited_clean.get("surface_type")) == "bitumen_hfst":
        f = fix_map["high_friction_surfacing"]
        added_fixes.append(
            {
                "id": "high_friction_surfacing",
                "name": f["short_name"],
                "reduction_pct": float(f["crash_reduction_pct"]),
                "targeted_share": wet_share if after_safe["is_curve"] else 0.15,
                "effective_reduction": float(f["crash_reduction_pct"]) * (wet_share if after_safe["is_curve"] else 0.15),
                "cost_inr": int(float(f["unit_cost_inr"]) * min(float(edited_clean.get("length_km") or 1.0), 1.0)),
            }
        )

    # Speed limit reduction effect (config-assumed power-law approximation if lowered)
    base_spd = as_float(base_clean.get("posted_speed_limit_kmh"), 0.0)
    edit_spd = as_float(edited_clean.get("posted_speed_limit_kmh"), 0.0)
    speed_drop = (base_spd - edit_spd) if (base_spd > 0 and edit_spd > 0) else 0.0
    speed_eff_red = min(0.25, max(0.0, speed_drop * 0.008)) if speed_drop > 0 else 0.0

    # Combined multiplicative survival factor from config effect sizes
    survival = 1.0 - speed_eff_red
    for af in added_fixes:
        survival *= max(0.4, 1.0 - af["effective_reduction"])
    config_after_prob = round(max(0.01, base_prob * survival), 4)
    config_after_score = int(pipe.calibrator.to_risk_score(pd.Series([config_after_prob]).to_numpy())[0])

    total_added_cost = sum(af["cost_inr"] for af in added_fixes)
    caption = (
        f"Applying selected edits changes estimated risk from {base_score} to {config_after_score} "
        f"({config_after_score - base_score:+d} pts, Assumed config effects); "
        f"model re-score gives {model_after_score} ({model_after_score - base_score:+d} pts)."
    )

    return {
        "stretch_id": str(raw_stretch.get("stretch_id")),
        "mode": mode,
        "validation_warnings": warnings,
        "before": {
            "risk_score": base_score,
            "risk_prob": round(base_prob, 4),
            "posted_speed_limit_kmh": base_safe["posted_speed_limit_kmh"],
            "recommended_safe_speed_kmh": base_safe["recommended_safe_speed_kmh"],
            "safe_speed_violation": base_safe["safe_speed_violation"],
        },
        "after_config_authoritative": {
            "risk_score": config_after_score,
            "risk_prob": config_after_prob,
            "delta_score": config_after_score - base_score,
            "tag": "Assumed",
        },
        "after_model_rescore": {
            "risk_score": model_after_score,
            "risk_prob": round(model_after_prob, 4),
            "delta_score": model_after_score - base_score,
            "tag": "Calculated",
        },
        "after_geometry": {
            "posted_speed_limit_kmh": after_safe["posted_speed_limit_kmh"],
            "recommended_safe_speed_kmh": after_safe["recommended_safe_speed_kmh"],
            "safe_speed_violation": after_safe["safe_speed_violation"],
            "decel_zone_m": ladder["safe_transition_zone_m"],
        },
        "added_fixes": added_fixes,
        "estimated_cost_inr": total_added_cost,
        "tooltip_note": (
            "Authoritative estimate uses published/assumed effect sizes from config/fixes.yaml. "
            "Model re-score reflects statistical patterns in synthetic training data (where treatment flags co-vary with high-risk programs) and is shown only for comparison."
        ),
        "caption": caption,
    }
