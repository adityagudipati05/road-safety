"""Step 7: Case Runner — routes variants, imputes k=200 completions, runs SHAP & all rule engines."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

import joblib
import numpy as np
import pandas as pd
import shap

from engine.confidence import compute_confidence
from engine.defect_advisory import derive_surface_condition_from_defects, evaluate_defect_advisory
from engine.explain_text import format_shap_reason
from engine.readiness import compute_intake_progress, evaluate_tab_readiness, load_registry
from engine.twin_builder import build_twin
from ml.features import (
    BANNED_COLUMNS,
    COUNTS_EXTRA_NUMERIC_COLS,
    FULL_EXTRA_NUMERIC_COLS,
    STRUCT_RAW_NUMERIC_COLS,
)
from ml.imputer import (
    build_hotdeck_completions,
    check_ood,
    compute_comparables,
    load_reference_df,
    rank_questions_by_info_value,
)
from ml.season_model import compute_data_derived_monsoon_delta
from ml.severity_model import predict_crash_severity

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"

# Breakdown fields trigger M-full; total/history fields trigger M-counts; else M-struct
FULL_TRIGGER_FIELDS = {
    "night_crashes",
    "wet_crashes",
    "fog_dust_crashes",
    "two_wheeler_crashes",
    "pedestrian_crashes",
    "truck_bus_crashes",
    "overspeed_crashes",
}
COUNTS_TRIGGER_FIELDS = {
    "crashes_total",
    "fatal_crashes",
    "serious_crashes",
    "minor_crashes",
    "deaths",
    "injured",
    "crashes_prev_3y",
    "fatal_serious_prev_3y",
}

_CACHE: Dict[str, Any] = {}


def _load_registry_and_models() -> Dict[str, Any]:
    if "loaded" in _CACHE:
        return _CACHE
    reg_path = ARTIFACTS_DIR / "model_registry.json"
    if not reg_path.exists():
        raise FileNotFoundError("Missing artifacts/model_registry.json — run python -m ml.train_all --allow-simulated")
    registry = json.loads(reg_path.read_text(encoding="utf-8"))
    models: Dict[str, Dict[str, Any]] = {}
    for variant, vinfo in registry["variants"].items():
        vdir = ARTIFACTS_DIR / "variants" / variant
        champ = joblib.load(ARTIFACTS_DIR / vinfo["champion_artifact"])
        hyb = joblib.load(ARTIFACTS_DIR / vinfo["hybrid_artifact"])
        fmeta = json.loads((vdir / "feature_metadata.json").read_text(encoding="utf-8"))
        bg = joblib.load(vdir / "shap_background.joblib") if (vdir / "shap_background.joblib").exists() else None
        models[variant] = {
            "champion": champ,
            "hybrid": hyb,
            "champion_name": vinfo["champion_model"],
            "feature_meta": fmeta,
            "shap_bg": bg,
        }

    sev_bundle = joblib.load(ARTIFACTS_DIR / "severity_model.joblib") if (ARTIFACTS_DIR / "severity_model.joblib").exists() else None
    season_bundle = joblib.load(ARTIFACTS_DIR / "season_model.joblib") if (ARTIFACTS_DIR / "season_model.joblib").exists() else None
    ref_df = load_reference_df()

    _CACHE.update(
        {
            "loaded": True,
            "registry": registry,
            "models": models,
            "severity_bundle": sev_bundle,
            "season_bundle": season_bundle,
            "ref_df": ref_df,
        }
    )
    return _CACHE


def route_variant(fields: Dict[str, Dict[str, Any]]) -> str:
    """Pick M-struct, M-counts, or M-full strictly from which crash columns the user stated."""
    def _known(k: str) -> bool:
        e = fields.get(k)
        return bool(e and e.get("value") is not None and e.get("source") in {"Stated", "Inferred", "Calculated"})

    if any(_known(k) for k in FULL_TRIGGER_FIELDS):
        return "full"
    if any(_known(k) for k in COUNTS_TRIGGER_FIELDS):
        return "counts"
    return "struct"


def _compute_case_shap(
    median_df: pd.DataFrame,
    variant_bundle: Dict[str, Any],
    risk_score: int,
    provenance_map: Dict[str, str],
) -> Dict[str, Any]:
    """Compute per-case SHAP on median completion: TreeExplainer if XGBoost, else KernelExplainer."""
    champ = variant_bundle["champion"]
    cname = variant_bundle["champion_name"]
    meta = variant_bundle["feature_meta"]
    fnames = meta["feature_names"]
    flabels = meta["feature_labels"]
    fgroups = meta["feature_groups"]

    clean = median_df.drop(columns=[c for c in BANNED_COLUMNS if c in median_df.columns], errors="ignore")
    X_scaled = champ.preprocessor.transform(clean).astype(np.float32)

    sv = None
    method = "SHAP"
    if cname == "XGBoost" and hasattr(champ, "estimator"):
        try:
            explainer = shap.TreeExplainer(champ.estimator)
            vals = explainer.shap_values(X_scaled)
            if isinstance(vals, list):
                vals = vals[0]
            sv = np.asarray(vals[0], dtype=float) * 8.0
            method = "TreeExplainer (exact XGBoost)"
        except Exception:
            sv = None

    if sv is None and variant_bundle.get("shap_bg") is not None:
        bg = variant_bundle["shap_bg"][:40]
        expl = shap.KernelExplainer(champ.predict_proba_from_preprocessed, bg)
        vals = expl.shap_values(X_scaled, nsamples=120, silent=True)
        if isinstance(vals, list):
            vals = vals[0]
        sv = np.asarray(vals[0], dtype=float) * 100.0
        method = "KernelExplainer"

    if sv is None:
        sv = np.zeros(len(fnames), dtype=float)

    items = []
    group_totals: Dict[str, float] = {}
    for idx, fname in enumerate(fnames):
        if fname.endswith("_missing"):
            continue
        pts = round(float(sv[idx]), 2)
        grp = fgroups.get(fname, "Other")
        group_totals[grp] = group_totals.get(grp, 0.0) + pts
        # Check whether underlying raw column was imputed
        base_col = fname.split("_")[0] if fname not in provenance_map else fname
        src = provenance_map.get(fname) or provenance_map.get(base_col) or "Calculated"
        items.append(
            {
                "feature": fname,
                "label": flabels.get(fname, fname),
                "group": grp,
                "points": pts,
                "source": src,
            }
        )

    items_sorted = sorted(items, key=lambda d: abs(d["points"]), reverse=True)[:10]
    pos_items = sorted([d for d in items if d["points"] > 0], key=lambda d: d["points"], reverse=True)[:5]
    neg_items = sorted([d for d in items if d["points"] < 0], key=lambda d: d["points"])[:5]
    by_group = [
        {"group": g, "points": round(v, 2)}
        for g, v in sorted(group_totals.items(), key=lambda kv: abs(kv[1]), reverse=True)
    ]

    return {
        "top_features": items_sorted,
        "top_positive": pos_items,
        "top_negative": neg_items,
        "by_group": by_group,
        "reason_text": format_shap_reason(risk_score, pos_items[:3]),
        "method": method,
        "tag": "Calculated",
    }


def run_case(case: Dict[str, Any]) -> Dict[str, Any]:
    """Run full ML + rules + imputation + readiness pipeline on a single user case."""
    ctx = _load_registry_and_models()
    reg_yaml = load_registry()
    lang = case.get("language", "en")
    fields_meta = {f["name"]: f for f in reg_yaml["fields"]}

    fields = dict(case.get("fields", {}))

    # 1. Apply pothole/defect -> surface_condition bridge if user didn't directly state surface_condition (§15)
    raw_flat = {k: v.get("value") for k, v in fields.items() if v.get("value") is not None}
    if "surface_condition" not in raw_flat:
        bridged = derive_surface_condition_from_defects(raw_flat)
        if bridged is not None:
            cond_val, rule_reason = bridged
            fields["surface_condition"] = {"value": cond_val, "source": "Inferred", "quote": rule_reason}
            raw_flat["surface_condition"] = cond_val

    # Calculated helper: is_curve from radius if stated
    if "min_curve_radius_m" in raw_flat and "is_curve" not in raw_flat:
        r_v = float(raw_flat["min_curve_radius_m"])
        fields["is_curve"] = {"value": 1 if r_v < 500 else 0, "source": "Calculated", "rule": "radius < 500"}
        raw_flat["is_curve"] = fields["is_curve"]["value"]

    # Calculate fatal_serious_crashes if fatal/serious stated
    if ("fatal_crashes" in raw_flat or "serious_crashes" in raw_flat) and "fatal_serious_crashes" not in raw_flat:
        fs_val = int(raw_flat.get("fatal_crashes") or 0) + int(raw_flat.get("serious_crashes") or 0)
        fields["fatal_serious_crashes"] = {"value": fs_val, "source": "Calculated", "rule": "fatal + serious"}
        raw_flat["fatal_serious_crashes"] = fs_val

    case_updated = {**case, "fields": fields}
    readiness = evaluate_tab_readiness(case_updated)
    intake = compute_intake_progress(case_updated)

    # Check if minimum risk scoring fields exist
    if readiness["risk_reasons"]["status"] == "locked":
        # Still evaluate non-ML rule tabs that might already be unlocked (e.g. Safe Speed, Surface)
        partial_twin = build_twin(
            {**raw_flat, "case_id": case["case_id"], "stretch_label": case.get("label")},
            scoring_result={
                "risk_score": None,
                "risk_prob": None,
                "variant_used": "none",
                "confidence": {"label": "Pending", "reasons": ["Minimum risk inputs not yet provided."]},
            },
            provenance_map={k: v.get("source", "Unknown") for k, v in fields.items()},
            segments=case.get("segments"),
        )
        return {
            "case": case_updated,
            "scored": False,
            "variant_used": None,
            "readiness": readiness,
            "intake": intake,
            "twin": partial_twin,
            "next_questions": [
                {
                    "field": req,
                    "question": fields_meta.get(req, {}).get("question_text", {}).get(lang, readiness["risk_reasons"]["ask_prompt"]),
                    "variance_explained": None,
                }
                for req in readiness["risk_reasons"]["missing_hard"][:3]
            ],
        }

    # 2. Route variant strictly by crash-input richness
    variant = route_variant(fields)
    case_updated["variant_route"] = variant
    vbundle = ctx["models"][variant]
    champ = vbundle["champion"]
    hyb = vbundle["hybrid"]

    # Gather vague hints for conditional neighbor filtering
    hints = {k: v["hint"] for k, v in fields.items() if v.get("hint")}

    # 3. Hot-deck k=200 completions (only known model fields pinned; unknown fields drawn from k=200 neighbours)
    model_known = {
        k: val
        for k, val in raw_flat.items()
        if fields_meta.get(k, {}).get("role") == "model_feature"
    }
    completions, imputed_cols = build_hotdeck_completions(
        model_known, hints=hints, ref_df=ctx["ref_df"], k=200
    )

    # Vectorized scoring across all 200 completions
    probs_200 = champ.predict_proba(completions)
    hyb_probs_200 = hyb.predict_proba(completions)

    p10, p50, p90 = np.percentile(probs_200, [10, 50, 90])
    hyb_p50 = float(np.median(hyb_probs_200))

    cal = getattr(champ, "calibrator", None)
    if cal is not None:
        s10, s50, s90 = [int(x) for x in cal.to_risk_score(np.array([p10, p50, p90]))]
    else:
        s10, s50, s90 = [int(round(x * 100)) for x in (p10, p50, p90)]

    # Pick median completion row for SHAP & OOD
    med_idx = int(np.argsort(probs_200, kind="mergesort")[len(probs_200) // 2])
    median_df = completions.iloc[[med_idx]].copy()
    median_row = median_df.iloc[0].to_dict()
    X_med_scaled = champ.preprocessor.transform(
        median_df.drop(columns=[c for c in BANNED_COLUMNS if c in median_df.columns], errors="ignore")
    ).astype(np.float32)

    # 4. OOD check & Comparables
    ood = check_ood(median_row, X_med_scaled[0], variant=variant)
    comparables = compute_comparables(model_known, ref_df=ctx["ref_df"])

    # 5. Information-value question ranking (skip Unknown-confirmed!)
    confirmed_unknown = {k for k, v in fields.items() if v.get("source") == "Unknown-confirmed"}
    candidate_unknowns = [
        f["name"]
        for f in reg_yaml["fields"]
        if f.get("role") == "model_feature"
        and f["name"] not in model_known
        and f["name"] not in confirmed_unknown
        and (variant != "struct" or f["name"] not in (COUNTS_TRIGGER_FIELDS | FULL_TRIGGER_FIELDS))
    ]
    iv_ranked = rank_questions_by_info_value(completions, probs_200, candidate_unknowns)
    next_questions = []
    for item in iv_ranked[:3]:
        fname = item["field"]
        q_txt = fields_meta[fname]["question_text"].get(lang, fields_meta[fname]["question_text"]["en"])
        next_questions.append(
            {
                "field": fname,
                "section": fields_meta[fname]["section"],
                "question": q_txt,
                "variance_explained": item["variance_explained"],
            }
        )

    # 6. Provenance map for every field (Stated/Inferred/Calculated vs Imputed)
    provenance_map: Dict[str, str] = {}
    for col in imputed_cols:
        provenance_map[col] = "Imputed"
    for k, entry in fields.items():
        if entry.get("value") is not None:
            provenance_map[k] = entry.get("source", "Stated")

    # 7. SHAP on median completion
    shap_info = _compute_case_shap(median_df, vbundle, s50, provenance_map)

    # 8. Data-derived Monsoon scenario
    monsoon_res = compute_data_derived_monsoon_delta(completions, probs_200, champ, ctx["season_bundle"])

    # 9. Confidence
    conf = compute_confidence(
        raw_flat,
        prob_hybrid=hyb_p50,
        prob_xgb=float(p50),
        history_years_available=int(case.get("history_years_stated") or 0),
        variant_used=variant,
        imputed_count=len([c for c in imputed_cols if fields_meta.get(c, {}).get("role") == "model_feature"]),
        total_model_fields=len([f for f in reg_yaml["fields"] if f.get("role") == "model_feature"]),
        interval_width=float(p90 - p10),
        ood_flags=ood["flags"],
    )

    # 10. Marginalised Severity (conditional on stated conditions + case context)
    sev_res = None
    if ctx["severity_bundle"] is not None:
        sev_inputs = {
            **case.get("conditions_for_severity", {}),
            "road_class": raw_flat.get("road_class"),
            "terrain": raw_flat.get("terrain"),
            "is_curve": raw_flat.get("is_curve"),
            "street_lit": raw_flat.get("street_lit"),
            "posted_speed_limit_kmh": raw_flat.get("posted_speed_limit_kmh"),
            "junction_count": raw_flat.get("junction_count"),
            "village_crossing": raw_flat.get("village_crossing"),
        }
        sev_res = predict_crash_severity(ctx["severity_bundle"], sev_inputs)

    # 11. Build single-source-of-truth twin (rule engines see raw_flat + imputed road geometry ONLY where needed, keeping provenance!)
    twin_input = {
        **raw_flat,
        "case_id": case["case_id"],
        "stretch_label": case.get("label"),
        # Pass imputed AADT/rainfall/traffic shares ONLY for non-locked surface/fix estimates while flagging provenance
        "aadt": raw_flat.get("aadt", float(median_row.get("aadt") or 3000.0)),
        "annual_rainfall_mm": raw_flat.get("annual_rainfall_mm", float(median_row.get("annual_rainfall_mm") or 950.0)),
        "heavy_vehicle_share": raw_flat.get("heavy_vehicle_share", float(median_row.get("heavy_vehicle_share") or 0.18)),
        "two_wheeler_share": raw_flat.get("two_wheeler_share", float(median_row.get("two_wheeler_share") or 0.35)),
        "slow_vehicle_share": raw_flat.get("slow_vehicle_share", float(median_row.get("slow_vehicle_share") or 0.06)),
    }
    twin = build_twin(
        twin_input,
        scoring_result={
            "risk_score": s50,
            "risk_prob": round(float(p50), 4),
            "risk_prob_p10": round(float(p10), 4),
            "risk_prob_p90": round(float(p90), 4),
            "risk_score_p10": s10,
            "risk_score_p90": s90,
            "hybrid_prob": round(hyb_p50, 4),
            "variant_used": variant,
            "champion_model": vbundle["champion_name"],
            "confidence": conf,
            "ood": ood,
            "comparables": comparables,
            "uncertainty": {
                "p10": round(float(p10), 4),
                "p90": round(float(p90), 4),
                "score_p10": s10,
                "score_p90": s90,
                "driven_by_unknowns": iv_ranked[:3],
            },
            "monsoon": monsoon_res,
            "reasons": shap_info,
        },
        provenance_map=provenance_map,
        segments=case.get("segments"),
    )

    return {
        "case": case_updated,
        "scored": True,
        "variant_used": variant,
        "champion_model": vbundle["champion_name"],
        "model_version": ctx["registry"]["model_version"],
        "data_provenance": ctx["registry"]["data_provenance"],
        "readiness": readiness,
        "intake": intake,
        "ood": ood,
        "confidence": conf,
        "comparables": comparables,
        "uncertainty": twin["risk"]["uncertainty"],
        "defect_advisory": twin.get("defects"),
        "twin": twin,
        "severity": sev_res,
        "imputed_fields": imputed_cols,
        "next_questions": next_questions,
    }
