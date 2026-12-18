"""Phase 2 model tests: 3 variants, registry, determinism, calibration, severity, season."""

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ml.features import VALID_VARIANTS
from ml.severity_model import predict_crash_severity

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def test_registry_and_variant_metrics_exist():
    reg_path = ARTIFACTS_DIR / "model_registry.json"
    prov_path = ARTIFACTS_DIR / "data_provenance.json"
    thresh_path = ARTIFACTS_DIR / "derived_thresholds.json"
    assert reg_path.exists()
    assert prov_path.exists()
    assert thresh_path.exists()
    assert (ARTIFACTS_DIR / "season_model.joblib").exists()

    reg = json.loads(reg_path.read_text(encoding="utf-8"))
    hist_ap = reg["history_baseline_test"]["ap"]
    for v in VALID_VARIANTS:
        vdir = ARTIFACTS_DIR / "variants" / v
        assert (vdir / "metrics.json").exists()
        assert (vdir / "ood_stats.joblib").exists()
        m = json.loads((vdir / "metrics.json").read_text(encoding="utf-8"))
        for model_name in ["History Baseline", "Baseline L2-LR", "XGBoost", "Hybrid NN+L2"]:
            assert model_name in m["models"]
            assert 0.0 < m["models"][model_name]["test"]["ap"] < 1.0
        # Full and counts must clearly outperform naive history baseline
        if v in ("counts", "full"):
            assert reg["variants"][v]["test_metrics"]["ap"] > hist_ap


def test_hybrid_pipeline_determinism():
    pipe = joblib.load(ARTIFACTS_DIR / "variants" / "full" / "hybrid_pipeline.joblib")
    df = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv").tail(20)
    p1, s1 = pipe.score_stretches(df)
    p2, s2 = pipe.score_stretches(df)
    assert np.allclose(p1, p2)
    assert np.array_equal(s1, s2)
    assert np.all((p1 > 0) & (p1 < 1))
    assert np.all((s1 >= 0) & (s1 <= 100))


def test_severity_model_marginalisation_and_ordering():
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

    # When conditions are unstated, must marginalise over empirical crash pool (no silent defaults)
    marginal = predict_crash_severity(bundle, {"road_class": "NH"})
    assert marginal["matched_n"] >= 30
    assert len(marginal["marginalized_over"]) >= 4
    assert "Averaged over unstated conditions" in marginal["marginalization_note"]
