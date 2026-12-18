"""Second model: Crash Severity Estimator on crash_records.csv (fatal/serious given crash conditions)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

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
    merged["posted_speed_limit_kmh"] = pd.to_numeric(merged["posted_speed_limit_kmh"], errors="coerce").fillna(60.0)
    merged["junction_count"] = pd.to_numeric(merged["junction_count"], errors="coerce").fillna(1.0)
    merged["is_weekend"] = merged["day_of_week"].isin([4, 5, 6]).astype(float)
    merged["hour_bucket"] = _hour_bucket(merged["hour"])
    merged["is_fatal_or_serious"] = merged["severity"].isin(["fatal", "serious"]).astype(int)
    return merged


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

    # Relative risk & descriptive condition tables from crash_records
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

    # Heatmap hour x day_of_week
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
    }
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
    with open(ARTIFACTS_DIR / "severity_summary.json", "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)
    return summary


def predict_crash_severity(bundle: Dict[str, Any], conditions: Dict[str, Any]) -> Dict[str, Any]:
    """Predict P(fatal or serious | crash conditions) using the interpretable LR severity model."""
    hour = int(conditions.get("hour", 21))
    row = {
        "hour": hour,
        "hour_bucket": str(_hour_bucket(pd.Series([hour])).iloc[0]),
        "light": conditions.get("light", "night"),
        "weather": conditions.get("weather", "clear"),
        "road_surface": conditions.get("road_surface", "dry"),
        "day_of_week": int(conditions.get("day_of_week", 5)),
        "is_weekend": float(int(conditions.get("day_of_week", 5)) in (4, 5, 6)),
        "month": int(conditions.get("month", 7)),
        "primary_vehicle": conditions.get("primary_vehicle", "two_wheeler"),
        "cause": conditions.get("cause", "over_speeding"),
        "road_class": conditions.get("road_class", "NH"),
        "terrain": conditions.get("terrain", "plain"),
        "is_curve": float(bool(conditions.get("is_curve", True))),
        "street_lit": float(bool(conditions.get("street_lit", False))),
        "posted_speed_limit_kmh": float(conditions.get("posted_speed_limit_kmh", 80)),
        "junction_count": float(conditions.get("junction_count", 1)),
        "village_crossing": float(bool(conditions.get("village_crossing", False))),
    }
    df_row = pd.DataFrame([row])[bundle["feat_cols"]]
    prob_lr = float(bundle["lr_pipeline"].predict_proba(df_row)[0, 1])
    prob_hgb = float(bundle["hgb_pipeline"].predict_proba(df_row)[0, 1])
    return {
        "prob_fatal_or_serious": round(prob_lr, 4),
        "prob_hgb_comparator": round(prob_hgb, 4),
        "inputs": row,
        "tag": "Calculated",
    }


if __name__ == "__main__":
    res = train_severity_model()
    print("Severity summary:", json.dumps({k: res[k] for k in ["metrics", "condition_rates"]}, indent=2))
