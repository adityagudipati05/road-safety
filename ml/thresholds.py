"""Derived empirical thresholds from training corpus (§17) and OOD reference stats (§4.4)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

import joblib
import numpy as np
import pandas as pd
from sklearn.neighbors import NearestNeighbors

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def compute_and_save_derived_thresholds(train_df: pd.DataFrame) -> Dict[str, Any]:
    """Compute empirical terciles/percentiles from training data for vague-word buckets."""
    aadt = train_df["aadt"].dropna()
    heavy = train_df["heavy_vehicle_share"].dropna()
    twov = train_df["two_wheeler_share"].dropna()
    slow = train_df["slow_vehicle_share"].dropna()
    rain = train_df["annual_rainfall_mm"].dropna()
    grad = train_df["max_gradient_pct"].dropna()
    curves = train_df.loc[train_df["is_curve"] == 1, "min_curve_radius_m"].dropna()

    thresholds = {
        "aadt": {
            "light_max": round(float(np.percentile(aadt, 33.3)), 0),
            "heavy_min": round(float(np.percentile(aadt, 66.7)), 0),
            "median": round(float(np.median(aadt)), 0),
            "n": int(len(aadt)),
        },
        "heavy_vehicle_share": {
            "low_max": round(float(np.percentile(heavy, 33.3)), 3),
            "lots_min": round(float(np.percentile(heavy, 66.7)), 3),
            "median": round(float(np.median(heavy)), 3),
            "n": int(len(heavy)),
        },
        "two_wheeler_share": {
            "low_max": round(float(np.percentile(twov, 33.3)), 3),
            "high_min": round(float(np.percentile(twov, 66.7)), 3),
            "median": round(float(np.median(twov)), 3),
            "n": int(len(twov)),
        },
        "slow_vehicle_share": {
            "high_min": round(float(np.percentile(slow, 66.7)), 3),
            "median": round(float(np.median(slow)), 3),
            "n": int(len(slow)),
        },
        "min_curve_radius_m": {
            "sharp_max": round(float(np.percentile(curves, 25.0)), 0) if len(curves) else 150.0,
            "moderate_max": round(float(np.percentile(curves, 75.0)), 0) if len(curves) else 300.0,
            "median_curve": round(float(np.median(curves)), 0) if len(curves) else 200.0,
            "n": int(len(curves)),
        },
        "annual_rainfall_mm": {
            "low_max": round(float(np.percentile(rain, 33.3)), 0),
            "heavy_min": round(float(np.percentile(rain, 66.7)), 0),
            "median": round(float(np.median(rain)), 0),
            "n": int(len(rain)),
        },
        "max_gradient_pct": {
            "steep_min": round(float(np.percentile(grad, 75.0)), 1),
            "median": round(float(np.median(grad)), 1),
            "n": int(len(grad)),
        },
    }
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    (ARTIFACTS_DIR / "derived_thresholds.json").write_text(json.dumps(thresholds, indent=2), encoding="utf-8")
    return thresholds


def fit_and_save_ood_stats(
    train_df: pd.DataFrame,
    X_train: np.ndarray,
    X_val: np.ndarray,
    variant_dir: Path,
    seed: int = 2026,
) -> Dict[str, Any]:
    """Compute per-feature 1st/99th percentiles and 95th-pct validation kNN distance."""
    numeric_bounds: Dict[str, Dict[str, float]] = {}
    for col in [
        "length_km",
        "carriageway_width_m",
        "shoulder_width_m",
        "posted_speed_limit_kmh",
        "v85_speed_kmh",
        "min_curve_radius_m",
        "superelevation_pct",
        "max_gradient_pct",
        "annual_rainfall_mm",
        "aadt",
        "heavy_vehicle_share",
        "two_wheeler_share",
        "slow_vehicle_share",
        "junction_count",
        "crashes_total",
    ]:
        if col in train_df.columns:
            s = pd.to_numeric(train_df[col], errors="coerce").dropna()
            if not s.empty:
                numeric_bounds[col] = {
                    "p01": round(float(np.percentile(s, 1.0)), 4),
                    "p99": round(float(np.percentile(s, 99.0)), 4),
                }

    cat_vocab: Dict[str, list[str]] = {}
    for col in ["state", "road_class", "terrain", "lane_config", "surface_type", "surface_condition"]:
        if col in train_df.columns:
            cat_vocab[col] = sorted(train_df[col].dropna().astype(str).unique().tolist())

    rng = np.random.default_rng(seed)
    sample_idx = rng.choice(len(X_train), size=min(5000, len(X_train)), replace=False)
    ref_pts = X_train[sample_idx].astype(np.float32)

    nn = NearestNeighbors(n_neighbors=10, metric="euclidean", n_jobs=-1)
    nn.fit(ref_pts)
    val_sample = X_val[rng.choice(len(X_val), size=min(2000, len(X_val)), replace=False)]
    dists, _ = nn.kneighbors(val_sample)
    mean_dists = dists.mean(axis=1)
    knn_p95 = float(np.percentile(mean_dists, 95.0))

    stats = {
        "numeric_bounds": numeric_bounds,
        "cat_vocab": cat_vocab,
        "knn_p95": round(knn_p95, 4),
        "ref_pts": ref_pts,
    }
    joblib.dump(stats, variant_dir / "ood_stats.joblib")
    return {"knn_p95": round(knn_p95, 4), "n_bounds": len(numeric_bounds)}
