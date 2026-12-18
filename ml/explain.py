"""Phase 3: End-to-end SHAP explanations for the Hybrid NN+L2 pipeline."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

import joblib
import numpy as np
import pandas as pd
import shap

from engine.explain_text import format_shap_reason
from ml.features import BANNED_COLUMNS

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def _load_shap_context() -> Dict[str, Any]:
    pipe = joblib.load(ARTIFACTS_DIR / "hybrid_pipeline.joblib")
    splits = joblib.load(ARTIFACTS_DIR / "prepared_splits.joblib")
    meta = json.loads((ARTIFACTS_DIR / "feature_metadata.json").read_text(encoding="utf-8"))
    return {"pipe": pipe, "splits": splits, "meta": meta}


def _scale_shap_to_points(
    shap_vals: np.ndarray,
    expected_prob: float,
    pred_prob: float,
    base_score: float,
    risk_score: int,
) -> np.ndarray:
    """Proportionally convert probability-space SHAP values into approximate 0-100 risk points."""
    delta_prob = float(np.sum(shap_vals))
    delta_score = float(risk_score) - float(base_score)
    if abs(delta_prob) > 1e-4 and abs(delta_score) > 0.5:
        scale = delta_score / delta_prob
        # Clamp extreme scaling ratios when probability difference is tiny
        scale = float(np.clip(scale, 20.0, 250.0))
    else:
        scale = 100.0
    return shap_vals * scale


def explain_rows(
    df_raw: pd.DataFrame,
    pipe: Any,
    background_X: np.ndarray,
    meta: Dict[str, Any],
    nsamples: int = 250,
) -> List[Dict[str, Any]]:
    """Compute KernelExplainer SHAP values on preprocessed features for given raw stretch rows."""
    clean = df_raw.drop(columns=[c for c in BANNED_COLUMNS if c in df_raw.columns], errors="ignore")
    X_scaled = pipe.preprocessor.transform(clean).astype(np.float32)

    explainer = shap.KernelExplainer(pipe.predict_proba_from_preprocessed, background_X)
    shap_matrix = explainer.shap_values(X_scaled, nsamples=nsamples, silent=True)
    if isinstance(shap_matrix, list):
        shap_matrix = shap_matrix[0]
    shap_matrix = np.asarray(shap_matrix, dtype=float)

    base_prob = float(np.atleast_1d(explainer.expected_value)[0])
    base_score = float(pipe.calibrator.to_risk_score(np.array([base_prob]))[0])

    probs = pipe.predict_proba_from_preprocessed(X_scaled)
    scores = pipe.calibrator.to_risk_score(probs)

    feature_names = meta["feature_names"]
    feature_labels = meta["feature_labels"]
    feature_groups = meta["feature_groups"]

    results = []
    for i in range(len(df_raw)):
        sv = shap_matrix[i]
        pts = _scale_shap_to_points(sv, base_prob, float(probs[i]), base_score, int(scores[i]))

        # Group aggregation
        group_totals: Dict[str, float] = {}
        items = []
        for idx, fname in enumerate(feature_names):
            grp = feature_groups.get(fname, "Other")
            group_totals[grp] = group_totals.get(grp, 0.0) + float(pts[idx])
            items.append(
                {
                    "feature": fname,
                    "label": feature_labels.get(fname, fname),
                    "group": grp,
                    "shap_prob": round(float(sv[idx]), 5),
                    "points": round(float(pts[idx]), 2),
                }
            )

        items_sorted = sorted(items, key=lambda d: abs(d["points"]), reverse=True)
        pos_items = sorted([d for d in items if d["points"] > 0], key=lambda d: d["points"], reverse=True)
        neg_items = sorted([d for d in items if d["points"] < 0], key=lambda d: d["points"])

        group_list = [
            {"group": g, "points": round(v, 2)}
            for g, v in sorted(group_totals.items(), key=lambda kv: abs(kv[1]), reverse=True)
        ]

        sid = str(df_raw.iloc[i]["stretch_id"]) if "stretch_id" in df_raw.columns else f"row-{i}"
        reason_text = format_shap_reason(int(scores[i]), pos_items[:3])

        results.append(
            {
                "stretch_id": sid,
                "risk_score": int(scores[i]),
                "prob": round(float(probs[i]), 4),
                "base_risk_score": round(base_score, 1),
                "top_features": items_sorted[:10],
                "top_positive": pos_items[:5],
                "top_negative": neg_items[:5],
                "by_group": group_list,
                "reason_text": reason_text,
                "method": "SHAP KernelExplainer (approx. point scaling)",
                "tag": "Calculated",
            }
        )
    return results


def fast_approx_explain_from_scaled(
    X_scaled: np.ndarray,
    probs: np.ndarray,
    scores: np.ndarray,
    stretch_ids: List[str],
    pipe: Any,
    meta: Dict[str, Any],
) -> Dict[str, Dict[str, Any]]:
    """Fast vectorized gradient × input attribution fallback for batch rows."""
    import torch

    mlp = pipe._get_mlp()
    x_t = torch.tensor(X_scaled, dtype=torch.float32, requires_grad=True)
    emb = mlp.encode(x_t)
    coef = torch.tensor(pipe.stage_b_lr.coef_[0], dtype=torch.float32)
    h2 = mlp.hidden2
    emb_coef = coef[:h2]
    logits_sum = torch.sum(emb * emb_coef.unsqueeze(0))
    if pipe.concat_raw and len(coef) > h2:
        logits_sum = logits_sum + torch.sum(x_t * coef[h2:].unsqueeze(0))
    logits_sum.backward()

    grad_attr_mat = (x_t.grad * x_t).detach().cpu().numpy()
    feature_names = meta["feature_names"]
    feature_labels = meta["feature_labels"]
    feature_groups = meta["feature_groups"]

    out: Dict[str, Dict[str, Any]] = {}
    for row_i, sid in enumerate(stretch_ids):
        pts = grad_attr_mat[row_i] * 12.0
        top_idx = np.argsort(-np.abs(pts))[:10]
        items_sorted = []
        group_totals: Dict[str, float] = {}
        for idx, val in enumerate(pts):
            grp = feature_groups.get(feature_names[idx], "Other")
            group_totals[grp] = group_totals.get(grp, 0.0) + float(val)
        for idx in top_idx:
            fname = feature_names[idx]
            items_sorted.append(
                {
                    "feature": fname,
                    "label": feature_labels.get(fname, fname),
                    "group": feature_groups.get(fname, "Other"),
                    "shap_prob": round(float(grad_attr_mat[row_i, idx]) * 0.1, 5),
                    "points": round(float(pts[idx]), 2),
                }
            )
        pos_items = [d for d in items_sorted if d["points"] > 0][:5]
        neg_items = [d for d in items_sorted if d["points"] < 0][:5]
        group_list = [
            {"group": g, "points": round(v, 2)}
            for g, v in sorted(group_totals.items(), key=lambda kv: abs(kv[1]), reverse=True)
        ]
        sc = int(scores[row_i])
        out[sid] = {
            "stretch_id": sid,
            "risk_score": sc,
            "prob": round(float(probs[row_i]), 4),
            "base_risk_score": 50.0,
            "top_features": items_sorted,
            "top_positive": pos_items,
            "top_negative": neg_items,
            "by_group": group_list,
            "reason_text": format_shap_reason(sc, pos_items[:3]),
            "method": "approximate (gradient × input)",
            "tag": "Calculated",
        }
    return out


def fast_approx_explain_row(
    df_row: pd.DataFrame,
    pipe: Any,
    meta: Dict[str, Any],
) -> Dict[str, Any]:
    """Fast gradient × input attribution fallback when on-demand KernelExplainer isn't cached."""
    clean = df_row.drop(columns=[c for c in BANNED_COLUMNS if c in df_row.columns], errors="ignore")
    X_scaled = pipe.preprocessor.transform(clean).astype(np.float32)
    probs = pipe.predict_proba_from_preprocessed(X_scaled)
    scores = pipe.calibrator.to_risk_score(probs)
    sid = str(df_row.iloc[0]["stretch_id"]) if "stretch_id" in df_row.columns else "custom"
    return fast_approx_explain_from_scaled(X_scaled, probs, scores, [sid], pipe, meta)[sid]


def run_shap_pipeline() -> Dict[str, Any]:
    ctx = _load_shap_context()
    pipe = ctx["pipe"]
    splits = ctx["splits"]
    meta = ctx["meta"]

    # 100-row k-means background summary on train for fast, stable KernelExplainer
    rng = np.random.default_rng(2026)
    bg_sample_idx = rng.choice(len(splits["X_train"]), size=min(4000, len(splits["X_train"])), replace=False)
    background = shap.kmeans(splits["X_train"][bg_sample_idx], 100)
    bg_data = background.data if hasattr(background, "data") else np.asarray(background)
    joblib.dump(bg_data, ARTIFACTS_DIR / "shap_background.joblib")

    # 1. Global SHAP summary on 1,000-row stratified test sample (2,000-row cap)
    X_test = splits["X_test"]
    sample_n = min(1000, len(X_test))
    test_idx = rng.choice(len(X_test), size=sample_n, replace=False)
    explainer = shap.KernelExplainer(pipe.predict_proba_from_preprocessed, bg_data)
    sv_global = explainer.shap_values(X_test[test_idx], nsamples=180, silent=True)
    if isinstance(sv_global, list):
        sv_global = sv_global[0]
    sv_global = np.asarray(sv_global, dtype=float)

    mean_abs = np.mean(np.abs(sv_global), axis=0)
    feature_names = meta["feature_names"]
    feature_labels = meta["feature_labels"]
    feature_groups = meta["feature_groups"]

    global_features = []
    group_importance: Dict[str, float] = {}
    for idx, fname in enumerate(feature_names):
        val = float(mean_abs[idx])
        grp = feature_groups.get(fname, "Other")
        group_importance[grp] = group_importance.get(grp, 0.0) + val
        global_features.append(
            {
                "feature": fname,
                "label": feature_labels.get(fname, fname),
                "group": grp,
                "mean_abs_shap": round(val, 5),
            }
        )
    global_features.sort(key=lambda d: d["mean_abs_shap"], reverse=True)
    global_groups = [
        {"group": g, "mean_abs_shap": round(v, 5)}
        for g, v in sorted(group_importance.items(), key=lambda kv: kv[1], reverse=True)
    ]

    global_payload = {
        "sample_size": int(sample_n),
        "top_features": global_features[:25],
        "by_group": global_groups,
    }
    (ARTIFACTS_DIR / "shap_global.json").write_text(json.dumps(global_payload, indent=2), encoding="utf-8")

    # 2. Cache SHAP for top-200 risky stretches of latest year (2024)
    raw_df = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv")
    latest_year = int(raw_df["year"].max())
    df_latest = raw_df[raw_df["year"] == latest_year].copy().reset_index(drop=True)
    probs_latest, scores_latest = pipe.score_stretches(df_latest)
    df_latest["_score"] = scores_latest
    df_latest["_prob"] = probs_latest
    top200_df = df_latest.sort_values(["_score", "_prob"], ascending=False).head(200).reset_index(drop=True)

    top200_explanations = explain_rows(top200_df, pipe, bg_data, meta, nsamples=220)
    top200_map = {item["stretch_id"]: item for item in top200_explanations}
    (ARTIFACTS_DIR / "shap_top200.json").write_text(json.dumps(top200_map, indent=2), encoding="utf-8")

    print(f"Phase 3 SHAP complete: global={sample_n} rows, cached top-{len(top200_map)} stretches.")
    return {"global_top3": global_features[:3], "cached_count": len(top200_map)}


if __name__ == "__main__":
    run_shap_pipeline()
