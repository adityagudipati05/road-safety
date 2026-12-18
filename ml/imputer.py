"""Step 4: k=200 Gower hot-deck imputation, p10/p50/p90 intervals, IV question ranking, OOD, and comparables."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.neighbors import NearestNeighbors

from ml.features import (
    CATEGORICAL_COLS,
    COUNTS_EXTRA_NUMERIC_COLS,
    FULL_EXTRA_NUMERIC_COLS,
    STRUCT_RAW_NUMERIC_COLS,
)

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"

NUMERIC_MATCH_COLS = [
    "length_km",
    "carriageway_width_m",
    "shoulder_width_m",
    "posted_speed_limit_kmh",
    "v85_speed_kmh",
    "junction_count",
    "surface_age_years",
    "min_curve_radius_m",
    "superelevation_pct",
    "max_gradient_pct",
    "annual_rainfall_mm",
    "aadt",
    "heavy_vehicle_share",
    "two_wheeler_share",
    "slow_vehicle_share",
]

BOOL_MATCH_COLS = [
    "shoulder_paved",
    "village_crossing",
    "school_or_market_nearby",
    "street_lit",
    "drainage_poor",
    "is_curve",
    "blind_crest",
    "fog_dust_corridor",
    "has_chevrons",
    "has_solar_studs",
    "has_rumble_strips",
    "has_speed_signs",
]

NUMERIC_RANGES = {
    "length_km": 2.5,
    "carriageway_width_m": 10.25,
    "shoulder_width_m": 2.5,
    "posted_speed_limit_kmh": 60.0,
    "v85_speed_kmh": 80.0,
    "junction_count": 5.0,
    "surface_age_years": 10.0,
    "min_curve_radius_m": 1000.0,
    "superelevation_pct": 8.0,
    "max_gradient_pct": 9.0,
    "annual_rainfall_mm": 1500.0,
    "aadt": 20000.0,
    "heavy_vehicle_share": 0.4,
    "two_wheeler_share": 0.6,
    "slow_vehicle_share": 0.25,
}


def wilson_ci_95(successes: int, n: int) -> Tuple[float, float]:
    """Exact 95% Wilson score confidence interval for a binomial proportion."""
    if n <= 0:
        return 0.0, 1.0
    z = 1.96
    p = successes / n
    denom = 1.0 + (z * z) / n
    center = (p + (z * z) / (2.0 * n)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + (z * z) / (4.0 * n)) / n)) / denom
    return round(max(0.0, center - half), 4), round(min(1.0, center + half), 4)


def load_reference_df() -> pd.DataFrame:
    p = ARTIFACTS_DIR / "train_reference.parquet"
    if not p.exists():
        raise FileNotFoundError("Missing artifacts/train_reference.parquet — run python -m ml.train_all --allow-simulated")
    return pd.read_parquet(p)


def load_derived_thresholds() -> Dict[str, Any]:
    p = ARTIFACTS_DIR / "derived_thresholds.json"
    if not p.exists():
        return {}
    return json.loads(p.read_text(encoding="utf-8"))


def _apply_hint_buckets(pool: pd.DataFrame, hints: Dict[str, str], thresholds: Dict[str, Any]) -> pd.DataFrame:
    """Filter candidate neighbour pool by vague-phrase buckets derived from training corpus."""
    filtered = pool
    for field, hint_text in hints.items():
        if not hint_text:
            continue
        ht = hint_text.lower()
        sub = filtered
        if field == "heavy_vehicle_share" and "heavy_vehicle_share" in thresholds:
            lots_min = thresholds["heavy_vehicle_share"]["lots_min"]
            low_max = thresholds["heavy_vehicle_share"]["low_max"]
            if any(w in ht for w in ("lot", "heavy", "many", "truck", "busy")):
                sub = filtered[filtered["heavy_vehicle_share"] >= lots_min]
            elif any(w in ht for w in ("few", "rare", "light")):
                sub = filtered[filtered["heavy_vehicle_share"] <= low_max]
        elif field == "aadt" and "aadt" in thresholds:
            heavy_min = thresholds["aadt"]["heavy_min"]
            light_max = thresholds["aadt"]["light_max"]
            if any(w in ht for w in ("heavy", "busy", "high", "crowded")):
                sub = filtered[filtered["aadt"] >= heavy_min]
            elif any(w in ht for w in ("light", "quiet", "low", "empty")):
                sub = filtered[filtered["aadt"] <= light_max]
        elif field == "min_curve_radius_m" and "min_curve_radius_m" in thresholds:
            sharp_max = thresholds["min_curve_radius_m"]["sharp_max"]
            if any(w in ht for w in ("sharp", "hairpin", "tight")):
                sub = filtered[(filtered["is_curve"] == 1) & (filtered["min_curve_radius_m"] <= sharp_max)]
        elif field == "annual_rainfall_mm" and "annual_rainfall_mm" in thresholds:
            rain_min = thresholds["annual_rainfall_mm"]["heavy_min"]
            if any(w in ht for w in ("heavy", "monsoon", "wet", "flood")):
                sub = filtered[filtered["annual_rainfall_mm"] >= rain_min]
        elif field == "max_gradient_pct" and "max_gradient_pct" in thresholds:
            steep_min = thresholds["max_gradient_pct"]["steep_min"]
            if any(w in ht for w in ("steep", "ghat", "hill")):
                sub = filtered[filtered["max_gradient_pct"] >= steep_min]
        if len(sub) >= 200:
            filtered = sub
    return filtered


def build_hotdeck_completions(
    known_fields: Dict[str, Any],
    hints: Dict[str, str] | None = None,
    ref_df: pd.DataFrame | None = None,
    k: int = 200,
    seed: int = 2026,
) -> Tuple[pd.DataFrame, List[str]]:
    """Sample k=200 nearest training stretch-years by Gower distance over known fields."""
    ref = ref_df if ref_df is not None else load_reference_df()
    thresholds = load_derived_thresholds()

    pool = ref
    if known_fields.get("road_class"):
        sub = pool[pool["road_class"] == known_fields["road_class"]]
        if len(sub) >= k:
            pool = sub
    if known_fields.get("terrain"):
        sub = pool[pool["terrain"] == known_fields["terrain"]]
        if len(sub) >= k:
            pool = sub
    if known_fields.get("is_curve") is not None:
        sub = pool[pool["is_curve"] == float(known_fields["is_curve"])]
        if len(sub) >= k:
            pool = sub

    if hints:
        pool = _apply_hint_buckets(pool, hints, thresholds)

    # Compute mixed Gower distance over known fields
    n_pool = len(pool)
    dists = np.zeros(n_pool, dtype=float)
    n_used = 0

    for col in CATEGORICAL_COLS:
        if col in known_fields and known_fields[col] is not None:
            dists += (pool[col].astype(str).to_numpy() != str(known_fields[col])).astype(float)
            n_used += 1

    for col in BOOL_MATCH_COLS:
        if col in known_fields and known_fields[col] is not None:
            target_b = float(bool(known_fields[col]))
            col_vals = pool[col].fillna(target_b).to_numpy(dtype=float)
            dists += np.abs(col_vals - target_b)
            n_used += 1

    for col in NUMERIC_MATCH_COLS:
        if col in known_fields and known_fields[col] is not None:
            target_v = float(known_fields[col])
            rng_scale = NUMERIC_RANGES.get(col, max(abs(target_v), 1.0))
            col_vals = pool[col].fillna(target_v).to_numpy(dtype=float)
            dists += np.minimum(1.0, np.abs(col_vals - target_v) / rng_scale)
            n_used += 1

    if n_used > 0:
        dists /= float(n_used)

    # Deterministic tie-break + select k nearest
    top_idx = np.argsort(dists, kind="mergesort")[: min(k, n_pool)]
    completions = pool.iloc[top_idx].copy().reset_index(drop=True)

    # Pin every known field into all 200 completions (never overwrite user facts!)
    all_model_inputs = (
        STRUCT_RAW_NUMERIC_COLS
        + COUNTS_EXTRA_NUMERIC_COLS
        + FULL_EXTRA_NUMERIC_COLS
        + ["aadt"]
        + BOOL_MATCH_COLS
        + CATEGORICAL_COLS
    )
    imputed_fields: List[str] = []
    for col in all_model_inputs:
        if col in known_fields and known_fields[col] is not None:
            completions[col] = known_fields[col]
        else:
            imputed_fields.append(col)

    # Derived curve consistency if radius stated or straight stated
    if known_fields.get("is_curve") == 0:
        completions["safe_speed_dry_kmh"] = np.nan
    elif known_fields.get("min_curve_radius_m") is not None:
        r_v = float(known_fields["min_curve_radius_m"])
        completions["is_curve"] = 1.0 if r_v < 500.0 else 0.0
        e_pct = completions["superelevation_pct"].fillna(5.0).to_numpy(dtype=float)
        if r_v < 500.0:
            completions["safe_speed_dry_kmh"] = np.clip(np.sqrt(127.0 * r_v * (e_pct / 100.0 + 0.15)), 20.0, 120.0)
        else:
            completions["safe_speed_dry_kmh"] = np.nan

    return completions, imputed_fields


def rank_questions_by_info_value(
    completions: pd.DataFrame,
    probs_200: np.ndarray,
    candidate_unknowns: List[str],
) -> List[Dict[str, Any]]:
    """Measure variance in risk probability explained by each unknown field across the 200 completions."""
    total_var = float(np.var(probs_200))
    ranked: List[Dict[str, Any]] = []
    for field in candidate_unknowns:
        if field not in completions.columns:
            continue
        vals = completions[field]
        if vals.nunique(dropna=True) <= 1:
            ranked.append({"field": field, "variance_explained": 0.0})
            continue
        if pd.api.types.is_numeric_dtype(vals) and vals.nunique() > 6:
            try:
                groups = pd.qcut(vals.fillna(vals.median()), q=4, duplicates="drop")
            except Exception:
                groups = vals.fillna(-1)
        else:
            groups = vals.fillna("missing").astype(str)

        tmp = pd.DataFrame({"g": groups, "p": probs_200})
        group_means = tmp.groupby("g", observed=True)["p"].transform("mean").to_numpy()
        explained_var = float(np.var(group_means))
        ratio = round(explained_var / max(total_var, 1e-9), 4) if total_var > 1e-9 else 0.0
        ranked.append({"field": field, "variance_explained": ratio})

    ranked.sort(key=lambda d: d["variance_explained"], reverse=True)
    return ranked


def check_ood(
    median_row: Dict[str, Any],
    X_scaled_row: np.ndarray,
    variant: str,
) -> Dict[str, Any]:
    """Check 1st/99th numeric bounds, unseen categories, and scaled kNN distance vs validation p95."""
    ood_path = ARTIFACTS_DIR / "variants" / variant / "ood_stats.joblib"
    if not ood_path.exists():
        return {"is_ood": False, "flags": [], "knn_distance": None, "knn_p95": None}

    stats = joblib.load(ood_path)
    flags: List[str] = []

    for col, bounds in stats["numeric_bounds"].items():
        val = median_row.get(col)
        if val is None or (isinstance(val, float) and math.isnan(val)):
            continue
        fval = float(val)
        if fval < bounds["p01"] or fval > bounds["p99"]:
            flags.append(f"{col}={fval:g} outside training 1st–99th pct [{bounds['p01']:g}, {bounds['p99']:g}]")

    for col, vocab in stats["cat_vocab"].items():
        val = median_row.get(col)
        if val is not None and str(val) not in vocab:
            flags.append(f"{col}='{val}' unseen in training corpus")

    nn = NearestNeighbors(n_neighbors=10, metric="euclidean")
    nn.fit(stats["ref_pts"])
    dists, _ = nn.kneighbors(X_scaled_row.reshape(1, -1))
    mean_d = float(dists.mean())
    if mean_d > float(stats["knn_p95"]):
        flags.append(f"feature-space kNN distance {mean_d:.2f} exceeds 95th-pct validation threshold {stats['knn_p95']:.2f}")

    return {
        "is_ood": len(flags) > 0,
        "flags": flags,
        "knn_distance": round(mean_d, 3),
        "knn_p95": stats["knn_p95"],
    }


def compute_comparables(
    stated_fields: Dict[str, Any],
    ref_df: pd.DataFrame | None = None,
    min_n: int = 30,
) -> Dict[str, Any]:
    """Find matching training stretch-years by stated fields and compute observed FS rate + 95% Wilson CI."""
    ref = ref_df if ref_df is not None else load_reference_df()

    # Priority order of discrete matching keys
    priority_keys = [
        "road_class",
        "terrain",
        "lane_config",
        "is_curve",
        "street_lit",
        "village_crossing",
        "surface_condition",
        "drainage_poor",
        "state",
    ]
    active_keys = [k for k in priority_keys if stated_fields.get(k) is not None]
    dropped: List[str] = []

    matched = ref
    while active_keys:
        sub = ref
        for k in active_keys:
            val = stated_fields[k]
            if k in ("is_curve", "street_lit", "village_crossing", "drainage_poor"):
                sub = sub[sub[k] == float(bool(val))]
            else:
                sub = sub[sub[k].astype(str) == str(val)]
        if len(sub) >= min_n or len(active_keys) == 1:
            matched = sub
            break
        dropped.append(active_keys.pop())

    n = int(len(matched))
    if n == 0:
        return {
            "n": 0,
            "observed_fs_rate": None,
            "ci95": None,
            "matched_on": [],
            "dropped_fields": dropped,
            "message": "Too few comparable stretches in training data.",
        }

    pos = int(matched["label_next_year_fatal_or_serious"].sum())
    lo, hi = wilson_ci_95(pos, n)
    return {
        "n": n,
        "observed_fs_count": pos,
        "observed_fs_rate": round(pos / n, 4),
        "ci95": [lo, hi],
        "matched_on": active_keys,
        "dropped_fields": dropped,
        "message": (
            f"Observed next-year fatal/serious rate: {round(100*pos/n, 1)}% "
            f"(95% CI {round(100*lo,1)}%–{round(100*hi,1)}%, n={n:,} matched stretches)."
        ),
    }
