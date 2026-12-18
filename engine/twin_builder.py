"""Single-source-of-truth Twin Builder: builds per-stretch JSON records & persists parquet."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

import joblib
import numpy as np
import pandas as pd

from engine.confidence import compute_confidence
from engine.decel_ladder import build_speed_step_ladder
from engine.explain_text import format_shap_reason
from engine.fix_recommender import load_fixes_config, recommend_fixes
from engine.fogdust import evaluate_fog_dust_corridor
from engine.glare_blindcrest import evaluate_glare_blindcrest
from engine.irc64_friction import evaluate_irc64_friction
from engine.safe_speed import compute_safe_speed_profile, load_safespeed_config
from engine.stud_planner import compute_stud_plan
from engine.surface_rules import load_surface_config, recommend_surfaces
from engine.validator import validate_and_clamp_twin_params
from engine.vru_score import _get_vru_weights, compute_vru_score, load_local_village_windows
from engine.whatif import compute_monsoon_score, load_monsoon_config
from ml.explain import fast_approx_explain_from_scaled
from ml.features import BANNED_COLUMNS

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def _make_display_name(stretch_id: str, state: str, road_class: str, length_km: float) -> str:
    num = stretch_id.split("-")[-1]
    try:
        n_int = int(num)
    except ValueError:
        n_int = 1
    return f"{state} {road_class}-{n_int} · {length_km:.1f} km"


def _clean_val(val: Any, default: Any = None) -> Any:
    if val is None or (isinstance(val, float) and np.isnan(val)):
        return default
    if isinstance(val, (np.integer,)):
        return int(val)
    if isinstance(val, (np.floating,)):
        return float(val)
    return val


def build_all_twins(as_of_year: int = 2024) -> List[Dict[str, Any]]:
    """Build canonical Twin Records for every stretch in `as_of_year` and save artifacts."""
    df_all = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv")
    df_year = df_all[df_all["year"] == as_of_year].copy().reset_index(drop=True)

    pipe = joblib.load(ARTIFACTS_DIR / "hybrid_pipeline.joblib")
    xgb_bundle = joblib.load(ARTIFACTS_DIR / "xgb_model.joblib")
    xgb_model = xgb_bundle["model"]
    meta = json.loads((ARTIFACTS_DIR / "feature_metadata.json").read_text(encoding="utf-8"))

    shap_top200_path = ARTIFACTS_DIR / "shap_top200.json"
    shap_cache: Dict[str, Any] = (
        json.loads(shap_top200_path.read_text(encoding="utf-8")) if shap_top200_path.exists() else {}
    )

    # Batch predict probabilities & risk scores (both Hybrid and XGBoost for confidence)
    clean_year = df_year.drop(columns=[c for c in BANNED_COLUMNS if c in df_year.columns], errors="ignore")
    X_scaled = pipe.preprocessor.transform(clean_year).astype(np.float32)
    probs_hybrid = pipe.predict_proba_from_preprocessed(X_scaled)
    scores_hybrid = pipe.calibrator.to_risk_score(probs_hybrid)
    probs_xgb = xgb_model.predict_proba(X_scaled)[:, 1]

    # Batch monsoon score calculation (vectorized model pass)
    monsoon_cfg = load_monsoon_config()
    df_monsoon = df_year.copy()
    df_monsoon["annual_rainfall_mm"] = np.maximum(
        df_monsoon["annual_rainfall_mm"].fillna(950.0) * 1.45,
        float(monsoon_cfg["rainfall_norm_mm"]),
    )
    c_tot = np.maximum(df_monsoon["crashes_total"].to_numpy(dtype=float), 1.0)
    wet_sh = df_monsoon["wet_crashes"].to_numpy(dtype=float) / c_tot
    df_monsoon["wet_crashes"] = np.maximum(
        df_monsoon["wet_crashes"].to_numpy(dtype=float),
        np.round(c_tot * np.minimum(0.6, wet_sh + 0.15), 2),
    )
    probs_monsoon_raw = pipe.predict_proba(df_monsoon)
    drain_arr = df_monsoon["drainage_poor"].fillna(0).to_numpy(dtype=float)
    curve_arr = df_monsoon["is_curve"].fillna(0).to_numpy(dtype=float)
    mult_arr = (
        1.0
        + float(monsoon_cfg["wet_share_multiplier"]) * wet_sh
        + float(monsoon_cfg["drainage_poor_multiplier"]) * drain_arr
        + float(monsoon_cfg["curve_wet_multiplier"]) * ((curve_arr > 0.5) & ((wet_sh > 0.1) | (drain_arr > 0.5)))
    )
    probs_monsoon = np.clip(np.maximum(probs_hybrid, probs_monsoon_raw) * mult_arr, 0.01, 0.98)
    scores_monsoon = pipe.calibrator.to_risk_score(probs_monsoon)

    # Compute overall & monsoon ranks (1 = riskiest)
    dry_rank = pd.Series(-probs_hybrid).rank(method="min").astype(int).to_numpy()
    monsoon_rank = pd.Series(-probs_monsoon).rank(method="min").astype(int).to_numpy()

    # Load configs once
    ss_cfg = load_safespeed_config()
    fixes_cfg = load_fixes_config()
    surf_cfg = load_surface_config()
    vru_weights = _get_vru_weights()
    village_windows = load_local_village_windows()

    # History years count per stretch before as_of_year
    hist_counts = df_all[df_all["year"] < as_of_year].groupby("stretch_id")["year"].count().to_dict()

    # Precompute fast gradient explanations in one vectorized batch for high-risk stretches not in top-200 SHAP cache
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

    twins: List[Dict[str, Any]] = []
    parquet_rows: List[Dict[str, Any]] = []

    records_raw = df_year.to_dict(orient="records")
    for idx, raw in enumerate(records_raw):
        sid = str(raw["stretch_id"])
        cleaned, val_warnings = validate_and_clamp_twin_params(raw)

        p_hyb = float(probs_hybrid[idx])
        s_hyb = int(scores_hybrid[idx])
        p_xgb = float(probs_xgb[idx])
        p_mon = float(probs_monsoon[idx])
        s_mon = int(scores_monsoon[idx])

        cleaned["risk_prob"] = p_hyb
        safe_dry = compute_safe_speed_profile(cleaned, mode="dry", vehicle="car", night=False, cfg=ss_cfg)
        safe_night = compute_safe_speed_profile(cleaned, mode="dry", vehicle="car", night=True, cfg=ss_cfg)
        safe_monsoon = compute_safe_speed_profile(cleaned, mode="monsoon", vehicle="car", night=True, cfg=ss_cfg)

        target_curve_or_str = safe_dry["curve_safe_speed_kmh"] if safe_dry["is_curve"] else safe_dry["straight_safe_speed_kmh"]
        ladder_dry = build_speed_step_ladder(
            approach_speed_kmh=safe_dry["posted_speed_limit_kmh"],
            target_safe_speed_kmh=target_curve_or_str,
            mode="dry",
            unlit_night=not bool(int(cleaned.get("street_lit") or 0)),
            cfg=ss_cfg,
        )
        stud_plan = compute_stud_plan(cleaned, mode="dry", vehicle="car", cfg=ss_cfg)
        vru = compute_vru_score(cleaned, weights=vru_weights, village_windows=village_windows)
        glare = evaluate_glare_blindcrest(cleaned)
        fogdust = evaluate_fog_dust_corridor(cleaned)
        irc64 = evaluate_irc64_friction(cleaned)
        surface = recommend_surfaces(cleaned, cfg=surf_cfg)
        conf = compute_confidence(
            raw, p_hyb, p_xgb, history_years_available=min(3, int(hist_counts.get(sid, 3)))
        )

        # Reasons from cached SHAP if in top 200, else fast approximate attribution (or on-demand SHAP in API)
        if sid in shap_cache:
            reasons = shap_cache[sid]
        elif sid in approx_map:
            reasons = approx_map[sid]
        else:
            reasons = {
                "stretch_id": sid,
                "risk_score": s_hyb,
                "prob": round(p_hyb, 4),
                "base_risk_score": 50.0,
                "top_features": [],
                "top_positive": [],
                "top_negative": [],
                "by_group": [],
                "reason_text": f"Risk score {s_hyb}/100 (click Details for full SHAP feature breakdown).",
                "method": "summary (SHAP computed on demand)",
                "tag": "Calculated",
            }

        fixes = recommend_fixes(cleaned, shap_info=reasons, risk_prob=p_hyb, mode="dry", fixes_cfg=fixes_cfg)
        # Re-format reason text mentioning top suggested low-cost fix
        if reasons.get("top_positive"):
            reasons["reason_text"] = format_shap_reason(
                s_hyb, reasons["top_positive"], fixes["default_bundle"]["fix_names"]
            )

        crashes_tot = max(float(_clean_val(raw.get("crashes_total"), 0)), 1.0)
        night_c = float(_clean_val(raw.get("night_crashes"), 0))
        wet_c = float(_clean_val(raw.get("wet_crashes"), 0))

        length_km = float(_clean_val(cleaned.get("length_km"), 1.0))
        display_name = _make_display_name(sid, str(raw["state"]), str(raw["road_class"]), length_km)

        twin = {
            "stretch_id": sid,
            "as_of_year": as_of_year,
            "prediction_target_year": as_of_year + 1,
            "display_name": display_name,
            "validation_warnings": val_warnings,
            "road": {
                "state": str(raw["state"]),
                "road_class": str(raw["road_class"]),
                "terrain": str(raw["terrain"]),
                "length_km": length_km,
                "lane_config": str(raw["lane_config"]),
                "carriageway_width_m": float(_clean_val(cleaned.get("carriageway_width_m"), 7.0)),
                "shoulder_width_m": _clean_val(raw.get("shoulder_width_m"), None),
                "shoulder_paved": bool(int(_clean_val(raw.get("shoulder_paved"), 0))),
                "posted_speed_limit_kmh": int(_clean_val(cleaned.get("posted_speed_limit_kmh"), 60)),
                "v85_speed_kmh": _clean_val(raw.get("v85_speed_kmh"), None),
                "junction_count": int(_clean_val(raw.get("junction_count"), 0)),
                "village_crossing": bool(int(_clean_val(raw.get("village_crossing"), 0))),
                "school_or_market_nearby": bool(int(_clean_val(raw.get("school_or_market_nearby"), 0))),
                "street_lit": bool(int(_clean_val(raw.get("street_lit"), 0))),
                "surface_type": str(raw.get("surface_type") or "bitumen"),
                "surface_age_years": int(_clean_val(raw.get("surface_age_years"), 3)),
                "surface_condition": str(raw.get("surface_condition") or "fair"),
                "drainage_poor": bool(int(_clean_val(raw.get("drainage_poor"), 0))),
            },
            "geometry": {
                "is_curve": safe_dry["is_curve"],
                "min_curve_radius_m": _clean_val(raw.get("min_curve_radius_m"), None),
                "effective_radius_m": safe_dry["curve_radius_m"],
                "superelevation_pct": _clean_val(raw.get("superelevation_pct"), safe_dry["superelevation_pct"]),
                "max_gradient_pct": _clean_val(raw.get("max_gradient_pct"), 1.5),
                "blind_crest": bool(int(_clean_val(raw.get("blind_crest"), 0))),
                "plan_view_tag": "Calculated",
                "long_profile_tag": "Assumed",
            },
            "conditions": {
                "aadt": _clean_val(raw.get("aadt"), None),
                "heavy_vehicle_share": _clean_val(raw.get("heavy_vehicle_share"), None),
                "two_wheeler_share": _clean_val(raw.get("two_wheeler_share"), None),
                "slow_vehicle_share": _clean_val(raw.get("slow_vehicle_share"), None),
                "annual_rainfall_mm": float(_clean_val(raw.get("annual_rainfall_mm"), 950.0)),
                "fog_dust_corridor": bool(int(_clean_val(raw.get("fog_dust_corridor"), 0))),
                "night_share": round(night_c / crashes_tot, 3),
                "wet_share": round(wet_c / crashes_tot, 3),
            },
            "treatments": {
                "has_chevrons": bool(int(_clean_val(raw.get("has_chevrons"), 0))),
                "has_solar_studs": bool(int(_clean_val(raw.get("has_solar_studs"), 0))),
                "has_rumble_strips": bool(int(_clean_val(raw.get("has_rumble_strips"), 0))),
                "has_speed_signs": bool(int(_clean_val(raw.get("has_speed_signs"), 0))),
            },
            "history": {
                "crashes_total": int(_clean_val(raw.get("crashes_total"), 0)),
                "fatal_crashes": int(_clean_val(raw.get("fatal_crashes"), 0)),
                "serious_crashes": int(_clean_val(raw.get("serious_crashes"), 0)),
                "minor_crashes": int(_clean_val(raw.get("minor_crashes"), 0)),
                "deaths": int(_clean_val(raw.get("deaths"), 0)),
                "injured": int(_clean_val(raw.get("injured"), 0)),
                "night_crashes": int(night_c),
                "wet_crashes": int(wet_c),
                "fog_dust_crashes": int(_clean_val(raw.get("fog_dust_crashes"), 0)),
                "two_wheeler_crashes": int(_clean_val(raw.get("two_wheeler_crashes"), 0)),
                "pedestrian_crashes": int(_clean_val(raw.get("pedestrian_crashes"), 0)),
                "truck_bus_crashes": int(_clean_val(raw.get("truck_bus_crashes"), 0)),
                "overspeed_crashes": int(_clean_val(raw.get("overspeed_crashes"), 0)),
                "fatal_serious_crashes": int(_clean_val(raw.get("fatal_serious_crashes"), 0)),
                "crashes_prev_3y": int(_clean_val(raw.get("crashes_prev_3y"), 0)),
                "fatal_serious_prev_3y": int(_clean_val(raw.get("fatal_serious_prev_3y"), 0)),
            },
            "risk": {
                "risk_score": s_hyb,
                "risk_prob": round(p_hyb, 4),
                "xgb_prob": round(p_xgb, 4),
                "monsoon_risk_score": s_mon,
                "monsoon_prob": round(p_mon, 4),
                "dry_rank": int(dry_rank[idx]),
                "monsoon_rank": int(monsoon_rank[idx]),
                "monsoon_rank_jump": int(dry_rank[idx]) - int(monsoon_rank[idx]),
                "confidence": conf,
                "tag": "Calculated",
            },
            "monsoon": {
                "monsoon_risk_score": s_mon,
                "monsoon_prob": round(p_mon, 4),
                "score_delta": s_mon - s_hyb,
                "rank_jump": int(dry_rank[idx]) - int(monsoon_rank[idx]),
                "is_monsoon_trap": (int(dry_rank[idx]) - int(monsoon_rank[idx])) >= 200,
                "tag": "Assumed",
            },
            "reasons": reasons,
            "fixes": fixes,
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
            "costs": {
                "recommended_bundle_inr": fixes["default_bundle"]["total_cost_inr"],
                "stud_solar_inr": stud_plan["solar_total_cost_inr"],
                "stud_reflective_inr": stud_plan["reflective_total_cost_inr"],
                "tag": "Assumed",
            },
            "tags": {
                "road": "Measured",
                "history": "Measured",
                "risk_score": "Calculated",
                "safe_speed_dry": "Calculated",
                "safe_speed_wet_night": "Assumed",
                "fixes_and_costs": "Assumed",
                "surface_shortlist": "Suggested",
                "plan_view": "Calculated",
                "long_profile": "Assumed",
            },
        }
        twins.append(twin)

        parquet_rows.append(
            {
                "stretch_id": sid,
                "as_of_year": as_of_year,
                "state": twin["road"]["state"],
                "road_class": twin["road"]["road_class"],
                "risk_score": s_hyb,
                "risk_prob": round(p_hyb, 4),
                "monsoon_risk_score": s_mon,
                "vru_score": vru["vru_score"],
                "bundle_cost_inr": fixes["default_bundle"]["total_cost_inr"],
                "expected_fs_avoided_yr": fixes["default_bundle"]["expected_fs_avoided_yr"],
                "twin_json": json.dumps(twin),
            }
        )

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    pd.DataFrame(parquet_rows).to_parquet(ARTIFACTS_DIR / "twin_records.parquet", index=False)
    print(f"Built {len(twins)} canonical twin records -> artifacts/twin_records.parquet")
    return twins


if __name__ == "__main__":
    build_all_twins()
