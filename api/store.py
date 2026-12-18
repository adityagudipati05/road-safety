"""In-memory store loading trained artifacts, twin records, and raw CSVs at startup."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

import joblib
import pandas as pd
import yaml

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"
DATA_DIR = ROOT / "data_raw"
CONFIG_DIR = ROOT / "config"


class TwinStore:
    """Singleton in-memory state for fast <300ms API queries."""

    def __init__(self) -> None:
        self.loaded: bool = False
        self.as_of_year: int = 2024
        self.twins: List[Dict[str, Any]] = []
        self.twins_by_id: Dict[str, Dict[str, Any]] = {}
        self.raw_all: pd.DataFrame | None = None
        self.raw_latest_by_id: Dict[str, Dict[str, Any]] = {}
        self.hybrid_pipe: Any = None
        self.severity_bundle: Dict[str, Any] | None = None
        self.severity_summary: Dict[str, Any] = {}
        self.metrics: Dict[str, Any] = {}
        self.training_curve: Dict[str, Any] = {}
        self.shap_global: Dict[str, Any] = {}
        self.shap_cache: Dict[str, Any] = {}
        self.shap_bg: Any = None
        self.feature_meta: Dict[str, Any] = {}
        self.model_registry: Dict[str, Any] = {}
        self.retrain_changelog: List[Dict[str, Any]] = []
        self.configs: Dict[str, Any] = {}

    def load(self) -> None:
        # Load configs
        for name in ("fixes", "safespeed", "surfaces", "app"):
            p = CONFIG_DIR / f"{name}.yaml"
            if p.exists():
                self.configs[name] = yaml.safe_load(p.read_text(encoding="utf-8"))

        # Load raw stretch-year table for follow-up checks and what-if baseline
        sy_path = DATA_DIR / "stretch_year_dataset.csv"
        if sy_path.exists():
            self.raw_all = pd.read_csv(sy_path)
            latest_yr = int(self.raw_all["year"].max())
            self.as_of_year = latest_yr
            latest_df = self.raw_all[self.raw_all["year"] == latest_yr]
            self.raw_latest_by_id = {
                str(r["stretch_id"]): r for r in latest_df.to_dict(orient="records")
            }

        # Load twin_records.parquet
        pq_path = ARTIFACTS_DIR / "twin_records.parquet"
        if pq_path.exists():
            pq_df = pd.read_parquet(pq_path)
            self.twins = [json.loads(s) for s in pq_df["twin_json"].tolist()]
            self.twins_by_id = {t["stretch_id"]: t for t in self.twins}

        # Load ML pipelines & JSON summaries
        if (ARTIFACTS_DIR / "hybrid_pipeline.joblib").exists():
            self.hybrid_pipe = joblib.load(ARTIFACTS_DIR / "hybrid_pipeline.joblib")
        if (ARTIFACTS_DIR / "severity_model.joblib").exists():
            self.severity_bundle = joblib.load(ARTIFACTS_DIR / "severity_model.joblib")
        if (ARTIFACTS_DIR / "shap_background.joblib").exists():
            self.shap_bg = joblib.load(ARTIFACTS_DIR / "shap_background.joblib")

        json_files = [
            ("severity_summary", "severity_summary.json", {}),
            ("metrics", "metrics.json", {}),
            ("training_curve", "training_curve.json", {}),
            ("shap_global", "shap_global.json", {}),
            ("shap_cache", "shap_top200.json", {}),
            ("feature_meta", "feature_metadata.json", {}),
            ("model_registry", "model_registry.json", {}),
            ("retrain_changelog", "retrain_changelog.json", []),
        ]
        for attr, fname, default in json_files:
            fpath = ARTIFACTS_DIR / fname
            if fpath.exists():
                setattr(self, attr, json.loads(fpath.read_text(encoding="utf-8")))
            else:
                setattr(self, attr, default)

        self.loaded = True


store = TwinStore()
