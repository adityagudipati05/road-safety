"""Single-source-of-truth Twin Builder: pure build_twin(case) + explorer build_all_twins()."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

import joblib
import numpy as np
import pandas as pd

from engine.confidence import compute_confidence
from engine.decel_ladder import build_speed_step_ladder
from engine.defect_advisory import evaluate_defect_advisory
from engine.explain_text import format_shap_reason
from engine.fix_recommender import load_fixes_config, recommend_fixes
from engine.fogdust import evaluate_fog_dust_corridor
from engine.glare_blindcrest import evaluate_glare_blindcrest
from engine.irc64_friction import evaluate_irc64_friction
from engine.safe_speed import compute_safe_speed_profile, load_safespeed_config
from engine.stud_planner import compute_stud_plan
from engine.surface_rules import load_surface_config, recommend_surfaces
from engine.utils import as_bool, as_float, as_int, is_missing
from engine.validator import validate_and_clamp_twin_params
from engine.vru_score import (
    _get_vru_weights,
    compute_vru_score,
    evaluate_animal_crossing,
    evaluate_bus_stop_audit,
    evaluate_gravel_skid,
    evaluate_slow_vehicle_conspicuity,
    load_local_village_windows,
)
from ml.explain import fast_approx_explain_from_scaled
from ml.features import BANNED_COLUMNS

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def _clean_val(val: Any, default: Any = None) -> Any:
    if is_missing(val):
        return default
    if isinstance(val, (np.integer,)):
        return int(val)
    if isinstance(val, (np.floating,)):
        return float(val)
    return val


def build_twin(
    raw: Dict[str, Any],
    scoring_result: Dict[str, Any],
    configs: Dict[str, Any] | None = None,
    provenance_map: Dict[str, str] | None = None,
    segments: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    """Pure single-source-of-truth twin builder for one ad-hoc case or explorer row (§8, §14)."""
    configs = configs or {}
    ss_cfg = configs.get("safespeed") or load_safespeed_config()
    fixes_cfg = configs.get("fixes") or load_fixes_config()
    surf_cfg = configs.get("surfaces") or load_surface_config()
    vru_weights = configs.get("vru_weights") or _get_vru_weights()
    village_windows = configs.get("village_windows") or load_local_village_windows()

    cleaned, val_warnings = validate_and_clamp_twin_params(raw)
    cleaned["risk_prob"] = scoring_result["risk_prob"]

    safe_dry = compute_safe_speed_profile(cleaned, mode="dry", vehicle="car", night=False, cfg=ss_cfg)
    safe_night = compute_safe_speed_profile(cleaned, mode="dry", vehicle="car", night=True, cfg=ss_cfg)
    safe_monsoon = compute_safe_speed_profile(cleaned, mode="monsoon", vehicle="car", night=True, cfg=ss_cfg)

    if safe_dry.get("status") == "needs_input":
        ladder_dry = {"status": "needs_input", "missing": safe_dry["missing"], "ladder": []}
    else:
        target_spd = safe_dry["curve_safe_speed_kmh"] if safe_dry["is_curve"] else safe_dry["straight_safe_speed_kmh"]
        ladder_dry = build_speed_step_ladder(
            approach_speed_kmh=safe_dry["posted_speed_limit_kmh"],
            target_safe_speed_kmh=target_spd,
            mode="dry",
            unlit_night=not as_bool(cleaned.get("street_lit"), False),
            cfg=ss_cfg,
        )

    stud_plan = compute_stud_plan(cleaned, mode="dry", vehicle="car", cfg=ss_cfg, segments=segments)
    vru = compute_vru_score(cleaned, weights=vru_weights, village_windows=village_windows)
    glare = evaluate_glare_blindcrest(cleaned)
    fogdust = evaluate_fog_dust_corridor(cleaned)
    irc64 = evaluate_irc64_friction(cleaned)
    surface = recommend_surfaces(cleaned, cfg=surf_cfg)
    defects = evaluate_defect_advisory(cleaned)

    reasons = scoring_result.get("reasons") or {
        "top_features": [],
        "top_positive": [],
        "top_negative": [],
        "by_group": [],
        "reason_text": f"Risk score {scoring_result['risk_score']}/100.",
    }
    off_grid_mode = as_bool(cleaned.get("off_grid_mode"), False)
    fixes = recommend_fixes(
        cleaned,
        shap_info=reasons,
        risk_prob=scoring_result["risk_prob"],
        mode="dry",
        fixes_cfg=fixes_cfg,
        off_grid_only=off_grid_mode,
    )
    animal_crossing = evaluate_animal_crossing(cleaned, ss_cfg=ss_cfg)
    bus_stop_audit = evaluate_bus_stop_audit(cleaned)
    gravel_skid = evaluate_gravel_skid(cleaned, ss_cfg=ss_cfg)
    slow_vehicle_conspicuity = evaluate_slow_vehicle_conspicuity(cleaned, fixes)
    if reasons.get("top_positive") and fixes.get("default_bundle", {}).get("fix_names"):
        reasons["reason_text"] = format_shap_reason(
            scoring_result["risk_score"], reasons["top_positive"], fixes["default_bundle"]["fix_names"]
        )

    # Multi-segment engineering breakdown (§14)
    segment_plans: List[Dict[str, Any]] = []
    if segments:
        for seg in segments:
            seg_merged = {**cleaned, **seg}
            seg_stud = compute_stud_plan(seg_merged, mode="dry", vehicle="car", cfg=ss_cfg)
            seg_safe = compute_safe_speed_profile(seg_merged, mode="dry", vehicle="car", night=False, cfg=ss_cfg)
            seg_fixes = recommend_fixes(
                seg_merged, shap_info=reasons, risk_prob=scoring_result["risk_prob"], mode="dry", fixes_cfg=fixes_cfg
            )
            segment_plans.append(
                {
                    "segment_id": seg.get("segment_id"),
                    "label": seg.get("label", seg.get("segment_id")),
                    "length_km": seg.get("length_km"),
                    "is_curve": seg.get("is_curve"),
                    "min_curve_radius_m": seg.get("min_curve_radius_m"),
                    "stud_plan": seg_stud,
                    "safe_speed": seg_safe,
                    "bundle_cost_inr": seg_fixes.get("default_bundle", {}).get("total_cost_inr", 0),
                }
            )
        # Sum segment stud counts & costs into stretch totals when segments exist
        valid_studs = [sp["stud_plan"] for sp in segment_plans if sp["stud_plan"].get("status") != "needs_input"]
        if valid_studs and stud_plan.get("status") != "needs_input":
            stud_plan["stud_count"] = sum(s["stud_count"] for s in valid_studs)
            stud_plan["solar_material_cost_inr"] = sum(s["solar_material_cost_inr"] for s in valid_studs)
            stud_plan["solar_total_cost_inr"] = sum(s["solar_total_cost_inr"] for s in valid_studs)
            stud_plan["reflective_material_cost_inr"] = sum(s["reflective_material_cost_inr"] for s in valid_studs)
            stud_plan["reflective_total_cost_inr"] = sum(s["reflective_total_cost_inr"] for s in valid_studs)
            stud_plan["segment_breakdown"] = True

    crashes_tot = max(as_float(raw.get("crashes_total"), 0.0), 1.0)
    night_c = as_float(raw.get("night_crashes"), 0.0)
    wet_c = as_float(raw.get("wet_crashes"), 0.0)
    length_km = _clean_val(cleaned.get("length_km"), None)
    label = str(raw.get("stretch_label") or f"{raw.get('state') or ''} {raw.get('road_class') or 'Road'}".strip())
    if length_km is not None:
        display_name = f"{label} · {float(length_km):.1f} km"
    else:
        display_name = label

    return {
        "case_id": raw.get("case_id"),
        "stretch_id": raw.get("stretch_id") or raw.get("case_id"),
        "display_name": display_name,
        "label": label,
        "provenance": provenance_map or {},
        "validation_warnings": val_warnings,
        "segments": segment_plans,
        "road": {
            "state": _clean_val(raw.get("state"), None),
            "district": _clean_val(raw.get("district"), None),
            "road_class": _clean_val(raw.get("road_class"), None),
            "terrain": _clean_val(raw.get("terrain"), None),
            "length_km": length_km,
            "lane_config": _clean_val(raw.get("lane_config"), None),
            "carriageway_width_m": _clean_val(cleaned.get("carriageway_width_m"), None),
            "shoulder_width_m": _clean_val(raw.get("shoulder_width_m"), None),
            "shoulder_paved": bool(as_bool(raw.get("shoulder_paved"), False)) if not is_missing(raw.get("shoulder_paved")) else None,
            "posted_speed_limit_kmh": int(_clean_val(cleaned.get("posted_speed_limit_kmh"))) if not is_missing(cleaned.get("posted_speed_limit_kmh")) else None,
            "v85_speed_kmh": _clean_val(raw.get("v85_speed_kmh"), None),
            "junction_count": int(_clean_val(raw.get("junction_count"), 0)),
            "village_crossing": as_bool(raw.get("village_crossing"), False) if not is_missing(raw.get("village_crossing")) else None,
            "school_or_market_nearby": as_bool(raw.get("school_or_market_nearby"), False) if not is_missing(raw.get("school_or_market_nearby")) else None,
            "street_lit": as_bool(raw.get("street_lit"), False) if not is_missing(raw.get("street_lit")) else None,
            "surface_type": _clean_val(raw.get("surface_type"), None),
            "surface_age_years": _clean_val(raw.get("surface_age_years"), None),
            "surface_condition": _clean_val(raw.get("surface_condition"), None),
            "drainage_poor": as_bool(raw.get("drainage_poor"), False) if not is_missing(raw.get("drainage_poor")) else None,
        },
        "geometry": {
            "is_curve": safe_dry.get("is_curve") if safe_dry.get("status") != "needs_input" else (_clean_val(raw.get("is_curve"), None)),
            "min_curve_radius_m": _clean_val(raw.get("min_curve_radius_m"), None),
            "effective_radius_m": safe_dry.get("curve_radius_m") if safe_dry.get("status") != "needs_input" else _clean_val(raw.get("min_curve_radius_m"), None),
            "superelevation_pct": _clean_val(raw.get("superelevation_pct"), None),
            "max_gradient_pct": _clean_val(raw.get("max_gradient_pct"), None),
            "blind_crest": as_bool(raw.get("blind_crest"), False) if not is_missing(raw.get("blind_crest")) else None,
        },
        "conditions": {
            "aadt": _clean_val(raw.get("aadt"), None),
            "heavy_vehicle_share": _clean_val(raw.get("heavy_vehicle_share"), None),
            "two_wheeler_share": _clean_val(raw.get("two_wheeler_share"), None),
            "slow_vehicle_share": _clean_val(raw.get("slow_vehicle_share"), None),
            "annual_rainfall_mm": _clean_val(raw.get("annual_rainfall_mm"), None),
            "fog_dust_corridor": as_bool(raw.get("fog_dust_corridor"), False) if not is_missing(raw.get("fog_dust_corridor")) else None,
            "night_share": round(night_c / crashes_tot, 3) if not is_missing(raw.get("crashes_total")) else None,
            "wet_share": round(wet_c / crashes_tot, 3) if not is_missing(raw.get("crashes_total")) else None,
        },
        "treatments": {
            "has_chevrons": as_bool(raw.get("has_chevrons"), False) if not is_missing(raw.get("has_chevrons")) else None,
            "has_solar_studs": as_bool(raw.get("has_solar_studs"), False) if not is_missing(raw.get("has_solar_studs")) else None,
            "has_rumble_strips": as_bool(raw.get("has_rumble_strips"), False) if not is_missing(raw.get("has_rumble_strips")) else None,
            "has_speed_signs": as_bool(raw.get("has_speed_signs"), False) if not is_missing(raw.get("has_speed_signs")) else None,
        },
        "history": {
            "crashes_total": _clean_val(raw.get("crashes_total"), None),
            "fatal_crashes": _clean_val(raw.get("fatal_crashes"), None),
            "serious_crashes": _clean_val(raw.get("serious_crashes"), None),
            "minor_crashes": _clean_val(raw.get("minor_crashes"), None),
            "deaths": _clean_val(raw.get("deaths"), None),
            "injured": _clean_val(raw.get("injured"), None),
            "night_crashes": _clean_val(raw.get("night_crashes"), None),
            "wet_crashes": _clean_val(raw.get("wet_crashes"), None),
            "fog_dust_crashes": _clean_val(raw.get("fog_dust_crashes"), None),
            "two_wheeler_crashes": _clean_val(raw.get("two_wheeler_crashes"), None),
            "pedestrian_crashes": _clean_val(raw.get("pedestrian_crashes"), None),
            "truck_bus_crashes": _clean_val(raw.get("truck_bus_crashes"), None),
            "overspeed_crashes": _clean_val(raw.get("overspeed_crashes"), None),
            "fatal_serious_crashes": _clean_val(raw.get("fatal_serious_crashes"), None),
            "crashes_prev_3y": _clean_val(raw.get("crashes_prev_3y"), None),
            "fatal_serious_prev_3y": _clean_val(raw.get("fatal_serious_prev_3y"), None),
        },
        "risk": {
            "risk_score": scoring_result["risk_score"],
            "risk_prob": scoring_result["risk_prob"],
            "risk_prob_p10": scoring_result.get("risk_prob_p10"),
            "risk_prob_p90": scoring_result.get("risk_prob_p90"),
            "risk_score_p10": scoring_result.get("risk_score_p10"),
            "risk_score_p90": scoring_result.get("risk_score_p90"),
            "uncertainty": scoring_result.get("uncertainty", {
                "p10": scoring_result.get("risk_prob_p10"),
                "p90": scoring_result.get("risk_prob_p90"),
                "score_p10": scoring_result.get("risk_score_p10"),
                "score_p90": scoring_result.get("risk_score_p90"),
            }),
            "hybrid_prob": scoring_result.get("hybrid_prob"),
            "variant_used": scoring_result.get("variant_used", "full"),
            "champion_model": scoring_result.get("champion_model", ""),
            "confidence": scoring_result["confidence"],
            "ood": scoring_result.get("ood", {}),
            "comparables": scoring_result.get("comparables", {}),
            "monsoon_risk_score": scoring_result.get("monsoon", {}).get("monsoon_risk_score"),
            "monsoon_prob": scoring_result.get("monsoon", {}).get("monsoon_prob_p50"),
            "tag": "Model",
        },
        "monsoon": scoring_result.get("monsoon", {}),
        "reasons": reasons,
        "fixes": fixes,
        "defects": defects,
        "safe_speed": {
            "dry_car": safe_dry,
            "night_car": safe_night,
            "monsoon_car": safe_monsoon,
        },
        "decel_ladder": ladder_dry,
        "stud_plan": stud_plan,
        "surface": surface,
        "vru": vru,
        "glare_blindcrest": glare,
        "fog_dust": fogdust,
        "irc64": irc64,
        "animal_crossing": animal_crossing,
        "bus_stop_audit": bus_stop_audit,
        "gravel_skid": gravel_skid,
        "slow_vehicle_conspicuity": slow_vehicle_conspicuity,
        "off_grid": {
            "enabled": off_grid_mode,
            "excluded": fixes.get("excluded_off_grid", []),
            "tag": "Stated" if "off_grid_mode" in raw else "Assumed",
        },
        "costs": {
            "recommended_bundle_inr": fixes.get("default_bundle", {}).get("total_cost_inr", 0),
            "stud_solar_inr": stud_plan.get("solar_total_cost_inr", 0),
            "stud_reflective_inr": stud_plan.get("reflective_total_cost_inr", 0),
            "tag": "Assumed",
        },
    }


def build_all_twins(as_of_year: int = 2024) -> List[Dict[str, Any]]:
    """Build Training Data Explorer twin records for the latest training corpus year."""
    df_all = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv")
    df_year = df_all[df_all["year"] == as_of_year].copy().reset_index(drop=True)

    pipe = joblib.load(ARTIFACTS_DIR / "hybrid_pipeline.joblib")
    xgb_wrap = joblib.load(ARTIFACTS_DIR / "xgb_model.joblib")
    meta = json.loads((ARTIFACTS_DIR / "feature_metadata.json").read_text(encoding="utf-8"))

    shap_top200_path = ARTIFACTS_DIR / "shap_top200.json"
    shap_cache: Dict[str, Any] = (
        json.loads(shap_top200_path.read_text(encoding="utf-8")) if shap_top200_path.exists() else {}
    )

    clean_year = df_year.drop(columns=[c for c in BANNED_COLUMNS if c in df_year.columns], errors="ignore")
    X_scaled = pipe.preprocessor.transform(clean_year).astype(np.float32)
    probs_hybrid = pipe.predict_proba_from_preprocessed(X_scaled)
    scores_hybrid = pipe.calibrator.to_risk_score(probs_hybrid)
    probs_xgb = xgb_wrap.predict_proba_from_preprocessed(X_scaled)

    approx_mask = [
        i for i, r in enumerate(df_year["stretch_id"].astype(str).tolist())
        if int(scores_hybrid[i]) >= 70 and r not in shap_cache
    ]
    approx_map: Dict[str, Any] = {}
    if approx_mask:
        approx_sids = [str(df_year["stretch_id"].iloc[i]) for i in approx_mask]
        approx_map = fast_approx_explain_from_scaled(
            X_scaled[approx_mask],
            probs_hybrid[approx_mask],
            scores_hybrid[approx_mask],
            approx_sids,
            pipe,
            meta,
        )

    configs = {
        "safespeed": load_safespeed_config(),
        "fixes": load_fixes_config(),
        "surfaces": load_surface_config(),
        "vru_weights": _get_vru_weights(),
        "village_windows": load_local_village_windows(),
    }
    hist_counts = df_all[df_all["year"] < as_of_year].groupby("stretch_id")["year"].count().to_dict()

    twins: List[Dict[str, Any]] = []
    parquet_rows: List[Dict[str, Any]] = []
    for idx, raw in enumerate(df_year.to_dict(orient="records")):
        sid = str(raw["stretch_id"])
        raw["stretch_label"] = f"{raw['state']} {raw['road_class']}-{int(sid.split('-')[-1])}"
        p_hyb = float(probs_hybrid[idx])
        s_hyb = int(scores_hybrid[idx])
        p_xgb = float(probs_xgb[idx])

        reasons = shap_cache.get(sid) or approx_map.get(sid) or {
            "stretch_id": sid,
            "risk_score": s_hyb,
            "prob": round(p_hyb, 4),
            "top_features": [],
            "top_positive": [],
            "top_negative": [],
            "by_group": [],
            "reason_text": f"Risk score {s_hyb}/100.",
        }
        conf = compute_confidence(
            raw, p_hyb, p_xgb, history_years_available=min(3, int(hist_counts.get(sid, 3)))
        )
        twin = build_twin(
            raw,
            scoring_result={
                "risk_score": s_hyb,
                "risk_prob": round(p_hyb, 4),
                "hybrid_prob": round(p_hyb, 4),
                "variant_used": "full",
                "champion_model": "Hybrid NN+L2",
                "confidence": conf,
                "reasons": reasons,
            },
            configs=configs,
        )
        twins.append(twin)
        parquet_rows.append(
            {
                "stretch_id": sid,
                "as_of_year": as_of_year,
                "state": twin["road"]["state"],
                "road_class": twin["road"]["road_class"],
                "risk_score": s_hyb,
                "risk_prob": round(p_hyb, 4),
                "vru_score": twin["vru"]["vru_score"],
                "bundle_cost_inr": twin["fixes"]["default_bundle"]["total_cost_inr"],
                "expected_fs_avoided_yr": twin["fixes"]["default_bundle"]["expected_fs_avoided_yr"],
                "twin_json": json.dumps(twin),
            }
        )

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    pd.DataFrame(parquet_rows).to_parquet(ARTIFACTS_DIR / "twin_records.parquet", index=False)
    print(f"Built {len(twins)} Training Data Explorer twin records -> artifacts/twin_records.parquet")
    return twins


if __name__ == "__main__":
    build_all_twins()
