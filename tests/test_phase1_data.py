"""Phase 1 unit and data-integrity tests."""

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ml.features import BANNED_COLUMNS, TARGET_COL, build_preprocessor, get_feature_metadata
from ml.split import temporal_split

ROOT = Path(__file__).resolve().parent.parent


def test_data_counts_and_keys():
    df = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv")
    crashes = pd.read_csv(ROOT / "data_raw" / "crash_records.csv")
    assert len(df) == 81000
    assert len(crashes) == 54014
    assert df.duplicated(subset=["stretch_id", "year"]).sum() == 0
    assert crashes["crash_id"].is_unique


def test_temporal_split_no_overlap():
    df = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv", usecols=["stretch_id", "year", TARGET_COL])
    tr, va, te = temporal_split(df)
    assert set(tr["year"]) == {2016, 2017, 2018, 2019, 2020, 2021}
    assert set(va["year"]) == {2022}
    assert set(te["year"]) == {2023, 2024}
    assert len(tr) + len(va) + len(te) == len(df)


def test_no_banned_columns_in_features():
    meta_path = ROOT / "artifacts" / "feature_metadata.json"
    assert meta_path.exists(), "Run python -m ml.data_prep first"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    fnames = set(meta["feature_names"])
    for banned in BANNED_COLUMNS:
        assert banned not in fnames
    assert "safe_speed_dry_kmh_missing" not in fnames


def test_preprocessor_handles_missing_without_nans():
    prep = joblib.load(ROOT / "artifacts" / "preprocessor.joblib")
    df = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv").head(50)
    df_clean = df.drop(columns=[c for c in BANNED_COLUMNS if c in df.columns])
    X = prep.transform(df_clean)
    assert X.shape[0] == 50
    assert not np.isnan(X).any()
    names, _, _ = get_feature_metadata(prep)
    assert X.shape[1] == len(names)
