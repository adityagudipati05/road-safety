"""Model evaluation, top-K recall/precision, bootstrap 95% CIs, PR & calibration curves."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
import pandas as pd
from sklearn.calibration import calibration_curve
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    log_loss,
    precision_recall_curve,
    roc_auc_score,
)

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def top_k_metrics(y_true: np.ndarray, y_prob: np.ndarray, frac: float) -> Dict[str, float]:
    """Compute recall and precision in the top `frac` (e.g. 0.05 or 0.10) predictions."""
    n = len(y_true)
    k = max(1, int(round(n * frac)))
    order = np.argsort(-y_prob, kind="mergesort")[:k]
    hits = float(y_true[order].sum())
    total_pos = float(max(y_true.sum(), 1))
    return {
        "recall": hits / total_pos,
        "precision": hits / float(k),
    }


def compute_classification_metrics(y_true: np.ndarray, y_prob: np.ndarray) -> Dict[str, float]:
    p = np.clip(np.asarray(y_prob, dtype=float), 1e-6, 1.0 - 1e-6)
    t5 = top_k_metrics(y_true, p, 0.05)
    t10 = top_k_metrics(y_true, p, 0.10)
    return {
        "ap": round(float(average_precision_score(y_true, p)), 4),
        "roc_auc": round(float(roc_auc_score(y_true, p)), 4),
        "recall_top5": round(t5["recall"], 4),
        "recall_top10": round(t10["recall"], 4),
        "precision_top10": round(t10["precision"], 4),
        "brier": round(float(brier_score_loss(y_true, p)), 4),
        "log_loss": round(float(log_loss(y_true, p)), 4),
    }


def bootstrap_ci_by_stretch(
    y_true: np.ndarray,
    y_prob: np.ndarray,
    stretch_ids: np.ndarray,
    n_boot: int = 1000,
    seed: int = 2026,
) -> Dict[str, List[float]]:
    """Cluster bootstrap (1,000 resamples over unique stretches) for AP and Recall@Top-10%."""
    rng = np.random.default_rng(seed)
    codes, uniques = pd.factorize(stretch_ids, sort=False)
    n_sids = len(uniques)
    order = np.argsort(codes, kind="mergesort")
    codes_s = codes[order]
    y_s = np.asarray(y_true, dtype=np.float32)[order]
    p_s = np.asarray(y_prob, dtype=np.float32)[order]
    counts = np.bincount(codes_s, minlength=n_sids)
    # Fast path when every stretch has the exact same row count (e.g. 2 test years)
    uniform_len = int(counts[0]) if n_sids > 0 and np.all(counts == counts[0]) else 0

    aps = np.empty(n_boot, dtype=float)
    r10s = np.empty(n_boot, dtype=float)

    if uniform_len > 0:
        y_mat = y_s.reshape(n_sids, uniform_len)
        p_mat = p_s.reshape(n_sids, uniform_len)
        for b in range(n_boot):
            sampled = rng.integers(0, n_sids, size=n_sids)
            yb = y_mat[sampled].ravel()
            pb = p_mat[sampled].ravel()
            aps[b] = average_precision_score(yb, pb)
            r10s[b] = top_k_metrics(yb, pb, 0.10)["recall"]
    else:
        starts = np.concatenate(([0], np.cumsum(counts)[:-1]))
        for b in range(n_boot):
            sampled = rng.integers(0, n_sids, size=n_sids)
            idx = np.concatenate([np.arange(starts[i], starts[i] + counts[i]) for i in sampled])
            yb, pb = y_s[idx], p_s[idx]
            aps[b] = average_precision_score(yb, pb)
            r10s[b] = top_k_metrics(yb, pb, 0.10)["recall"]

    return {
        "ap_ci95": [round(float(np.percentile(aps, 2.5)), 4), round(float(np.percentile(aps, 97.5)), 4)],
        "recall_top10_ci95": [round(float(np.percentile(r10s, 2.5)), 4), round(float(np.percentile(r10s, 97.5)), 4)],
    }


def curve_points(y_true: np.ndarray, y_prob: np.ndarray) -> Dict[str, Any]:
    prec, rec, _ = precision_recall_curve(y_true, y_prob)
    # Downsample PR curve cleanly to ~40 points for UI rendering
    idx = np.unique(np.linspace(0, len(prec) - 1, min(40, len(prec)), dtype=int))
    pr_curve = [
        {"recall": round(float(rec[i]), 4), "precision": round(float(prec[i]), 4)}
        for i in idx
    ]
    prob_true, prob_pred = calibration_curve(y_true, np.clip(y_prob, 1e-6, 1 - 1e-6), n_bins=10, strategy="quantile")
    cal_curve = [
        {"mean_pred": round(float(mp), 4), "fraction_pos": round(float(ft), 4)}
        for mp, ft in zip(prob_pred, prob_true)
    ]
    return {"pr_curve": pr_curve, "calibration_curve": cal_curve}


def evaluate_all_models(
    val_models: Dict[str, np.ndarray],
    test_models: Dict[str, np.ndarray],
    y_val: np.ndarray,
    y_test: np.ndarray,
    test_stretch_ids: np.ndarray,
    extra_info: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Compare models on validation and test splits with 95% stretch-cluster bootstrap CIs."""
    rows = []
    model_results: Dict[str, Any] = {}

    for name in test_models:
        m_val = compute_classification_metrics(y_val, val_models[name])
        m_test = compute_classification_metrics(y_test, test_models[name])
        ci_test = bootstrap_ci_by_stretch(y_test, test_models[name], test_stretch_ids, n_boot=1000)
        curves = curve_points(y_test, test_models[name])

        model_results[name] = {
            "val": m_val,
            "test": {**m_test, **ci_test},
            "curves": curves,
        }
        rows.append(
            {
                "model": name,
                "val_ap": m_val["ap"],
                "val_recall_top10": m_val["recall_top10"],
                "test_ap": m_test["ap"],
                "test_ap_ci_low": ci_test["ap_ci95"][0],
                "test_ap_ci_high": ci_test["ap_ci95"][1],
                "test_roc_auc": m_test["roc_auc"],
                "test_recall_top5": m_test["recall_top5"],
                "test_recall_top10": m_test["recall_top10"],
                "test_r10_ci_low": ci_test["recall_top10_ci95"][0],
                "test_r10_ci_high": ci_test["recall_top10_ci95"][1],
                "test_precision_top10": m_test["precision_top10"],
                "test_brier": m_test["brier"],
                "test_log_loss": m_test["log_loss"],
            }
        )

    comp_df = pd.DataFrame(rows).sort_values("test_ap", ascending=False).reset_index(drop=True)
    comp_df.to_csv(ARTIFACTS_DIR / "model_comparison.csv", index=False)

    winner_ap = str(comp_df.iloc[0]["model"])
    winner_val = comp_df.iloc[0]["test_ap"]

    payload = {
        "models": model_results,
        "winner_by_test_ap": winner_ap,
        "winner_test_ap": float(winner_val),
        "positive_rate_val": round(float(y_val.mean()), 4),
        "positive_rate_test": round(float(y_test.mean()), 4),
        "extra": extra_info or {},
    }
    with open(ARTIFACTS_DIR / "metrics.json", "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    return payload
