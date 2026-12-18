"""Phase 2 model tests: determinism, calibration, evaluation output, severity predictions."""

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ml.severity_model import predict_crash_severity

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def test_metrics_and_curves_exist():
    metrics_path = ARTIFACTS_DIR / "metrics.json"
    curve_path = ARTIFACTS_DIR / "training_curve.json"
    search_path = ARTIFACTS_DIR / "nn_search.csv"
    assert metrics_path.exists()
    assert curve_path.exists()
    assert search_path.exists()

    metrics = json.loads(metrics_path.read_text(encoding="utf-8"))
    for name in ["History Baseline", "Baseline L2-LR", "XGBoost", "Hybrid NN+L2"]:
        assert name in metrics["models"]
        assert 0.0 < metrics["models"][name]["test"]["ap"] < 1.0
        assert len(metrics["models"][name]["test"]["ap_ci95"]) == 2

    curve = json.loads(curve_path.read_text(encoding="utf-8"))
    assert curve["early_stopping_epoch"] >= 1
    assert len(curve["epochs"]) >= curve["early_stopping_epoch"]


def test_hybrid_pipeline_determinism():
    pipe = joblib.load(ARTIFACTS_DIR / "hybrid_pipeline.joblib")
    df = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv").tail(20)
    p1, s1 = pipe.score_stretches(df)
    p2, s2 = pipe.score_stretches(df)
    assert np.allclose(p1, p2)
    assert np.array_equal(s1, s2)
    assert np.all((p1 > 0) & (p1 < 1))
    assert np.all((s1 >= 0) & (s1 <= 100))


def test_severity_model_inference():
    bundle = joblib.load(ARTIFACTS_DIR / "severity_model.joblib")
    night_wet = predict_crash_severity(
        bundle,
        {
            "hour": 22,
            "light": "night",
            "weather": "rain",
            "road_surface": "wet",
            "primary_vehicle": "two_wheeler",
            "cause": "over_speeding",
            "street_lit": False,
        },
    )
    day_dry = predict_crash_severity(
        bundle,
        {
            "hour": 13,
            "light": "day",
            "weather": "clear",
            "road_surface": "dry",
            "primary_vehicle": "car",
            "cause": "other_human_error",
            "street_lit": True,
        },
    )
    assert night_wet["prob_fatal_or_serious"] > day_dry["prob_fatal_or_serious"]
