"""Step 3: Train three variants (struct, counts, full), compute OOD stats, derived thresholds, and registry."""

from __future__ import annotations

import argparse
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

import joblib
import numpy as np
import pandas as pd
import shap
import yaml
from sklearn.metrics import average_precision_score

from ml.baseline_logreg import train_baseline_logreg
from ml.calibrate import fit_best_calibrator
from ml.evaluate import compute_classification_metrics, evaluate_all_models
from ml.features import (
    BANNED_COLUMNS,
    TARGET_COL,
    VALID_VARIANTS,
    build_preprocessor,
    get_feature_metadata,
)
from ml.hybrid_nn_lr import train_hybrid_model
from ml.provenance import load_data_source_config, write_data_provenance
from ml.season_model import fit_and_save_season_model
from ml.severity_model import train_severity_model
from ml.split import temporal_split
from ml.thresholds import compute_and_save_derived_thresholds, fit_and_save_ood_stats
from ml.wrappers import PreprocessorModelWrapper
from ml.xgb_model import train_xgb_model

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"
APP_CFG_PATH = ROOT / "config" / "app.yaml"


def _subgroup_metrics(df_test: pd.DataFrame, y_test: np.ndarray, y_prob: np.ndarray) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for col in ("road_class", "terrain"):
        sub = {}
        for val, grp in df_test.groupby(col):
            idx = grp.index.to_numpy()
            if len(idx) >= 50 and y_test[idx].sum() >= 5:
                sub[str(val)] = {
                    "n": int(len(idx)),
                    "ap": round(float(average_precision_score(y_test[idx], y_prob[idx])), 4),
                }
        out[col] = sub
    # Temporal stability per test year
    per_year = {}
    for yr, grp in df_test.groupby("year"):
        idx = grp.index.to_numpy()
        if y_test[idx].sum() >= 5:
            per_year[str(int(yr))] = {
                "n": int(len(idx)),
                "ap": round(float(average_precision_score(y_test[idx], y_prob[idx])), 4),
            }
    out["by_year"] = per_year
    return out


def run_train_all(
    allow_simulated: bool = False,
    run_nn_search: bool = True,
    xgb_trials: int = 15,
    seed: int = 2026,
) -> Dict[str, Any]:
    ds_cfg = load_data_source_config()
    if ds_cfg["mode"] == "simulated" and not allow_simulated:
        raise RuntimeError(
            "config/data_source.yaml is set to mode: simulated. Pass --allow-simulated explicitly to train on synthetic data."
        )
    if ds_cfg["mode"] == "simulated":
        print("WARNING: Training on SIMULATED data (seed 2026). Results reflect generator assumptions, not field data.")

    with open(APP_CFG_PATH, "r", encoding="utf-8") as f:
        app_cfg = yaml.safe_load(f)

    src = ds_cfg["sources"][0]
    stretch_csv = ROOT / src["stretch_year_csv"]
    crash_csv = ROOT / src["crash_records_csv"]

    df = pd.read_csv(stretch_csv)
    crashes = pd.read_csv(crash_csv)

    provenance = write_data_provenance(
        mode=ds_cfg["mode"],
        source_names=[s["name"] for s in ds_cfg["sources"]],
        stretch_csv=stretch_csv,
        crash_csv=crash_csv,
        is_simulated=bool(src.get("is_simulated", True)),
        df_stretches=df,
        df_crashes=crashes,
    )

    ts_cfg = app_cfg["time_split"]
    train_df, val_df, test_df = temporal_split(
        df,
        train_years=ts_cfg["train_years"],
        val_years=ts_cfg["val_years"],
        test_years=ts_cfg["test_years"],
    )
    y_train = train_df[TARGET_COL].to_numpy(dtype=int)
    y_val = val_df[TARGET_COL].to_numpy(dtype=int)
    y_test = test_df[TARGET_COL].to_numpy(dtype=int)

    # Compute & save empirical vague-word thresholds from training split (§17)
    derived_thresholds = compute_and_save_derived_thresholds(train_df)

    # Naive history baseline (for ablation comparison & validation gate)
    hist_val = val_df["fatal_serious_prev_3y"].fillna(0).to_numpy(dtype=float)
    hist_test = test_df["fatal_serious_prev_3y"].fillna(0).to_numpy(dtype=float)
    base_rate = float(y_train.mean())
    p_hist_val = np.clip(base_rate * 0.6 + 0.12 * hist_val, 0.02, 0.95)
    p_hist_test = np.clip(base_rate * 0.6 + 0.12 * hist_test, 0.02, 0.95)
    hist_val_ap = float(average_precision_score(y_val, p_hist_val))

    # Save compact training reference rows for k=200 Gower hot-deck imputation & comparables
    # Keep 2021-2022 recent pre-test rows (18,000 rows) + sample so kNN is fast (<0.15s) and strictly leak-free
    ref_df = train_df[train_df["year"] >= 2019].copy().reset_index(drop=True)
    ref_df.to_parquet(ARTIFACTS_DIR / "train_reference.parquet", index=False)

    variants_dir = ARTIFACTS_DIR / "variants"
    variants_dir.mkdir(parents=True, exist_ok=True)

    registry_variants: Dict[str, Any] = {}
    ablation_rows: List[Dict[str, Any]] = []
    rng = np.random.default_rng(seed)

    for variant in VALID_VARIANTS:
        print(f"\n=== Training Variant: M-{variant} ===")
        vdir = variants_dir / variant
        vdir.mkdir(parents=True, exist_ok=True)

        prep = build_preprocessor(variant=variant)
        X_train = prep.fit_transform(
            train_df.drop(columns=[c for c in BANNED_COLUMNS if c in train_df.columns], errors="ignore")
        ).astype(np.float32)
        X_val = prep.transform(
            val_df.drop(columns=[c for c in BANNED_COLUMNS if c in val_df.columns], errors="ignore")
        ).astype(np.float32)
        X_test = prep.transform(
            test_df.drop(columns=[c for c in BANNED_COLUMNS if c in test_df.columns], errors="ignore")
        ).astype(np.float32)

        fnames, flabels, fgroups = get_feature_metadata(prep)
        joblib.dump(prep, vdir / "preprocessor.joblib")
        (vdir / "feature_metadata.json").write_text(
            json.dumps({"feature_names": fnames, "feature_labels": flabels, "feature_groups": fgroups, "n_features": len(fnames)}, indent=2),
            encoding="utf-8",
        )

        # OOD stats per variant
        ood_summary = fit_and_save_ood_stats(train_df, X_train, X_val, vdir, seed=seed)

        # SHAP background per variant
        bg_idx = rng.choice(len(X_train), size=min(3000, len(X_train)), replace=False)
        bg = shap.kmeans(X_train[bg_idx], 80)
        bg_data = bg.data if hasattr(bg, "data") else np.asarray(bg)
        joblib.dump(bg_data, vdir / "shap_background.joblib")

        # 1. Baseline L2-LR + validation isotonic calibration
        lr_model, lr_info = train_baseline_logreg(X_train, y_train, X_val, y_val, seed=seed)
        lr_cal, _ = fit_best_calibrator(lr_model.predict_proba(X_val)[:, 1], y_val)
        lr_wrap = PreprocessorModelWrapper(prep, lr_model, lr_cal)
        joblib.dump(lr_wrap, vdir / "baseline_logreg.joblib")
        p_lr_val = lr_wrap.predict_proba_from_preprocessed(X_val)
        p_lr_test = lr_wrap.predict_proba_from_preprocessed(X_test)

        # 2. XGBoost + validation isotonic calibration
        xgb_model, xgb_info = train_xgb_model(X_train, y_train, X_val, y_val, seed=seed, n_trials=xgb_trials)
        xgb_cal, _ = fit_best_calibrator(xgb_model.predict_proba(X_val)[:, 1], y_val)
        xgb_wrap = PreprocessorModelWrapper(prep, xgb_model, xgb_cal)
        joblib.dump(xgb_wrap, vdir / "xgb_model.joblib")
        p_xgb_val = xgb_wrap.predict_proba_from_preprocessed(X_val)
        p_xgb_test = xgb_wrap.predict_proba_from_preprocessed(X_test)

        # 3. Improved Hybrid NN+L2 (multi-seed ensemble + label smoothing)
        hyb_res = train_hybrid_model(
            X_train, y_train, X_val, y_val, prep, seed=seed, run_search=run_nn_search, ensemble_seeds=3
        )
        hyb_res["search_df"].to_csv(ARTIFACTS_DIR / f"nn_search_{variant}.csv", index=False)
        (vdir / "training_curve.json").write_text(json.dumps(hyb_res["training_curve"], indent=2), encoding="utf-8")

        pipe_emb = hyb_res["pipeline_emb"]
        pipe_skip = hyb_res["pipeline_skip"]
        p_emb_val = pipe_emb.predict_proba_from_preprocessed(X_val)
        p_emb_test = pipe_emb.predict_proba_from_preprocessed(X_test)
        p_skip_val = pipe_skip.predict_proba_from_preprocessed(X_val)
        p_skip_test = pipe_skip.predict_proba_from_preprocessed(X_test)

        # Reference distribution from latest test year (2024)
        mask_2024 = test_df["year"].to_numpy() == test_df["year"].max()
        pipe_emb.calibrator.set_reference_distribution(p_emb_test[mask_2024])
        pipe_skip.calibrator.set_reference_distribution(p_skip_test[mask_2024])
        xgb_cal.set_reference_distribution(p_xgb_test[mask_2024])
        lr_cal.set_reference_distribution(p_lr_test[mask_2024])

        joblib.dump(pipe_emb, vdir / "hybrid_pipeline.joblib")
        joblib.dump(pipe_skip, vdir / "hybrid_skip_pipeline.joblib")
        joblib.dump(xgb_wrap, vdir / "xgb_model.joblib")
        joblib.dump(lr_wrap, vdir / "baseline_logreg.joblib")

        # Evaluate all models for this variant
        metrics_v = evaluate_all_models(
            val_models={
                "History Baseline": p_hist_val,
                "Baseline L2-LR": p_lr_val,
                "XGBoost": p_xgb_val,
                "Hybrid NN+L2": p_emb_val,
                "Hybrid NN+L2 + Skip": p_skip_val,
            },
            test_models={
                "History Baseline": p_hist_test,
                "Baseline L2-LR": p_lr_test,
                "XGBoost": p_xgb_test,
                "Hybrid NN+L2": p_emb_test,
                "Hybrid NN+L2 + Skip": p_skip_test,
            },
            y_val=y_val,
            y_test=y_test,
            test_stretch_ids=test_df["stretch_id"].to_numpy(),
            extra_info={
                "variant": variant,
                "n_features": len(fnames),
                "ood": ood_summary,
                "hybrid_mlp": hyb_res["mlp_config"],
            },
        )

        # Pick champion strictly on validation AP (ties broken by lower validation Brier)
        candidates = ["Baseline L2-LR", "XGBoost", "Hybrid NN+L2", "Hybrid NN+L2 + Skip"]
        champion_name = max(
            candidates,
            key=lambda nm: (metrics_v["models"][nm]["val"]["ap"], -metrics_v["models"][nm]["val"]["brier"]),
        )
        champ_val_ap = metrics_v["models"][champion_name]["val"]["ap"]

        if variant in ("counts", "full") and champ_val_ap < hist_val_ap:
            raise RuntimeError(f"Variant {variant} champion val AP {champ_val_ap} < naive history baseline {hist_val_ap}")

        champ_file_map = {
            "Baseline L2-LR": "baseline_logreg.joblib",
            "XGBoost": "xgb_model.joblib",
            "Hybrid NN+L2": "hybrid_pipeline.joblib",
            "Hybrid NN+L2 + Skip": "hybrid_skip_pipeline.joblib",
        }
        champ_probs_test = {
            "Baseline L2-LR": p_lr_test,
            "XGBoost": p_xgb_test,
            "Hybrid NN+L2": p_emb_test,
            "Hybrid NN+L2 + Skip": p_skip_test,
        }[champion_name]

        subgroups = _subgroup_metrics(test_df, y_test, champ_probs_test)
        metrics_v["champion_by_val"] = champion_name
        metrics_v["subgroups"] = subgroups
        (vdir / "metrics.json").write_text(json.dumps(metrics_v, indent=2), encoding="utf-8")

        registry_variants[variant] = {
            "champion_model": champion_name,
            "champion_artifact": f"variants/{variant}/{champ_file_map[champion_name]}",
            "hybrid_artifact": f"variants/{variant}/hybrid_pipeline.joblib",
            "n_features": len(fnames),
            "val_ap": champ_val_ap,
            "test_metrics": metrics_v["models"][champion_name]["test"],
            "hybrid_test_metrics": metrics_v["models"]["Hybrid NN+L2"]["test"],
            "subgroups": subgroups,
        }
        ablation_rows.append(
            {
                "variant": variant,
                "champion": champion_name,
                "n_features": len(fnames),
                "test_ap": metrics_v["models"][champion_name]["test"]["ap"],
                "test_ap_ci95": metrics_v["models"][champion_name]["test"]["ap_ci95"],
                "recall_top10": metrics_v["models"][champion_name]["test"]["recall_top10"],
                "brier": metrics_v["models"][champion_name]["test"]["brier"],
                "hybrid_ap": metrics_v["models"]["Hybrid NN+L2"]["test"]["ap"],
                "hybrid_brier": metrics_v["models"]["Hybrid NN+L2"]["test"]["brier"],
            }
        )

        # Keep top-level artifacts mirrored to 'full' for explorer/compatibility
        if variant == "full":
            for fname in [
                "preprocessor.joblib",
                "feature_metadata.json",
                "baseline_logreg.joblib",
                "xgb_model.joblib",
                "hybrid_pipeline.joblib",
                "hybrid_skip_pipeline.joblib",
                "training_curve.json",
                "shap_background.joblib",
            ]:
                shutil.copy2(vdir / fname, ARTIFACTS_DIR / fname)
            shutil.copy2(ARTIFACTS_DIR / "nn_search_full.csv", ARTIFACTS_DIR / "nn_search.csv")

    # Train Severity Model & Data-Derived Monsoon/Season Model
    sev_summary = train_severity_model(stretch_csv=stretch_csv, crash_csv=crash_csv, seed=seed)
    fit_and_save_season_model(train_df)

    # Save unified multi-variant registry
    registry = {
        "model_version": "v2.0-3variants-seed2026",
        "last_retrained_utc": datetime.now(timezone.utc).isoformat(),
        "data_through_year": int(test_df["year"].max()),
        "data_provenance": provenance,
        "variants": registry_variants,
        "ablation": ablation_rows,
        "history_baseline_test": compute_classification_metrics(y_test, p_hist_test),
    }
    (ARTIFACTS_DIR / "model_registry.json").write_text(json.dumps(registry, indent=2), encoding="utf-8")

    # Save full metrics.json with ablation attached
    full_metrics = json.loads((variants_dir / "full" / "metrics.json").read_text(encoding="utf-8"))
    full_metrics["variants"] = registry_variants
    full_metrics["ablation"] = ablation_rows
    (ARTIFACTS_DIR / "metrics.json").write_text(json.dumps(full_metrics, indent=2), encoding="utf-8")

    print("\n=== Ablation Summary (Full -> Counts -> Struct) ===")
    for row in ablation_rows:
        print(
            f"  M-{row['variant']:6s} ({row['champion']:18s}): Test AP={row['test_ap']:.4f} {row['test_ap_ci95']}, "
            f"R@10%={row['recall_top10']:.4f}, Brier={row['brier']:.4f}"
        )
    return registry


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--allow-simulated", action="store_true", help="Confirm training on synthetic data.")
    parser.add_argument("--fast", action="store_true", help="Fewer search trials for quick smoke training.")
    args = parser.parse_args()
    run_train_all(
        allow_simulated=args.allow_simulated,
        run_nn_search=not args.fast,
        xgb_trials=6 if args.fast else 15,
    )
