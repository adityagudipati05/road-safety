"""Expanding-window retraining with champion/challenger validation gate."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score

from ml.features import BANNED_COLUMNS, TARGET_COL, build_preprocessor
from ml.hybrid_nn_lr import train_hybrid_model
from ml.split import temporal_split

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def retrain_expanding_window(
    new_csv_path: Path | None = None,
    new_df: pd.DataFrame | None = None,
    seed: int = 2026,
) -> Dict[str, Any]:
    """Ingest optional new rows, retrain with expanding window, and promote only if val AP >= champion."""
    base_df = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv")
    if new_csv_path is not None:
        incoming = pd.read_csv(new_csv_path)
        combined = pd.concat([base_df, incoming], ignore_index=True).drop_duplicates(
            subset=["stretch_id", "year"], keep="last"
        )
    elif new_df is not None:
        combined = pd.concat([base_df, new_df], ignore_index=True).drop_duplicates(
            subset=["stretch_id", "year"], keep="last"
        )
    else:
        combined = base_df

    years = sorted(combined["year"].unique().tolist())
    if len(years) < 3:
        raise ValueError("Need at least 3 years for expanding-window train/val split.")

    # Latest complete year is validation; all prior years are training
    val_year = years[-1]
    train_years = years[:-1]
    train_df, val_df, _ = temporal_split(
        combined, train_years=train_years, val_years=[val_year], test_years=[]
    )

    prep = build_preprocessor()
    X_tr = prep.fit_transform(
        train_df.drop(columns=[c for c in BANNED_COLUMNS if c in train_df.columns], errors="ignore")
    ).astype(np.float32)
    X_va = prep.transform(
        val_df.drop(columns=[c for c in BANNED_COLUMNS if c in val_df.columns], errors="ignore")
    ).astype(np.float32)
    y_tr = train_df[TARGET_COL].to_numpy(dtype=int)
    y_va = val_df[TARGET_COL].to_numpy(dtype=int)

    # Evaluate existing champion on the same validation year if available
    champ_path = ARTIFACTS_DIR / "hybrid_pipeline.joblib"
    champ_val_ap = None
    if champ_path.exists():
        try:
            champ_pipe = joblib.load(champ_path)
            p_champ = champ_pipe.predict_proba(val_df)
            champ_val_ap = float(average_precision_score(y_va, p_champ))
        except Exception:
            champ_val_ap = None

    challenger_res = train_hybrid_model(
        X_tr, y_tr, X_va, y_va, prep, seed=seed, run_search=False
    )
    challenger_pipe = challenger_res["pipeline_emb"]
    p_chal = challenger_pipe.predict_proba_from_preprocessed(X_va)
    challenger_val_ap = float(average_precision_score(y_va, p_chal))

    promoted = champ_val_ap is None or challenger_val_ap >= (champ_val_ap - 1e-4)

    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    version_dir = ARTIFACTS_DIR / f"v{ts}"
    version_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump(challenger_pipe, version_dir / "hybrid_pipeline.joblib")
    joblib.dump(prep, version_dir / "preprocessor.joblib")

    if promoted:
        challenger_pipe.calibrator.set_reference_distribution(p_chal)
        joblib.dump(challenger_pipe, ARTIFACTS_DIR / "hybrid_pipeline.joblib")
        joblib.dump(prep, ARTIFACTS_DIR / "preprocessor.joblib")
        reg_path = ARTIFACTS_DIR / "model_registry.json"
        reg = json.loads(reg_path.read_text(encoding="utf-8")) if reg_path.exists() else {}
        reg.update(
            {
                "model_version": f"v{ts}",
                "last_retrained_utc": datetime.now(timezone.utc).isoformat(),
                "data_through_year": int(val_year),
            }
        )
        reg_path.write_text(json.dumps(reg, indent=2), encoding="utf-8")

    entry = {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "version": f"v{ts}",
        "train_years": [int(y) for y in train_years],
        "val_year": int(val_year),
        "champion_val_ap": round(champ_val_ap, 4) if champ_val_ap is not None else None,
        "challenger_val_ap": round(challenger_val_ap, 4),
        "promoted": promoted,
        "rows_total": int(len(combined)),
    }
    log_path = ARTIFACTS_DIR / "retrain_changelog.json"
    history = json.loads(log_path.read_text(encoding="utf-8")) if log_path.exists() else []
    history.insert(0, entry)
    log_path.write_text(json.dumps(history, indent=2), encoding="utf-8")
    return entry


if __name__ == "__main__":
    print(json.dumps(retrain_expanding_window(), indent=2))
