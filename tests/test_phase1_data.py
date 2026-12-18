"""Phase 1 unit and data-integrity tests for all 3 model variants + provenance."""

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ml.features import BANNED_COLUMNS, TARGET_COL, VALID_VARIANTS, get_feature_metadata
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


def test_no_banned_columns_and_struct_has_no_crashes():
    for variant in VALID_VARIANTS:
        meta_path = ROOT / "artifacts" / "variants" / variant / "feature_metadata.json"
        assert meta_path.exists(), f"Missing metadata for variant {variant}; run ml.train_all"
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        fnames = set(meta["feature_names"])
        for banned in BANNED_COLUMNS:
            assert banned not in fnames
        assert "safe_speed_dry_kmh_missing" not in fnames
        if variant == "struct":
            for col in fnames:
                assert "crash" not in col.lower()
                assert col not in {"deaths", "injured", "severity_rate", "trend_fs"}


def test_preprocessor_handles_missing_without_nans_across_variants():
    df = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv").head(40)
    df_clean = df.drop(columns=[c for c in BANNED_COLUMNS if c in df.columns])
    for variant in VALID_VARIANTS:
        prep = joblib.load(ROOT / "artifacts" / "variants" / variant / "preprocessor.joblib")
        X = prep.transform(df_clean)
        assert X.shape[0] == 40
        assert not np.isnan(X).any()
        names, _, _ = get_feature_metadata(prep)
        assert X.shape[1] == len(names)
