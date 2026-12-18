"""Probability calibration and 0-100 percentile risk score mapping."""

from __future__ import annotations

from typing import Dict, Tuple
import numpy as np
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression


class ProbabilityCalibrator:
    """Fits isotonic (or Platt) calibration on validation probabilities only."""

    def __init__(self, method: str = "isotonic") -> None:
        self.method = method
        self.iso_ = IsotonicRegression(y_min=1e-4, y_max=1.0 - 1e-4, out_of_bounds="clip")
        self.platt_ = LogisticRegression(C=1.0, max_iter=1000)
        self.ref_sorted_probs_: np.ndarray | None = None

    def fit(self, raw_probs_val: np.ndarray, y_val: np.ndarray) -> "ProbabilityCalibrator":
        p = np.clip(np.asarray(raw_probs_val, dtype=float), 1e-6, 1.0 - 1e-6)
        if self.method == "isotonic":
            self.iso_.fit(p, y_val)
        else:
            logits = np.log(p / (1.0 - p)).reshape(-1, 1)
            self.platt_.fit(logits, y_val)
        return self

    def transform(self, raw_probs: np.ndarray) -> np.ndarray:
        p = np.clip(np.asarray(raw_probs, dtype=float), 1e-6, 1.0 - 1e-6)
        if self.method == "isotonic":
            return np.clip(self.iso_.predict(p), 1e-4, 1.0 - 1e-4)
        logits = np.log(p / (1.0 - p)).reshape(-1, 1)
        return np.clip(self.platt_.predict_proba(logits)[:, 1], 1e-4, 1.0 - 1e-4)

    def set_reference_distribution(self, calibrated_probs: np.ndarray) -> None:
        """Store sorted probabilities of the reference year (e.g. 2024) for consistent 0-100 scoring."""
        self.ref_sorted_probs_ = np.sort(np.asarray(calibrated_probs, dtype=float))

    def to_risk_score(self, calibrated_probs: np.ndarray) -> np.ndarray:
        """Convert calibrated probabilities to 0-100 integer percentile rank."""
        p = np.asarray(calibrated_probs, dtype=float)
        if self.ref_sorted_probs_ is not None and len(self.ref_sorted_probs_) > 0:
            ranks = np.searchsorted(self.ref_sorted_probs_, p, side="right") / float(
                len(self.ref_sorted_probs_)
            )
        else:
            order = np.argsort(np.argsort(p, kind="mergesort"))
            ranks = (order + 1) / float(max(len(p), 1))
        return np.clip(np.round(100.0 * ranks), 0, 100).astype(int)


def fit_best_calibrator(
    raw_probs_val: np.ndarray,
    y_val: np.ndarray,
    raw_probs_ref: np.ndarray | None = None,
) -> Tuple[ProbabilityCalibrator, Dict[str, float]]:
    """Fit isotonic and Platt calibrators on validation data and return the lower-Brier one."""
    from sklearn.metrics import brier_score_loss, log_loss

    iso = ProbabilityCalibrator("isotonic").fit(raw_probs_val, y_val)
    platt = ProbabilityCalibrator("platt").fit(raw_probs_val, y_val)

    p_iso = iso.transform(raw_probs_val)
    p_platt = platt.transform(raw_probs_val)

    brier_raw = float(brier_score_loss(y_val, raw_probs_val))
    brier_iso = float(brier_score_loss(y_val, p_iso))
    brier_platt = float(brier_score_loss(y_val, p_platt))

    chosen = iso if brier_iso <= brier_platt else platt
    if raw_probs_ref is not None:
        chosen.set_reference_distribution(chosen.transform(raw_probs_ref))

    stats = {
        "chosen_method": chosen.method,
        "val_brier_uncalibrated": brier_raw,
        "val_brier_isotonic": brier_iso,
        "val_brier_platt": brier_platt,
        "val_logloss_uncalibrated": float(log_loss(y_val, np.clip(raw_probs_val, 1e-6, 1 - 1e-6))),
        "val_logloss_calibrated": float(log_loss(y_val, chosen.transform(raw_probs_val))),
    }
    return chosen, stats
