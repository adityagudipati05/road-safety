"""Second model: Crash Severity Estimator with empirical marginalisation over unstated conditions (§4.6)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"

SEV_CAT_COLS = [
    "hour_bucket",
    "light",
    "weather",
    "road_surface",
    "primary_vehicle",
    "cause",
    "road_class",
    "terrain",
]
SEV_NUM_COLS = [
    "hour",
    "day_of_week",
    "month",
    "posted_speed_limit_kmh",
    "junction_count",
]
SEV_BIN_COLS = [
    "is_weekend",
    "is_curve",
    "street_lit",
    "village_crossing",
]


def _hour_bucket(h: pd.Series) -> pd.Series:
    return pd.cut(
        h,
        bins=[-1, 4, 10, 16, 20, 23],
        labels=["late_night_0_4", "morning_5_10", "midday_11_16", "evening_peak_17_20", "night_21_23"],
    ).astype(str)


def prepare_severity_frame(crashes: pd.DataFrame, stretches: pd.DataFrame) -> pd.DataFrame:
    """Join crash records to stretch-year context (or static stretch context outside 2016-2024)."""
    ctx_cols = [
        "stretch_id",
        "year",
        "road_class",
        "terrain",
        "is_curve",
        "street_lit",
        "posted_speed_limit_kmh",
        "junction_count",
        "village_crossing",
    ]
    sy = stretches[ctx_cols].copy()
    static = sy.sort_values("year").drop_duplicates("stretch_id", keep="last").drop(columns=["year"])

    merged = crashes.merge(sy, on=["stretch_id", "year"], how="left")
    missing_mask = merged["road_class"].isna()
    if missing_mask.any():
        fill_df = merged.loc[missing_mask, ["stretch_id"]].merge(static, on="stretch_id", how="left")
        for col in ["road_class", "terrain", "is_curve", "street_lit", "posted_speed_limit_kmh", "junction_count", "village_crossing"]:
            merged.loc[missing_mask, col] = fill_df[col].to_numpy()

    merged["is_curve"] = pd.to_numeric(merged["is_curve"], errors="coerce").fillna(0.0)
    merged["street_lit"] = pd.to_numeric(merged["street_lit"], errors="coerce").fillna(0.0)
    merged["village_crossing"] = pd.to_numeric(merged["village_crossing"], errors="coerce").fillna(0.0)
    merged["posted_speed_limit_kmh"] = pd.to_numeric(merged["posted_speed_limit_kmh"], errors="coerce").fillna(70.0)
    merged["junction_count"] = pd.to_numeric(merged["junction_count"], errors="coerce").fillna(1.0)
    merged["is_weekend"] = merged["day_of_week"].isin([4, 5, 6]).astype(float)
    merged["hour_bucket"] = _hour_bucket(merged["hour"])
    merged["is_fatal_or_serious"] = merged["severity"].isin(["fatal", "serious"]).astype(int)
    return merged


def _compute_marginal_relative_risks(
    lr_pipe: Pipeline,
    ref_df: pd.DataFrame,
    feat_cols: List[str],
    seed: int = 2026,
) -> Dict[str, Any]:
    """Compute model-based relative risks with bootstrap CIs over training marginal distribution."""
    rng = np.random.default_rng(seed)
    sample = ref_df.sample(n=min(1500, len(ref_df)), random_state=seed).copy()

    def _mean_prob_with(col: str, val: Any) -> np.ndarray:
        tmp = sample[feat_cols].copy()
        tmp[col] = val
        return lr_pipe.predict_proba(tmp)[:, 1]

    p_night = _mean_prob_with("light", "night")
    p_day = _mean_prob_with("light", "day")
    p_wet = _mean_prob_with("road_surface", "wet")
    p_dry = _mean_prob_with("road_surface", "dry")

    def _boot_ratio(num_arr: np.ndarray, den_arr: np.ndarray) -> Dict[str, Any]:
        ratios = []
        n = len(num_arr)
        for _ in range(200):
            idx = rng.integers(0, n, size=n)
            ratios.append(float(num_arr[idx].mean() / max(den_arr[idx].mean(), 1e-6)))
        return {
            "mean_num_pct": round(float(num_arr.mean() * 100), 1),
            "mean_den_pct": round(float(den_arr.mean() * 100), 1),
            "relative_risk": round(float(num_arr.mean() / max(den_arr.mean(), 1e-6)), 3),
            "ci95": [round(float(np.percentile(ratios, 2.5)), 3), round(float(np.percentile(ratios, 97.5)), 3)],
        }

    by_veh = {}
    p_car = _mean_prob_with("primary_vehicle", "car")
    for veh in ["two_wheeler", "pedestrian", "car", "truck", "bus", "tractor_or_slow"]:
        pv = _mean_prob_with("primary_vehicle", veh)
        by_veh[veh] = _boot_ratio(pv, p_car)

    return {
        "night_vs_day": _boot_ratio(p_night, p_day),
        "wet_vs_dry": _boot_ratio(p_wet, p_dry),
        "by_vehicle_vs_car": by_veh,
    }


def train_severity_model(
    stretch_csv: Path | None = None,
    crash_csv: Path | None = None,
    seed: int = 2026,
) -> Dict[str, Any]:
    stretch_csv = stretch_csv or (ROOT / "data_raw" / "stretch_year_dataset.csv")
    crash_csv = crash_csv or (ROOT / "data_raw" / "crash_records.csv")

    stretches = pd.read_csv(stretch_csv)
    crashes = pd.read_csv(crash_csv)
    df = prepare_severity_frame(crashes, stretches)

    feat_cols = SEV_CAT_COLS + SEV_NUM_COLS + SEV_BIN_COLS
    train_df = df[df["year"] <= 2021].copy()
    val_df = df[df["year"] == 2022].copy()
    test_df = df[df["year"] >= 2023].copy()

    pre = ColumnTransformer(
        transformers=[
            ("num", StandardScaler(), SEV_NUM_COLS),
            ("bin", "passthrough", SEV_BIN_COLS),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), SEV_CAT_COLS),
        ]
    )

    lr_pipe = Pipeline(
        [
            ("pre", pre),
            ("clf", LogisticRegression(C=0.3, max_iter=1000, random_state=seed)),
        ]
    )
    lr_pipe.fit(train_df[feat_cols], train_df["is_fatal_or_serious"])

    hgb_pipe = Pipeline(
        [
            ("pre", pre),
            (
                "clf",
                HistGradientBoostingClassifier(
                    max_iter=200, learning_rate=0.05, max_depth=5, random_state=seed
                ),
            ),
        ]
    )
    hgb_pipe.fit(train_df[feat_cols], train_df["is_fatal_or_serious"])

    y_te = test_df["is_fatal_or_serious"].to_numpy()
    p_lr = lr_pipe.predict_proba(test_df[feat_cols])[:, 1]
    p_hgb = hgb_pipe.predict_proba(test_df[feat_cols])[:, 1]

    rel_risks = _compute_marginal_relative_risks(lr_pipe, train_df, feat_cols, seed=seed)

    # Empirical crash sample for runtime marginalisation (strictly from train_df <= 2021)
    ref_sample = train_df[feat_cols].sample(n=min(6000, len(train_df)), random_state=seed).reset_index(drop=True)

    night_rate = float(df[df["light"] == "night"]["is_fatal_or_serious"].mean())
    day_rate = float(df[df["light"] == "day"]["is_fatal_or_serious"].mean())
    wet_rate = float(df[df["road_surface"] == "wet"]["is_fatal_or_serious"].mean())
    dry_rate = float(df[df["road_surface"] == "dry"]["is_fatal_or_serious"].mean())

    by_vehicle = (
        df.groupby("primary_vehicle")
        .agg(
            crashes=("crash_id", "count"),
            fatal_serious_pct=("is_fatal_or_serious", lambda s: round(float(s.mean()) * 100, 1)),
            deaths=("deaths", "sum"),
        )
        .reset_index()
        .sort_values("crashes", ascending=False)
        .to_dict(orient="records")
    )
    by_cause = (
        df.groupby("cause")
        .agg(
            crashes=("crash_id", "count"),
            fatal_serious_pct=("is_fatal_or_serious", lambda s: round(float(s.mean()) * 100, 1)),
        )
        .reset_index()
        .sort_values("crashes", ascending=False)
        .to_dict(orient="records")
    )
    by_hour = (
        df.groupby("hour")
        .agg(
            fatal_serious=("is_fatal_or_serious", "sum"),
            slight=("is_fatal_or_serious", lambda s: int((1 - s).sum())),
            deaths=("deaths", "sum"),
            total=("crash_id", "count"),
        )
        .reset_index()
        .to_dict(orient="records")
    )

    hm = (
        df.groupby(["day_of_week", "hour"])
        .agg(
            fatal=("severity", lambda s: int((s == "fatal").sum())),
            serious=("severity", lambda s: int((s == "serious").sum())),
            slight=("severity", lambda s: int((~s.isin(["fatal", "serious"])).sum())),
            total=("crash_id", "count"),
        )
        .reset_index()
    )
    hm["fatal_serious"] = hm["fatal"] + hm["serious"]
    heatmap = hm.to_dict(orient="records")

    bundle = {
        "lr_pipeline": lr_pipe,
        "hgb_pipeline": hgb_pipe,
        "feat_cols": feat_cols,
        "ref_sample": ref_sample,
        "relative_risks": rel_risks,
    }
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, ARTIFACTS_DIR / "severity_model.joblib")

    summary = {
        "n_crashes_total": int(len(df)),
        "train_rows": int(len(train_df)),
        "val_rows": int(len(val_df)),
        "test_rows": int(len(test_df)),
        "overall_fatal_serious_rate": round(float(df["is_fatal_or_serious"].mean()), 4),
        "metrics": {
            "lr": {
                "test_ap": round(float(average_precision_score(y_te, p_lr)), 4),
                "test_roc_auc": round(float(roc_auc_score(y_te, p_lr)), 4),
                "test_brier": round(float(brier_score_loss(y_te, p_lr)), 4),
            },
            "hgb": {
                "test_ap": round(float(average_precision_score(y_te, p_hgb)), 4),
                "test_roc_auc": round(float(roc_auc_score(y_te, p_hgb)), 4),
                "test_brier": round(float(brier_score_loss(y_te, p_hgb)), 4),
            },
        },
        "relative_risks": rel_risks,
        "condition_rates": {
            "day_pct": round(day_rate * 100, 1),
            "night_pct": round(night_rate * 100, 1),
            "night_vs_day_ratio": round(night_rate / max(day_rate, 1e-6), 2),
            "dry_pct": round(dry_rate * 100, 1),
            "wet_pct": round(wet_rate * 100, 1),
            "wet_vs_dry_ratio": round(wet_rate / max(dry_rate, 1e-6), 2),
        },
        "by_vehicle": by_vehicle,
        "by_cause": by_cause,
        "by_hour": by_hour,
        "heatmap": heatmap,
    }
    (ARTIFACTS_DIR / "severity_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def predict_crash_severity(bundle: Dict[str, Any], conditions: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """Predict P(fatal or serious | stated conditions) by marginalising unstated fields over training crashes (§4.6)."""
    cond = conditions or {}
    ref: pd.DataFrame = bundle["ref_sample"].copy()
    feat_cols: List[str] = bundle["feat_cols"]

    # Match reference crash pool to stated stretch context where possible (relax if < 80 crashes)
    ctx_filters = [
        ("road_class", cond.get("road_class")),
        ("is_curve", float(bool(cond["is_curve"])) if cond.get("is_curve") is not None else None),
        ("street_lit", float(bool(cond["street_lit"])) if cond.get("street_lit") is not None else None),
    ]
    pool = ref
    for col, val in ctx_filters:
        if val is not None:
            sub = pool[pool[col] == val]
            if len(sub) >= 80:
                pool = sub

    matched_n = int(len(pool))
    draws = pool.iloc[: min(500, matched_n)].copy()

    # Pin ONLY stated conditions & stated stretch context; leave unstated fields to empirical joint distribution
    condition_keys = ["hour", "light", "weather", "road_surface", "day_of_week", "month", "primary_vehicle", "cause"]
    stretch_keys = ["road_class", "terrain", "is_curve", "street_lit", "posted_speed_limit_kmh", "junction_count", "village_crossing"]

    stated_conds: Dict[str, Any] = {}
    marginalized_over: List[str] = []

    for k in condition_keys:
        val = cond.get(k)
        if val is not None and val != "":
            if k in ("hour", "day_of_week", "month"):
                val = int(val)
            draws[k] = val
            stated_conds[k] = val
            if k == "hour":
                draws["hour_bucket"] = str(_hour_bucket(pd.Series([val])).iloc[0])
            if k == "day_of_week":
                draws["is_weekend"] = float(int(val) in (4, 5, 6))
        else:
            marginalized_over.append(k)

    for k in stretch_keys:
        val = cond.get(k)
        if val is not None and val != "":
            if k in ("is_curve", "street_lit", "village_crossing"):
                draws[k] = float(bool(val))
            elif k in ("posted_speed_limit_kmh", "junction_count"):
                draws[k] = float(val)
            else:
                draws[k] = str(val)

    p_lr_vec = bundle["lr_pipeline"].predict_proba(draws[feat_cols])[:, 1]
    p_hgb_vec = bundle["hgb_pipeline"].predict_proba(draws[feat_cols])[:, 1]

    p_lr_mean = float(np.mean(p_lr_vec))
    p_hgb_mean = float(np.mean(p_hgb_vec))

    marg_note = (
        f"Averaged over unstated conditions ({', '.join(marginalized_over)}) across n={matched_n} training crash records."
        if marginalized_over
        else f"All crash conditions stated (stretch context n={matched_n})."
    )

    return {
        "prob_fatal_or_serious": round(p_lr_mean, 4),
        "prob_hgb_comparator": round(p_hgb_mean, 4),
        "matched_n": matched_n,
        "stated_conditions": stated_conds,
        "marginalized_over": marginalized_over,
        "marginalization_note": marg_note,
        "relative_risks": bundle.get("relative_risks", {}),
        "tag": "Model",
    }


if __name__ == "__main__":
    res = train_severity_model()
    print("Severity summary:", json.dumps({k: res[k] for k in ["metrics", "condition_rates"]}, indent=2))
