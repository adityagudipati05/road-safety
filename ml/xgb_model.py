"""XGBoost comparator with validation-AP random search and early stopping."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, Tuple

import joblib
import numpy as np
from sklearn.metrics import average_precision_score
from xgboost import XGBClassifier

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def train_xgb_model(
    X_train: np.ndarray,
    y_train: np.ndarray,
    X_val: np.ndarray,
    y_val: np.ndarray,
    seed: int = 2026,
    n_trials: int = 25,
) -> Tuple[XGBClassifier, Dict[str, Any]]:
    """Run random search over XGBoost hyperparameters maximizing validation AP."""
    pos = float(np.sum(y_train == 1))
    neg = float(np.sum(y_train == 0))
    scale_pos_weight = neg / max(pos, 1.0)

    rng = np.random.default_rng(seed)
    best_ap = -1.0
    best_model = None
    best_params: Dict[str, Any] = {}
    trials = []

    for t in range(n_trials):
        params = {
            "max_depth": int(rng.choice([4, 5, 6, 7])),
            "learning_rate": float(rng.choice([0.03, 0.05, 0.07])),
            "subsample": float(rng.choice([0.75, 0.80, 0.90])),
            "colsample_bytree": float(rng.choice([0.70, 0.80, 0.90])),
            "min_child_weight": int(rng.choice([3, 5, 10, 20])),
            "reg_lambda": float(rng.choice([1.0, 3.0, 10.0])),
            "reg_alpha": float(rng.choice([0.0, 0.5, 2.0])),
        }
        model = XGBClassifier(
            n_estimators=1500,
            tree_method="hist",
            early_stopping_rounds=50,
            eval_metric="aucpr",
            scale_pos_weight=scale_pos_weight,
            random_state=seed + t,
            n_jobs=-1,
            **params,
        )
        model.fit(
            X_train,
            y_train,
            eval_set=[(X_val, y_val)],
            verbose=False,
        )
        val_probs = model.predict_proba(X_val)[:, 1]
        val_ap = float(average_precision_score(y_val, val_probs))
        best_iter = int(getattr(model, "best_iteration", model.n_estimators))
        trials.append({**params, "val_AP": val_ap, "best_iteration": best_iter})

        if val_ap > best_ap:
            best_ap = val_ap
            best_model = model
            best_params = {**params, "best_iteration": best_iter}

    assert best_model is not None
    info = {
        "best_val_AP": best_ap,
        "best_params": best_params,
        "n_trials": n_trials,
        "trials": trials,
    }
    return best_model, info


if __name__ == "__main__":
    splits = joblib.load(ARTIFACTS_DIR / "prepared_splits.joblib")
    model, info = train_xgb_model(
        splits["X_train"], splits["y_train"], splits["X_val"], splits["y_val"]
    )
    joblib.dump({"model": model, "info": info}, ARTIFACTS_DIR / "xgb_model.joblib")
    print("XGBoost best:", info["best_val_AP"], info["best_params"])
