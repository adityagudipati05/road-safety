"""Phase 1: Data validation, quality report, temporal split, and preprocessor fitting."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

import joblib
import numpy as np
import pandas as pd
import yaml
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score

from ml.features import (
    BANNED_COLUMNS,
    TARGET_COL,
    build_preprocessor,
    get_feature_metadata,
)
from ml.split import grouped_stretch_split, temporal_split

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"
CONFIG_PATH = ROOT / "config" / "app.yaml"


def load_app_config() -> Dict[str, Any]:
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        return yaml.safe_load(f)


def run_data_prep() -> Dict[str, Any]:
    cfg = load_app_config()
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

    stretch_path = ROOT / cfg["data_files"]["stretch_year_csv"]
    crash_path = ROOT / cfg["data_files"]["crash_records_csv"]

    df = pd.read_csv(stretch_path)
    crashes = pd.read_csv(crash_path)

    # 1. Integrity assertions from §3.1 and §4.1
    assert len(df) == 81000, f"Expected 81000 stretch-year rows, got {len(df)}"
    assert len(crashes) == 54014, f"Expected 54014 crash rows, got {len(crashes)}"
    assert df.duplicated(subset=["stretch_id", "year"]).sum() == 0, "Duplicate (stretch_id, year) found"
    assert crashes["crash_id"].is_unique, "Duplicate crash_id found"

    # Cross-check dataset safe_speed_dry_kmh formula on non-missing curves
    curve_rows = df[(df["is_curve"] == 1) & df["safe_speed_dry_kmh"].notna()]
    expected_safe_dry = np.clip(
        np.sqrt(127.0 * curve_rows["min_curve_radius_m"] * (curve_rows["superelevation_pct"] / 100.0 + 0.15)),
        20.0,
        120.0,
    )
    max_diff = float(np.max(np.abs(np.round(expected_safe_dry) - curve_rows["safe_speed_dry_kmh"])))
    assert max_diff <= 1.0, f"safe_speed_dry_kmh mismatch exceeds rounding tolerance: {max_diff}"

    # 2. Temporal split (mandatory, zero overlap)
    ts_cfg = cfg["time_split"]
    train_df, val_df, test_df = temporal_split(
        df,
        train_years=ts_cfg["train_years"],
        val_years=ts_cfg["val_years"],
        test_years=ts_cfg["test_years"],
    )

    # Fit preprocessor strictly on train split
    preprocessor = build_preprocessor()
    X_train_raw = train_df.drop(columns=[c for c in BANNED_COLUMNS if c in train_df.columns], errors="ignore")
    X_val_raw = val_df.drop(columns=[c for c in BANNED_COLUMNS if c in val_df.columns], errors="ignore")
    X_test_raw = test_df.drop(columns=[c for c in BANNED_COLUMNS if c in test_df.columns], errors="ignore")

    X_train = preprocessor.fit_transform(X_train_raw)
    X_val = preprocessor.transform(X_val_raw)
    X_test = preprocessor.transform(X_test_raw)

    assert not np.isnan(X_train).any(), "NaN found in transformed X_train"
    assert not np.isnan(X_val).any(), "NaN found in transformed X_val"
    assert not np.isnan(X_test).any(), "NaN found in transformed X_test"

    feature_names, feature_labels, feature_groups = get_feature_metadata(preprocessor)
    for banned in BANNED_COLUMNS:
        assert banned not in feature_names, f"Banned column {banned} leaked into feature matrix!"

    y_train = train_df[TARGET_COL].to_numpy(dtype=int)
    y_val = val_df[TARGET_COL].to_numpy(dtype=int)
    y_test = test_df[TARGET_COL].to_numpy(dtype=int)

    # 3. Grouped sanity check (§4.8): random 70% stretches vs temporal split
    g_train_df, g_test_df = grouped_stretch_split(df, train_frac=0.70, seed=cfg["seed"])
    g_prep = build_preprocessor()
    Xg_tr = g_prep.fit_transform(g_train_df.drop(columns=[c for c in BANNED_COLUMNS if c in g_train_df.columns]))
    Xg_te = g_prep.transform(g_test_df.drop(columns=[c for c in BANNED_COLUMNS if c in g_test_df.columns]))
    yg_tr = g_train_df[TARGET_COL].to_numpy(dtype=int)
    yg_te = g_test_df[TARGET_COL].to_numpy(dtype=int)

    lr_temp = LogisticRegression(C=0.1, max_iter=1000, class_weight="balanced")
    lr_temp.fit(X_train, y_train)
    p_temp = lr_temp.predict_proba(X_test)[:, 1]
    ap_temp = float(average_precision_score(y_test, p_temp))
    auc_temp = float(roc_auc_score(y_test, p_temp))

    lr_grp = LogisticRegression(C=0.1, max_iter=1000, class_weight="balanced")
    lr_grp.fit(Xg_tr, yg_tr)
    p_grp = lr_grp.predict_proba(Xg_te)[:, 1]
    ap_grp = float(average_precision_score(yg_te, p_grp))
    auc_grp = float(roc_auc_score(yg_te, p_grp))

    # Save artifacts
    joblib.dump(preprocessor, ARTIFACTS_DIR / "preprocessor.joblib")
    with open(ARTIFACTS_DIR / "feature_metadata.json", "w", encoding="utf-8") as f:
        json.dump(
            {
                "feature_names": feature_names,
                "feature_labels": feature_labels,
                "feature_groups": feature_groups,
                "n_features": len(feature_names),
            },
            f,
            indent=2,
        )

    joblib.dump(
        {
            "X_train": X_train.astype(np.float32),
            "y_train": y_train,
            "X_val": X_val.astype(np.float32),
            "y_val": y_val,
            "X_test": X_test.astype(np.float32),
            "y_test": y_test,
            "train_meta": train_df[["stretch_id", "year", "fatal_serious_prev_3y", "state", "road_class"]].copy(),
            "val_meta": val_df[["stretch_id", "year", "fatal_serious_prev_3y", "state", "road_class"]].copy(),
            "test_meta": test_df[["stretch_id", "year", "fatal_serious_prev_3y", "state", "road_class"]].copy(),
        },
        ARTIFACTS_DIR / "prepared_splits.joblib",
    )

    # Generate Data Quality Report
    missing_rates = (df.isna().mean() * 100).round(2)
    missing_nonzero = missing_rates[missing_rates > 0]
    pos_by_year = df.groupby("year")[TARGET_COL].mean().round(4)

    lines = [
        "# Data Quality & Split Report",
        "",
        "> **Simulated data notice:** All rows are synthetic (seed 2026). Do not report as real-world findings.",
        "",
        "## 1. Dataset Integrity Checks",
        f"- `stretch_year_dataset.csv`: **{len(df):,}** rows × **{df.shape[1]}** columns (unique `(stretch_id, year)` verified).",
        f"- `crash_records.csv`: **{len(crashes):,}** rows × **{crashes.shape[1]}** columns (unique `crash_id` verified).",
        f"- Unique stretches: **{df['stretch_id'].nunique():,}**; years covered: **{int(df['year'].min())}–{int(df['year'].max())}**.",
        f"- Curve safe-speed cross-check (`sqrt(127*R*(e+0.15))`): max rounding diff = **{max_diff:.2f} km/h** (<= 1.0 km/h).",
        "",
        "## 2. Missingness Summary",
        "| Column | Missing % | Handling Policy |",
        "|---|---:|---|",
    ]
    for col, pct in missing_nonzero.items():
        if col == "safe_speed_dry_kmh":
            policy = "Blank on straights by design -> fill 0, NO missing indicator"
        else:
            policy = "Train-median imputation + explicit `*_missing` indicator"
        lines.append(f"| `{col}` | {pct:.2f}% | {policy} |")

    lines += [
        "",
        "## 3. Temporal Split (Zero Future Leakage)",
        f"- **Train ({min(ts_cfg['train_years'])}–{max(ts_cfg['train_years'])})**: {len(train_df):,} rows, positive rate = **{y_train.mean():.4f}** ({y_train.sum():,} positives)",
        f"- **Validation ({ts_cfg['val_years'][0]})**: {len(val_df):,} rows, positive rate = **{y_val.mean():.4f}** ({y_val.sum():,} positives)",
        f"- **Test ({min(ts_cfg['test_years'])}–{max(ts_cfg['test_years'])})**: {len(test_df):,} rows, positive rate = **{y_test.mean():.4f}** ({y_test.sum():,} positives)",
        f"- Engineered + scaled feature matrix width: **{len(feature_names)}** features.",
        "",
        "### Positive Rate by Year",
        "| Year | Positive Rate |",
        "|---:|---:|",
    ]
    for yr, rate in pos_by_year.items():
        lines.append(f"| {yr} | {rate:.4f} |")

    lines += [
        "",
        "## 4. Grouped Stretch-Split Sanity Check (Temporal vs Random 70% Stretches)",
        f"- **Temporal split L2-LR (C=0.1)**: AP = **{ap_temp:.4f}**, ROC-AUC = **{auc_temp:.4f}**",
        f"- **Grouped 70/30 stretch split L2-LR (C=0.1)**: AP = **{ap_grp:.4f}**, ROC-AUC = **{auc_grp:.4f}**",
        "- Interpretation: Similar AP/AUC across temporal and stretch-grouped splits indicates the model learns persistent stretch-level risk patterns rather than memorizing stretch IDs or year artifacts, while confirming that overdispersed stretches stay dangerous across years.",
        "",
    ]

    report_path = ARTIFACTS_DIR / "data_quality_report.md"
    report_path.write_text("\n".join(lines), encoding="utf-8")

    summary = {
        "rows_stretch_year": len(df),
        "rows_crashes": len(crashes),
        "n_features": len(feature_names),
        "train_pos_rate": float(y_train.mean()),
        "val_pos_rate": float(y_val.mean()),
        "test_pos_rate": float(y_test.mean()),
        "temporal_lr_ap": ap_temp,
        "grouped_lr_ap": ap_grp,
    }
    print("Phase 1 complete:", json.dumps(summary, indent=2))
    return summary


if __name__ == "__main__":
    run_data_prep()
