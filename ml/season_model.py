"""Step 5: Data-derived Monsoon/Dry seasonal scenario (replaces hand-set multipliers)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import PoissonRegressor
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import Pipeline

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT / "artifacts"


def fit_and_save_season_model(train_df: pd.DataFrame) -> Dict[str, Any]:
    """Fit wet_crashes Poisson model and compute empirical 75th-pct wet-season profiles by road_class."""
    df = train_df.copy()
    c_tot = np.maximum(df["crashes_total"].to_numpy(dtype=float), 1.0)
    df["_wet_share"] = df["wet_crashes"].to_numpy(dtype=float) / c_tot
    df["annual_rainfall_mm"] = df["annual_rainfall_mm"].fillna(df["annual_rainfall_mm"].median())
    df["drainage_poor"] = df["drainage_poor"].fillna(0).astype(float)
    df["is_curve"] = df["is_curve"].fillna(0).astype(float)
    df["surface_condition"] = df["surface_condition"].fillna("fair").astype(str)

    # Fit Poisson regression predicting wet_crashes from rainfall, drainage, surface_condition, is_curve
    feat_cols = ["annual_rainfall_mm", "drainage_poor", "is_curve", "surface_condition"]
    pre = ColumnTransformer(
        [
            ("num", StandardScaler(), ["annual_rainfall_mm"]),
            ("bin", "passthrough", ["drainage_poor", "is_curve"]),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), ["surface_condition"]),
        ]
    )
    pois = Pipeline([("pre", pre), ("reg", PoissonRegressor(alpha=1.0, max_iter=500))])
    pois.fit(df[feat_cols], df["wet_crashes"].to_numpy(dtype=float))

    # Empirical 75th percentile of rainfall & wet_share per road_class (data-derived wet-season profile)
    wet_profiles: Dict[str, Dict[str, float]] = {}
    for rc, grp in df.groupby("road_class"):
        rain_p75 = float(np.percentile(grp["annual_rainfall_mm"].dropna(), 75.0))
        wet_sh_p75 = float(np.percentile(grp["_wet_share"].dropna(), 75.0))
        wet_profiles[str(rc)] = {
            "rainfall_p75_mm": round(rain_p75, 1),
            "wet_share_p75": round(wet_sh_p75, 4),
            "n": int(len(grp)),
        }

    bundle = {
        "poisson_wet_model": pois,
        "feat_cols": feat_cols,
        "wet_profiles": wet_profiles,
        "overall_rainfall_p75_mm": round(float(np.percentile(df["annual_rainfall_mm"], 75.0)), 1),
        "overall_wet_share_p75": round(float(np.percentile(df["_wet_share"], 75.0)), 4),
    }
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, ARTIFACTS_DIR / "season_model.joblib")
    (ARTIFACTS_DIR / "season_profiles.json").write_text(json.dumps(wet_profiles, indent=2), encoding="utf-8")
    return wet_profiles


def compute_data_derived_monsoon_delta(
    completions_200: pd.DataFrame,
    dry_probs_200: np.ndarray,
    champion_model: Any,
    season_bundle: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Re-score 200 completions under the empirical 75th-pct wet-season profile (no hand-set multipliers)."""
    if season_bundle is None:
        sb_path = ARTIFACTS_DIR / "season_model.joblib"
        if not sb_path.exists():
            return {"status": "unavailable", "reason": "Missing artifacts/season_model.joblib"}
        season_bundle = joblib.load(sb_path)

    rc = str(completions_200.iloc[0].get("road_class") or "NH")
    prof = season_bundle["wet_profiles"].get(
        rc,
        {
            "rainfall_p75_mm": season_bundle["overall_rainfall_p75_mm"],
            "wet_share_p75": season_bundle["overall_wet_share_p75"],
        },
    )

    shifted = completions_200.copy()
    shifted["annual_rainfall_mm"] = np.maximum(
        shifted["annual_rainfall_mm"].fillna(prof["rainfall_p75_mm"]).to_numpy(dtype=float),
        float(prof["rainfall_p75_mm"]),
    )

    # Use fitted Poisson wet_crashes model + empirical 75th-pct wet_share floor when crashes exist
    pois = season_bundle["poisson_wet_model"]
    pred_wet = pois.predict(shifted[season_bundle["feat_cols"]].fillna({"drainage_poor": 0, "is_curve": 0, "surface_condition": "fair"}))
    if "crashes_total" in shifted.columns:
        c_tot = shifted["crashes_total"].fillna(0).to_numpy(dtype=float)
        shifted["wet_crashes"] = np.minimum(
            c_tot,
            np.maximum(shifted["wet_crashes"].fillna(0).to_numpy(dtype=float), np.maximum(pred_wet, c_tot * float(prof["wet_share_p75"]))),
        )

    monsoon_probs_200 = champion_model.predict_proba(shifted)
    deltas = monsoon_probs_200 - dry_probs_200

    p10_m, p50_m, p90_m = np.percentile(monsoon_probs_200, [10, 50, 90])
    d10, d50, d90 = np.percentile(deltas, [10, 50, 90])

    cal = getattr(champion_model, "calibrator", None)
    if cal is not None:
        m_score_p50 = int(cal.to_risk_score(np.array([p50_m]))[0])
    else:
        m_score_p50 = int(round(p50_m * 100))

    return {
        "monsoon_prob_p10": round(float(p10_m), 4),
        "monsoon_prob_p50": round(float(p50_m), 4),
        "monsoon_prob_p90": round(float(p90_m), 4),
        "monsoon_risk_score": m_score_p50,
        "prob_delta_p50": round(float(d50), 4),
        "prob_delta_ci": [round(float(d10), 4), round(float(d90), 4)],
        "scenario_definition": (
            f"Re-scored with {rc} empirical 75th-percentile rainfall ({prof['rainfall_p75_mm']} mm) "
            f"and Poisson/75th-pct wet-crash share ({round(prof['wet_share_p75']*100, 1)}%)."
        ),
        "tag": "Model",
    }
