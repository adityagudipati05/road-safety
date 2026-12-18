"""Model Lab, SHAP global, training curves, assumptions, and expanding-window retrain endpoints."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, Optional

import pandas as pd
from fastapi import APIRouter, File, UploadFile

from api.store import ARTIFACTS_DIR, store
from engine.llm_client import get_llm_status
from ml.retrain import retrain_expanding_window

router = APIRouter(prefix="/api", tags=["models"])


@router.get("/models/comparison")
def get_model_comparison() -> Dict[str, Any]:
    metrics = store.metrics
    models = metrics.get("models", {})
    table = []
    for name, val in models.items():
        t = val["test"]
        v = val["val"]
        table.append(
            {
                "model": name,
                "val_ap": v["ap"],
                "val_recall_top10": v["recall_top10"],
                "test_ap": t["ap"],
                "test_ap_ci95": t["ap_ci95"],
                "test_roc_auc": t["roc_auc"],
                "test_recall_top5": t["recall_top5"],
                "test_recall_top10": t["recall_top10"],
                "test_r10_ci95": t["recall_top10_ci95"],
                "test_precision_top10": t["precision_top10"],
                "test_brier": t["brier"],
                "test_log_loss": t["log_loss"],
                "pr_curve": val["curves"]["pr_curve"],
                "calibration_curve": val["curves"]["calibration_curve"],
            }
        )

    hybrid_m = models.get("Hybrid NN+L2", {}).get("test", {})
    base_m = models.get("Baseline L2-LR", {}).get("test", {})
    xgb_m = models.get("XGBoost", {}).get("test", {})
    d_ap = round((hybrid_m.get("ap", 0) - base_m.get("ap", 0)), 4)
    d_rec = round((hybrid_m.get("recall_top10", 0) - base_m.get("recall_top10", 0)) * 100, 1)

    caption = (
        f"Hybrid NN+L2 achieves test AP={hybrid_m.get('ap', 0):.4f} (Δ{d_ap:+.4f} vs Baseline LR) "
        f"and Recall@Top-10%={hybrid_m.get('recall_top10', 0):.4f} ({d_rec:+.1f} pp vs LR); "
        f"XGBoost comparator AP={xgb_m.get('ap', 0):.4f}."
    )

    nn_search_path = ARTIFACTS_DIR / "nn_search.csv"
    nn_search = pd.read_csv(nn_search_path).to_dict(orient="records") if nn_search_path.exists() else []

    return {
        "as_of_year": store.as_of_year,
        "winner_by_test_ap": metrics.get("winner_by_test_ap"),
        "positive_rate_test": metrics.get("positive_rate_test"),
        "extra": metrics.get("extra", {}),
        "table": table,
        "nn_search": nn_search,
        "severity_metrics": store.severity_summary.get("metrics", {}),
        "registry": store.model_registry,
        "retrain_changelog": store.retrain_changelog,
        "caption": caption,
        "tags": {"table": "Calculated"},
    }


@router.get("/models/training_curve")
def get_training_curve() -> Dict[str, Any]:
    tc = store.training_curve
    ep = tc.get("early_stopping_epoch", 0)
    vl = tc.get("best_val_loss", 0)
    vap = tc.get("best_val_AP", 0)
    caption = (
        f"Early stopping triggered at epoch {ep} with best validation loss {vl:.4f} and validation AP {vap:.4f}."
    )
    return {"as_of_year": store.as_of_year, **tc, "caption": caption, "tags": {"epochs": "Calculated"}}


@router.get("/models/shap_global")
def get_shap_global() -> Dict[str, Any]:
    sg = store.shap_global
    top = sg.get("top_features", [])[:3]
    top_str = ", ".join(f"{f['label']} ({f['mean_abs_shap']:.4f})" for f in top)
    caption = f"Top global risk drivers (mean |SHAP| on {sg.get('sample_size', 0)} test rows): {top_str}."
    return {"as_of_year": store.as_of_year, **sg, "caption": caption, "tags": {"top_features": "Calculated"}}


@router.post("/retrain")
async def trigger_retrain(file: Optional[UploadFile] = File(None)) -> Dict[str, Any]:
    new_df = None
    if file is not None:
        new_df = pd.read_csv(file.file)
    entry = retrain_expanding_window(new_df=new_df)
    store.load()
    return {"as_of_year": store.as_of_year, **entry, "registry": store.model_registry}


@router.get("/assumptions")
def get_assumptions() -> Dict[str, Any]:
    return {
        "as_of_year": store.as_of_year,
        "fixes": store.configs.get("fixes", {}).get("fixes", []),
        "safespeed": store.configs.get("safespeed", {}),
        "surfaces": store.configs.get("surfaces", {}),
        "app": store.configs.get("app", {}),
        "llm_status": get_llm_status(),
        "tags": {"assumptions": "Assumed"},
    }
