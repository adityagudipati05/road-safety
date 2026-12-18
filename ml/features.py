"""Variant-aware feature engineering driven by config/feature_registry.yaml."""

from __future__ import annotations

from pathlib import Path
from typing import Dict, List, Tuple
import numpy as np
import pandas as pd
import yaml
from sklearn.base import BaseEstimator, TransformerMixin
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

ROOT = Path(__file__).resolve().parent.parent
REGISTRY_PATH = ROOT / "config" / "feature_registry.yaml"

TARGET_COL = "label_next_year_fatal_or_serious"
VALID_VARIANTS = ("struct", "counts", "full")

BANNED_COLUMNS = {
    "label_next_year_fatal_or_serious",
    "next_year_fatal_serious_crashes",
    "stretch_id",
    "year",
}

# --- Column partitions per variant (fixes A6: M-struct has ZERO crash-outcome columns) ---
STRUCT_RAW_NUMERIC_COLS = [
    "length_km",
    "carriageway_width_m",
    "shoulder_width_m",
    "posted_speed_limit_kmh",
    "v85_speed_kmh",
    "junction_count",
    "surface_age_years",
    "min_curve_radius_m",
    "superelevation_pct",
    "max_gradient_pct",
    "annual_rainfall_mm",
    "heavy_vehicle_share",
    "two_wheeler_share",
    "slow_vehicle_share",
]

COUNTS_EXTRA_NUMERIC_COLS = [
    "crashes_total",
    "fatal_crashes",
    "serious_crashes",
    "minor_crashes",
    "deaths",
    "injured",
    "fatal_serious_crashes",
    "crashes_prev_3y",
    "fatal_serious_prev_3y",
]

FULL_EXTRA_NUMERIC_COLS = [
    "night_crashes",
    "wet_crashes",
    "fog_dust_crashes",
    "two_wheeler_crashes",
    "pedestrian_crashes",
    "truck_bus_crashes",
    "overspeed_crashes",
]

STRUCT_ENGINEERED_COLS = [
    "aadt_log1p",
    "speed_gap",
    "v85_over_limit",
    "exposure",
    "friction_index",
    "rain_x_drainage",
]

COUNTS_EXTRA_ENGINEERED_COLS = [
    "severity_rate",
    "crash_density",
    "crashes_per_exposure",
    "trend_fs",
]

FULL_EXTRA_ENGINEERED_COLS = [
    "night_share",
    "wet_share",
    "overspeed_share",
    "two_wheeler_share_crashes",
    "ped_share_crashes",
    "truck_bus_share_crashes",
    "fog_dust_share",
    "wet_x_poor_surface",
]

BINARY_COLS = [
    "shoulder_paved",
    "village_crossing",
    "school_or_market_nearby",
    "street_lit",
    "drainage_poor",
    "is_curve",
    "blind_crest",
    "fog_dust_corridor",
    "has_chevrons",
    "has_solar_studs",
    "has_rumble_strips",
    "has_speed_signs",
    "limit_exceeds_safe_speed",
    "unlit_village",
    "unpaved_shoulder_village",
]

IMPUTED_INDICATOR_COLS = [
    "shoulder_width_m",
    "v85_speed_kmh",
    "min_curve_radius_m",
    "is_curve",
    "superelevation_pct",
    "max_gradient_pct",
    "aadt",
    "heavy_vehicle_share",
    "two_wheeler_share",
    "slow_vehicle_share",
]

MISSING_FLAG_COLS = [f"{col}_missing" for col in IMPUTED_INDICATOR_COLS]

CATEGORICAL_COLS = [
    "state",
    "road_class",
    "terrain",
    "lane_config",
    "surface_type",
    "surface_condition",
]

RAW_NUMERIC_COLS = STRUCT_RAW_NUMERIC_COLS + COUNTS_EXTRA_NUMERIC_COLS + FULL_EXTRA_NUMERIC_COLS
ENGINEERED_NUMERIC_COLS = STRUCT_ENGINEERED_COLS + COUNTS_EXTRA_ENGINEERED_COLS + FULL_EXTRA_ENGINEERED_COLS
ALL_NUMERIC_COLS = RAW_NUMERIC_COLS + ENGINEERED_NUMERIC_COLS
ALL_PASSTHROUGH_BINARY_COLS = BINARY_COLS + MISSING_FLAG_COLS


def get_variant_columns(variant: str) -> Tuple[List[str], List[str], List[str]]:
    """Return (numeric_cols, passthrough_binary_cols, categorical_cols) for variant in {struct, counts, full}."""
    if variant not in VALID_VARIANTS:
        raise ValueError(f"Unknown variant '{variant}'. Must be one of {VALID_VARIANTS}.")
    if variant == "struct":
        num_cols = STRUCT_RAW_NUMERIC_COLS + STRUCT_ENGINEERED_COLS
    elif variant == "counts":
        num_cols = (
            STRUCT_RAW_NUMERIC_COLS
            + COUNTS_EXTRA_NUMERIC_COLS
            + STRUCT_ENGINEERED_COLS
            + COUNTS_EXTRA_ENGINEERED_COLS
        )
    else:
        num_cols = ALL_NUMERIC_COLS
    return num_cols, ALL_PASSTHROUGH_BINARY_COLS, CATEGORICAL_COLS


FEATURE_LABELS: Dict[str, str] = {
    "length_km": "Stretch length (km)",
    "carriageway_width_m": "Carriageway width (m)",
    "shoulder_width_m": "Shoulder width (m)",
    "posted_speed_limit_kmh": "Posted speed limit (km/h)",
    "v85_speed_kmh": "Observed 85th-pct speed (km/h)",
    "junction_count": "Junction count",
    "surface_age_years": "Surface age (years)",
    "min_curve_radius_m": "Minimum curve radius (m)",
    "superelevation_pct": "Superelevation (%)",
    "max_gradient_pct": "Max gradient (%)",
    "annual_rainfall_mm": "Annual rainfall (mm)",
    "heavy_vehicle_share": "Heavy vehicle traffic share",
    "two_wheeler_share": "Two-wheeler traffic share",
    "slow_vehicle_share": "Slow vehicle traffic share",
    "crashes_total": "Total crashes (this year)",
    "fatal_crashes": "Fatal crashes (this year)",
    "serious_crashes": "Serious crashes (this year)",
    "minor_crashes": "Minor crashes (this year)",
    "deaths": "Deaths (this year)",
    "injured": "Injured (this year)",
    "night_crashes": "Night crashes (this year)",
    "wet_crashes": "Wet-road crashes (this year)",
    "fog_dust_crashes": "Fog/dust crashes (this year)",
    "two_wheeler_crashes": "Two-wheeler crashes",
    "pedestrian_crashes": "Pedestrian crashes",
    "truck_bus_crashes": "Truck/bus crashes",
    "overspeed_crashes": "Over-speeding crashes",
    "fatal_serious_crashes": "Fatal/serious crashes (this year)",
    "crashes_prev_3y": "Crashes in prior 3 years",
    "fatal_serious_prev_3y": "Fatal/serious crashes in prior 3 years",
    "aadt_log1p": "Traffic volume (log AADT)",
    "night_share": "Night crash share",
    "wet_share": "Wet-road crash share",
    "overspeed_share": "Over-speeding crash share",
    "two_wheeler_share_crashes": "Two-wheeler crash share",
    "ped_share_crashes": "Pedestrian crash share",
    "truck_bus_share_crashes": "Truck/bus crash share",
    "fog_dust_share": "Fog/dust crash share",
    "severity_rate": "Fatal/serious share of crashes",
    "crash_density": "Crash density per km",
    "exposure": "Traffic exposure (AADT × km)",
    "crashes_per_exposure": "Crashes per 1,000 veh-km",
    "speed_gap": "Posted limit above curve safe speed (km/h)",
    "v85_over_limit": "Observed speed minus limit (km/h)",
    "friction_index": "IRC:64 mixed-traffic friction index",
    "trend_fs": "Fatal/serious crash trend vs 3y avg",
    "rain_x_drainage": "Rainfall × poor drainage",
    "wet_x_poor_surface": "Wet crash share × poor surface",
    "shoulder_paved": "Paved shoulder present",
    "village_crossing": "Village crossing present",
    "school_or_market_nearby": "School or market nearby",
    "street_lit": "Street lighting present",
    "drainage_poor": "Poor roadside drainage",
    "is_curve": "Horizontal curve (<500 m radius)",
    "blind_crest": "Blind crest present",
    "fog_dust_corridor": "Fog/dust corridor",
    "has_chevrons": "Chevrons installed",
    "has_solar_studs": "Solar studs installed",
    "has_rumble_strips": "Rumble strips installed",
    "has_speed_signs": "Speed signs installed",
    "limit_exceeds_safe_speed": "Posted limit exceeds curve safe speed",
    "unlit_village": "Unlit village crossing",
    "unpaved_shoulder_village": "Unpaved shoulder at village crossing",
}

FEATURE_GROUP_MAP: Dict[str, str] = {
    "night_crashes": "Night & Visibility",
    "night_share": "Night & Visibility",
    "street_lit": "Night & Visibility",
    "unlit_village": "Night & Visibility",
    "fog_dust_crashes": "Night & Visibility",
    "fog_dust_share": "Night & Visibility",
    "fog_dust_corridor": "Night & Visibility",
    "blind_crest": "Night & Visibility",
    "posted_speed_limit_kmh": "Speed",
    "v85_speed_kmh": "Speed",
    "overspeed_crashes": "Speed",
    "overspeed_share": "Speed",
    "speed_gap": "Speed",
    "limit_exceeds_safe_speed": "Speed",
    "v85_over_limit": "Speed",
    "min_curve_radius_m": "Geometry & Curvature",
    "is_curve": "Geometry & Curvature",
    "superelevation_pct": "Geometry & Curvature",
    "max_gradient_pct": "Geometry & Curvature",
    "length_km": "Geometry & Curvature",
    "carriageway_width_m": "Geometry & Curvature",
    "junction_count": "Roadside & Village",
    "village_crossing": "Roadside & Village",
    "school_or_market_nearby": "Roadside & Village",
    "shoulder_width_m": "Roadside & Village",
    "shoulder_paved": "Roadside & Village",
    "unpaved_shoulder_village": "Roadside & Village",
    "surface_age_years": "Surface & Rain",
    "drainage_poor": "Surface & Rain",
    "annual_rainfall_mm": "Surface & Rain",
    "wet_crashes": "Surface & Rain",
    "wet_share": "Surface & Rain",
    "rain_x_drainage": "Surface & Rain",
    "wet_x_poor_surface": "Surface & Rain",
    "aadt_log1p": "Traffic Mix & VRU",
    "exposure": "Traffic Mix & VRU",
    "heavy_vehicle_share": "Traffic Mix & VRU",
    "two_wheeler_share": "Traffic Mix & VRU",
    "slow_vehicle_share": "Traffic Mix & VRU",
    "two_wheeler_crashes": "Traffic Mix & VRU",
    "pedestrian_crashes": "Traffic Mix & VRU",
    "truck_bus_crashes": "Traffic Mix & VRU",
    "two_wheeler_share_crashes": "Traffic Mix & VRU",
    "ped_share_crashes": "Traffic Mix & VRU",
    "truck_bus_share_crashes": "Traffic Mix & VRU",
    "friction_index": "Traffic Mix & VRU",
    "crashes_total": "Crash History",
    "fatal_crashes": "Crash History",
    "serious_crashes": "Crash History",
    "minor_crashes": "Crash History",
    "deaths": "Crash History",
    "injured": "Crash History",
    "fatal_serious_crashes": "Crash History",
    "crashes_prev_3y": "Crash History",
    "fatal_serious_prev_3y": "Crash History",
    "severity_rate": "Crash History",
    "crash_density": "Crash History",
    "crashes_per_exposure": "Crash History",
    "trend_fs": "Crash History",
    "has_chevrons": "Treatments Present",
    "has_solar_studs": "Treatments Present",
    "has_rumble_strips": "Treatments Present",
    "has_speed_signs": "Treatments Present",
}


class RoadFeatureEngineer(BaseEstimator, TransformerMixin):
    """Variant-aware feature engineer. Never touches crash-outcome columns in 'struct'."""

    def __init__(self, variant: str = "full") -> None:
        if variant not in VALID_VARIANTS:
            raise ValueError(f"Invalid variant '{variant}'")
        self.variant = variant
        self.medians_: Dict[str, float] = {}
        self.cat_modes_: Dict[str, str] = {}

    def fit(self, X: pd.DataFrame, y=None) -> "RoadFeatureEngineer":
        df = X.copy()
        self.medians_ = {}
        num_cols, _, _ = get_variant_columns(self.variant)
        allowed_raw = [c for c in RAW_NUMERIC_COLS if c in num_cols]
        for col in allowed_raw + ["aadt", "is_curve"]:
            if col in df.columns:
                val = pd.to_numeric(df[col], errors="coerce").median()
                self.medians_[col] = float(val) if np.isfinite(val) else 0.0
            else:
                self.medians_[col] = 0.0
        self.cat_modes_ = {}
        for col in CATEGORICAL_COLS:
            if col in df.columns and not df[col].dropna().empty:
                self.cat_modes_[col] = str(df[col].dropna().mode().iloc[0])
            else:
                self.cat_modes_[col] = "unknown"
        return self

    def transform(self, X: pd.DataFrame) -> pd.DataFrame:
        df = X.copy()
        num_cols, bin_cols, cat_cols = get_variant_columns(self.variant)

        drop_cols = [c for c in BANNED_COLUMNS if c in df.columns]
        if drop_cols:
            df = df.drop(columns=drop_cols)

        # Explicitly drop crash columns excluded by the active variant
        if self.variant == "struct":
            for c in COUNTS_EXTRA_NUMERIC_COLS + FULL_EXTRA_NUMERIC_COLS:
                if c in df.columns:
                    df = df.drop(columns=[c])
        elif self.variant == "counts":
            for c in FULL_EXTRA_NUMERIC_COLS:
                if c in df.columns:
                    df = df.drop(columns=[c])

        for col in IMPUTED_INDICATOR_COLS:
            if col in df.columns:
                df[f"{col}_missing"] = df[col].isna().astype(float)
            else:
                df[f"{col}_missing"] = 1.0

        allowed_raw = [c for c in RAW_NUMERIC_COLS if c in num_cols]
        for col in allowed_raw + ["aadt"]:
            if col in df.columns:
                df[col] = pd.to_numeric(df[col], errors="coerce").fillna(
                    self.medians_.get(col, 0.0)
                )
            else:
                df[col] = self.medians_.get(col, 0.0)

        if "is_curve" in df.columns:
            is_curve_num = pd.to_numeric(df["is_curve"], errors="coerce")
            inferred_curve = (df["min_curve_radius_m"] < 500.0).astype(float)
            df["is_curve"] = is_curve_num.fillna(inferred_curve).astype(float)
        else:
            df["is_curve"] = (df["min_curve_radius_m"] < 500.0).astype(float)

        if "safe_speed_dry_kmh" in df.columns:
            safe_dry = pd.to_numeric(df["safe_speed_dry_kmh"], errors="coerce").fillna(0.0)
        else:
            # Compute deterministic curve safe speed dry formula when missing so speed_gap works on ad-hoc cases
            e_frac = np.clip(df["superelevation_pct"].to_numpy(dtype=float), 0.0, 10.0) / 100.0
            r_val = np.maximum(df["min_curve_radius_m"].to_numpy(dtype=float), 15.0)
            calc_dry = np.clip(np.sqrt(127.0 * r_val * (e_frac + 0.15)), 20.0, 120.0)
            safe_dry = pd.Series(np.where(df["is_curve"].to_numpy() > 0.5, calc_dry, 0.0), index=df.index)

        for col in [
            "shoulder_paved",
            "village_crossing",
            "school_or_market_nearby",
            "street_lit",
            "drainage_poor",
            "blind_crest",
            "fog_dust_corridor",
            "has_chevrons",
            "has_solar_studs",
            "has_rumble_strips",
            "has_speed_signs",
        ]:
            if col in df.columns:
                df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0).astype(float)
            else:
                df[col] = 0.0

        for col in cat_cols:
            if col in df.columns:
                df[col] = df[col].fillna(self.cat_modes_.get(col, "unknown")).astype(str)
            else:
                df[col] = self.cat_modes_.get(col, "unknown")

        # Structural engineered features (all variants)
        length_safe = np.maximum(df["length_km"].to_numpy(dtype=float), 0.1)
        aadt_safe = np.maximum(df["aadt"].to_numpy(dtype=float), 0.0)
        df["aadt_log1p"] = np.log1p(aadt_safe)
        df["exposure"] = aadt_safe * length_safe

        is_curve_mask = (df["is_curve"].to_numpy(dtype=float) > 0.5) & (safe_dry.to_numpy() > 0.0)
        posted = df["posted_speed_limit_kmh"].to_numpy(dtype=float)
        df["speed_gap"] = np.where(is_curve_mask, posted - safe_dry.to_numpy(), 0.0)
        df["limit_exceeds_safe_speed"] = (is_curve_mask & (posted > safe_dry.to_numpy())).astype(float)
        df["v85_over_limit"] = df["v85_speed_kmh"].to_numpy(dtype=float) - posted

        df["unlit_village"] = (
            (df["village_crossing"].to_numpy(dtype=float) > 0.5)
            & (df["street_lit"].to_numpy(dtype=float) < 0.5)
        ).astype(float)
        df["unpaved_shoulder_village"] = (
            (df["village_crossing"].to_numpy(dtype=float) > 0.5)
            & (df["shoulder_paved"].to_numpy(dtype=float) < 0.5)
        ).astype(float)

        width_norm = np.maximum(df["carriageway_width_m"].to_numpy(dtype=float) / 3.75, 1.0)
        df["friction_index"] = (
            df["heavy_vehicle_share"].to_numpy(dtype=float)
            + df["two_wheeler_share"].to_numpy(dtype=float)
            + 2.0 * df["slow_vehicle_share"].to_numpy(dtype=float)
        ) / width_norm
        df["rain_x_drainage"] = (
            df["annual_rainfall_mm"].to_numpy(dtype=float)
            * df["drainage_poor"].to_numpy(dtype=float)
        )

        # Counts-variant engineered features
        if self.variant in ("counts", "full"):
            crashes_denom = np.maximum(df["crashes_total"].to_numpy(dtype=float), 1.0)
            df["severity_rate"] = df["fatal_serious_crashes"].to_numpy(dtype=float) / crashes_denom
            df["crash_density"] = df["crashes_total"].to_numpy(dtype=float) / length_safe
            df["crashes_per_exposure"] = df["crashes_total"].to_numpy(dtype=float) / np.maximum(
                df["exposure"].to_numpy(dtype=float) / 1000.0, 0.1
            )
            df["trend_fs"] = (
                df["fatal_serious_crashes"].to_numpy(dtype=float)
                - df["fatal_serious_prev_3y"].to_numpy(dtype=float) / 3.0
            )

        # Full-variant engineered breakdown features
        if self.variant == "full":
            crashes_denom = np.maximum(df["crashes_total"].to_numpy(dtype=float), 1.0)
            df["night_share"] = df["night_crashes"].to_numpy(dtype=float) / crashes_denom
            df["wet_share"] = df["wet_crashes"].to_numpy(dtype=float) / crashes_denom
            df["overspeed_share"] = df["overspeed_crashes"].to_numpy(dtype=float) / crashes_denom
            df["two_wheeler_share_crashes"] = (
                df["two_wheeler_crashes"].to_numpy(dtype=float) / crashes_denom
            )
            df["ped_share_crashes"] = df["pedestrian_crashes"].to_numpy(dtype=float) / crashes_denom
            df["truck_bus_share_crashes"] = (
                df["truck_bus_crashes"].to_numpy(dtype=float) / crashes_denom
            )
            df["fog_dust_share"] = df["fog_dust_crashes"].to_numpy(dtype=float) / crashes_denom
            df["wet_x_poor_surface"] = (
                df["wet_share"].to_numpy(dtype=float)
                * (df["surface_condition"] == "poor").to_numpy(dtype=float)
            )

        ordered_cols = num_cols + bin_cols + cat_cols
        return df[ordered_cols]


def build_preprocessor(variant: str = "full") -> Pipeline:
    """Create variant-specific feature engineering + scaling + one-hot pipeline."""
    num_cols, bin_cols, cat_cols = get_variant_columns(variant)
    col_tx = ColumnTransformer(
        transformers=[
            ("num", StandardScaler(), num_cols),
            ("bin", "passthrough", bin_cols),
            (
                "cat",
                OneHotEncoder(handle_unknown="ignore", sparse_output=False),
                cat_cols,
            ),
        ],
        remainder="drop",
        verbose_feature_names_out=False,
    )
    return Pipeline([("engineer", RoadFeatureEngineer(variant=variant)), ("ct", col_tx)])


def get_feature_metadata(preprocessor: Pipeline) -> Tuple[List[str], Dict[str, str], Dict[str, str]]:
    """Return ordered transformed feature names, human labels, and group mappings."""
    ct: ColumnTransformer = preprocessor.named_steps["ct"]
    names = list(ct.get_feature_names_out())
    labels: Dict[str, str] = {}
    groups: Dict[str, str] = {}

    for col in names:
        if col in FEATURE_LABELS:
            labels[col] = FEATURE_LABELS[col]
        elif col.endswith("_missing"):
            base = col[: -len("_missing")]
            labels[col] = f"{FEATURE_LABELS.get(base, base)} (missing flag)"
        elif "_" in col:
            matched = False
            for cat in CATEGORICAL_COLS:
                prefix = f"{cat}_"
                if col.startswith(prefix):
                    val = col[len(prefix) :]
                    labels[col] = f"{cat.replace('_', ' ').title()}: {val}"
                    matched = True
                    break
            if not matched:
                labels[col] = col.replace("_", " ").title()
        else:
            labels[col] = col.replace("_", " ").title()

        if col in FEATURE_GROUP_MAP:
            groups[col] = FEATURE_GROUP_MAP[col]
        elif col.endswith("_missing"):
            groups[col] = "Data Missingness"
        elif col.startswith(("state_", "road_class_", "terrain_", "lane_config_")):
            groups[col] = "Roadway & Context"
        elif col.startswith(("surface_type_", "surface_condition_")):
            groups[col] = "Surface & Rain"
        else:
            groups[col] = "Other"

    return names, labels, groups
