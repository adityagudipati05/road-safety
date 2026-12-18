"""Unified wrapper classes placed in an importable module so joblib artifacts never bind to __main__."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from ml.features import BANNED_COLUMNS


class PreprocessorModelWrapper:
    """Unified wrapper for XGBoost or L2-LR + calibrator so every champion shares .predict_proba(df_raw)."""

    def __init__(self, preprocessor: Any, estimator: Any, calibrator: Any = None) -> None:
        self.preprocessor = preprocessor
        self.estimator = estimator
        self.calibrator = calibrator

    def predict_proba_from_preprocessed(self, X_scaled: np.ndarray) -> np.ndarray:
        raw_p = self.estimator.predict_proba(X_scaled)[:, 1]
        if self.calibrator is not None:
            return self.calibrator.transform(raw_p)
        return raw_p

    def predict_proba(self, df_raw: pd.DataFrame) -> np.ndarray:
        clean = df_raw.drop(columns=[c for c in BANNED_COLUMNS if c in df_raw.columns], errors="ignore")
        X_scaled = self.preprocessor.transform(clean).astype(np.float32)
        return self.predict_proba_from_preprocessed(X_scaled)

    def score_stretches(self, df_raw: pd.DataFrame):
        probs = self.predict_proba(df_raw)
        if self.calibrator is not None:
            scores = self.calibrator.to_risk_score(probs)
        else:
            scores = np.clip(np.round(100.0 * probs), 0, 100).astype(int)
        return probs, scores
