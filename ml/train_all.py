"""Phase 2 orchestrator: train all models, calibrate, compare with naive history baseline, save artifacts."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict

import joblib
import numpy as np

from ml.baseline_logreg import train_baseline_logreg
from ml.evaluate import evaluate_all_models
from ml.hybrid_nn_lr import train_hybrid_model
from ml.severity_model import train_severity_model
from ml.xgb_model import train_xgb_model

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def run_train_all(run_nn_search: bool = True, xgb_trials: int = 25, seed: int = 2026) -> Dict[str, Any]:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    splits = joblib.load(ARTIFACTS_DIR / "prepared_splits.joblib")
    prep = joblib.load(ARTIFACTS_DIR / "preprocessor.joblib")

    X_train, y_train = splits["X_train"], splits["y_train"]
    X_val, y_val = splits["X_val"], splits["y_val"]
    X_test, y_test = splits["X_test"], splits["y_test"]

    # 0. Naive history baseline: rank by fatal_serious_prev_3y
    hist_val = splits["val_meta"]["fatal_serious_prev_3y"].to_numpy(dtype=float)
    hist_test = splits["test_meta"]["fatal_serious_prev_3y"].to_numpy(dtype=float)
    # Map counts smoothly into probabilities using train empirical rate per count
    hist_tr = splits["train_meta"]["fatal_serious_prev_3y"].to_numpy(dtype=float)
    base_rate = float(y_train.mean())
    p_hist_val = np.clip(base_rate * 0.6 + 0.12 * hist_val, 0.02, 0.95)
    p_hist_test = np.clip(base_rate * 0.6 + 0.12 * hist_test, 0.02, 0.95)

    # 1. Baseline L2 Logistic Regression
    lr_model, lr_info = train_baseline_logreg(X_train, y_train, X_val, y_val, seed=seed)
    joblib.dump({"model": lr_model, "info": lr_info}, ARTIFACTS_DIR / "baseline_logreg.joblib")
    p_lr_val = lr_model.predict_proba(X_val)[:, 1]
    p_lr_test = lr_model.predict_proba(X_test)[:, 1]

    # 2. XGBoost comparator
    xgb_model, xgb_info = train_xgb_model(
        X_train, y_train, X_val, y_val, seed=seed, n_trials=xgb_trials
    )
    joblib.dump({"model": xgb_model, "info": xgb_info}, ARTIFACTS_DIR / "xgb_model.joblib")
    p_xgb_val = xgb_model.predict_proba(X_val)[:, 1]
    p_xgb_test = xgb_model.predict_proba(X_test)[:, 1]

    # 3. Hybrid NN + L2 Logistic Regression (Headline)
    hybrid_res = train_hybrid_model(
        X_train, y_train, X_val, y_val, prep, seed=seed, run_search=run_nn_search
    )
    hybrid_res["search_df"].to_csv(ARTIFACTS_DIR / "nn_search.csv", index=False)
    with open(ARTIFACTS_DIR / "training_curve.json", "w", encoding="utf-8") as f:
        json.dump(hybrid_res["training_curve"], f, indent=2)

    pipe_emb = hybrid_res["pipeline_emb"]
    pipe_skip = hybrid_res["pipeline_skip"]

    # Set reference distribution on the latest test year (2024) for 0-100 risk score
    test_years = splits["test_meta"]["year"].to_numpy()
    mask_2024 = test_years == test_years.max()
    p_emb_test_all = pipe_emb.predict_proba_from_preprocessed(X_test)
    p_skip_test_all = pipe_skip.predict_proba_from_preprocessed(X_test)
    pipe_emb.calibrator.set_reference_distribution(p_emb_test_all[mask_2024])
    pipe_skip.calibrator.set_reference_distribution(p_skip_test_all[mask_2024])

    joblib.dump(pipe_emb, ARTIFACTS_DIR / "hybrid_pipeline.joblib")
    joblib.dump(pipe_skip, ARTIFACTS_DIR / "hybrid_skip_pipeline.joblib")

    p_emb_val = pipe_emb.predict_proba_from_preprocessed(X_val)
    p_skip_val = pipe_skip.predict_proba_from_preprocessed(X_val)

    # 4. Evaluate and compare honestly
    test_sids = splits["test_meta"]["stretch_id"].to_numpy()
    metrics_payload = evaluate_all_models(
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
            "Hybrid NN+L2": p_emb_test_all,
            "Hybrid NN+L2 + Skip": p_skip_test_all,
        },
        y_val=y_val,
        y_test=y_test,
        test_stretch_ids=test_sids,
        extra_info={
            "baseline_lr": lr_info,
            "xgb": {k: v for k, v in xgb_info.items() if k != "trials"},
            "hybrid_mlp": hybrid_res["mlp_config"],
            "hybrid_stage_b": hybrid_res["stage_b"],
            "uncalibrated_hybrid_test_brier": round(
                float(
                    np.mean(
                        (pipe_emb.predict_uncalibrated_from_preprocessed(X_test) - y_test) ** 2
                    )
                ),
                4,
            ),
        },
    )

    # 5. Severity estimator (second model)
    sev_summary = train_severity_model(seed=seed)

    # 6. Model registry metadata
    registry = {
        "model_version": "v1.0-seed2026",
        "last_retrained_utc": datetime.now(timezone.utc).isoformat(),
        "data_through_year": int(test_years.max()),
        "champion_model": metrics_payload["winner_by_test_ap"],
        "headline_model": "Hybrid NN+L2",
    }
    with open(ARTIFACTS_DIR / "model_registry.json", "w", encoding="utf-8") as f:
        json.dump(registry, f, indent=2)

    print("Phase 2 complete. Test AP comparison:")
    for name, res in metrics_payload["models"].items():
        print(f"  {name:22s}: AP={res['test']['ap']:.4f} {res['test']['ap_ci95']}, R@10%={res['test']['recall_top10']:.4f}")
    return {"metrics": metrics_payload, "severity": sev_summary, "registry": registry}


if __name__ == "__main__":
    run_train_all()
