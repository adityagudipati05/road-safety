"""Data provenance tracking: hashes, row counts, years, and simulation flag."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

import pandas as pd
import yaml

ROOT = Path(__file__).resolve().parent.parent
DATA_SOURCE_CFG = ROOT / "config" / "data_source.yaml"
ARTIFACTS_DIR = ROOT / "artifacts"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_data_source_config() -> Dict[str, Any]:
    with open(DATA_SOURCE_CFG, "r", encoding="utf-8") as f:
        return yaml.safe_load(f)


def write_data_provenance(
    mode: str,
    source_names: List[str],
    stretch_csv: Path,
    crash_csv: Path,
    is_simulated: bool,
    df_stretches: pd.DataFrame | None = None,
    df_crashes: pd.DataFrame | None = None,
) -> Dict[str, Any]:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    if df_stretches is None:
        df_stretches = pd.read_csv(stretch_csv, usecols=["year"])
    if df_crashes is None:
        df_crashes = pd.read_csv(crash_csv, usecols=["year"])

    years = sorted(int(y) for y in df_stretches["year"].dropna().unique().tolist())
    crash_years = sorted(int(y) for y in df_crashes["year"].dropna().unique().tolist())

    payload = {
        "mode": mode,
        "is_simulated": bool(is_simulated),
        "source_names": source_names,
        "row_counts": {
            "stretch_year": int(len(df_stretches)),
            "crashes": int(len(df_crashes)),
        },
        "years": years,
        "crash_years": crash_years,
        "years_label": f"{min(years)}–{max(years)}" if years else "",
        "files": {
            stretch_csv.name: sha256_file(stretch_csv),
            crash_csv.name: sha256_file(crash_csv),
        },
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
    (ARTIFACTS_DIR / "data_provenance.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def load_data_provenance() -> Dict[str, Any]:
    p = ARTIFACTS_DIR / "data_provenance.json"
    if not p.exists():
        return {
            "mode": "unknown",
            "is_simulated": True,
            "source_names": ["Not trained yet (run make train)"],
            "row_counts": {"stretch_year": 0, "crashes": 0},
            "years": [],
            "years_label": "",
        }
    return json.loads(p.read_text(encoding="utf-8"))
