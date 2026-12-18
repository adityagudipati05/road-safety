"""Baseline L2 Logistic Regression tuned on validation Average Precision."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, Tuple

import joblib
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"

C_GRID = [0.01, 0.03, 0.1, 0.3, 1.0, 3.0, 10.0]


def train_baseline_logreg(
    X_train: np.ndarray,
    y_train: np.ndarray,
    X_val: np.ndarray,
    y_val: np.ndarray,
    seed: int = 2026,
) -> Tuple[LogisticRegression, Dict[str, Any]]:
    """Tune L2 Logistic Regression C on validation AP and return best estimator."""
    best_c = C_GRID[0]
    best_ap = -1.0
    best_model = None
    search_results = []

    for c in C_GRID:
        model = LogisticRegression(
            penalty="l2",
            solver="lbfgs",
            C=c,
            max_iter=2000,
            class_weight="balanced",
            random_state=seed,
        )
        model.fit(X_train, y_train)
        val_probs = model.predict_proba(X_val)[:, 1]
        val_ap = float(average_precision_score(y_val, val_probs))
        search_results.append({"C": c, "val_AP": val_ap})
        if val_ap > best_ap:
            best_ap = val_ap
            best_c = c
            best_model = model

    assert best_model is not None
    info = {
        "best_C": best_c,
        "best_val_AP": best_ap,
        "search": search_results,
    }
    return best_model, info


if __name__ == "__main__":
    splits = joblib.load(ARTIFACTS_DIR / "prepared_splits.joblib")
    model, info = train_baseline_logreg(
        splits["X_train"], splits["y_train"], splits["X_val"], splits["y_val"]
    )
    joblib.dump({"model": model, "info": info}, ARTIFACTS_DIR / "baseline_logreg.joblib")
    print("Baseline LR:", info)
