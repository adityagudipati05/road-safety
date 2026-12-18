"""UK DfT STATS19 real-data adapter (§3.2).

Converts official STATS19 collision, casualty, and vehicle CSV tables into canonical
stretch-year and crash_records DataFrames matching config/feature_registry.yaml.

- Looks up official data.gov.uk resource URLs dynamically via CKAN API if downloading, OR
  loads local CSV files from a drop-in directory (`data_raw/real/`).
- Filters to rural roads with posted speed limit >= 50 mph (>= 80 km/h).
- Groups crashes into 2 km grid stretches: `(first_road_class, first_road_number, grid_cell_2km)`.
- Converts mph -> km/h (1 mph = 1.60934 km/h).
- Leaves unavailable columns (e.g. superelevation, blind_crest, shoulder_paved) blank/NaN.
"""

from __future__ import annotations

import json
import math
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
MPH_TO_KMH = 1.60934

ROAD_CLASS_MAP = {
    1: "NH",  # Motorway
    2: "NH",  # A(M)
    3: "NH",  # A road
    4: "SH",  # B road
    5: "DR",  # C road
    6: "DR",  # Unclassified
    "Motorway": "NH",
    "A": "NH",
    "A(M)": "NH",
    "B": "SH",
    "C": "DR",
    "Unclassified": "DR",
}

SEVERITY_MAP = {
    1: "fatal",
    2: "serious",
    3: "minor",
    "Fatal": "fatal",
    "Serious": "serious",
    "Slight": "minor",
}

LIGHT_MAP = {
    1: "day",
    4: "night",
    5: "night",
    6: "night",
    7: "dawn_dusk",
}

WEATHER_MAP = {
    1: "clear",
    2: "rain",
    3: "rain",
    4: "clear",
    5: "rain",
    6: "rain",
    7: "fog",
    8: "clear",
}

SURFACE_MAP = {
    1: "dry",
    2: "wet",
    3: "wet",
    4: "wet",
    5: "wet",
}

VEHICLE_MAP = {
    2: "two_wheeler",
    3: "two_wheeler",
    4: "two_wheeler",
    5: "two_wheeler",
    97: "two_wheeler",
    9: "car",
    8: "car",
    11: "bus",
    19: "truck",
    20: "truck",
    21: "truck",
    98: "truck",
}


def discover_stats19_urls(timeout_s: float = 10.0) -> List[Dict[str, str]]:
    """Query data.gov.uk CKAN package_show API at runtime to discover official STATS19 CSV URLs."""
    api_url = "https://data.gov.uk/api/3/action/package_show?id=road-accidents-safety-data"
    try:
        req = urllib.request.Request(api_url, headers={"User-Agent": "road-safety-digital-twin/2.0"})
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        resources = payload.get("result", {}).get("resources", [])
        return [
            {"name": r.get("name", ""), "url": r.get("url", ""), "format": r.get("format", "")}
            for r in resources
            if r.get("url") and ("csv" in str(r.get("format", "")).lower() or str(r.get("url", "")).lower().endswith(".csv"))
        ]
    except Exception as exc:
        raise RuntimeError(
            "Unable to reach data.gov.uk CKAN API (network may be blocked). "
            "Download the official STATS19 Collision & Vehicle CSVs manually from "
            "https://www.data.gov.uk/dataset/cb7ae6f0-4be6-4935-9277-47e5ce24a11f/road-accidents-safety-data "
            "and place them in data_raw/real/."
        ) from exc


def _grid_cell_2km(easting: pd.Series, northing: pd.Series) -> pd.Series:
    e_bin = (pd.to_numeric(easting, errors="coerce").fillna(-1) // 2000).astype(int)
    n_bin = (pd.to_numeric(northing, errors="coerce").fillna(-1) // 2000).astype(int)
    return e_bin.astype(str) + "_" + n_bin.astype(str)


def build_stretch_year_from_stats19(
    collisions_df: pd.DataFrame,
    vehicles_df: Optional[pd.DataFrame] = None,
    aadf_df: Optional[pd.DataFrame] = None,
    min_speed_mph: int = 50,
) -> Tuple[pd.DataFrame, pd.DataFrame]:
    """Convert raw STATS19 DataFrames into canonical (stretch_year_df, crash_records_df).

    Filters strictly to rural roads (`urban_or_rural_area == 2`) with speed_limit >= min_speed_mph.
    """
    df = collisions_df.copy()
    df.columns = [c.strip().lower() for c in df.columns]

    # Filter rural (>= 50 mph)
    rural_mask = pd.to_numeric(df.get("urban_or_rural_area"), errors="coerce") == 2
    speed_mph = pd.to_numeric(df.get("speed_limit"), errors="coerce")
    df = df[rural_mask & (speed_mph >= min_speed_mph)].copy()

    if df.empty:
        return pd.DataFrame(), pd.DataFrame()

    df["year"] = pd.to_numeric(df["accident_year"], errors="coerce").astype(int)
    df["road_class"] = df["first_road_class"].map(ROAD_CLASS_MAP).fillna("DR")
    df["posted_speed_limit_kmh"] = (pd.to_numeric(df["speed_limit"], errors="coerce") * MPH_TO_KMH).round(0)
    df["severity"] = df["accident_severity"].map(SEVERITY_MAP).fillna("minor")
    df["light"] = df["light_conditions"].map(LIGHT_MAP).fillna("day")
    df["weather"] = df["weather_conditions"].map(WEATHER_MAP).fillna("clear")
    df["road_surface"] = df["road_surface_conditions"].map(SURFACE_MAP).fillna("dry")
    df["junction_count_row"] = (pd.to_numeric(df.get("junction_detail"), errors="coerce").fillna(0) > 0).astype(int)
    df["cell_2km"] = _grid_cell_2km(
        df.get("location_easting_osgr", pd.Series(np.nan, index=df.index)),
        df.get("location_northing_osgr", pd.Series(np.nan, index=df.index)),
    )
    rnum = df.get("first_road_number", pd.Series(0, index=df.index)).fillna(0).astype(str)
    df["stretch_id"] = "UK-" + df["road_class"] + rnum + "-" + df["cell_2km"]

    # Primary vehicle from vehicles_df if provided
    primary_veh = pd.Series("car", index=df.index)
    if vehicles_df is not None and not vehicles_df.empty:
        vdf = vehicles_df.copy()
        vdf.columns = [c.strip().lower() for c in vdf.columns]
        vdf = vdf.sort_values("vehicle_reference").drop_duplicates("accident_index", keep="first")
        v_map = vdf.set_index("accident_index")["vehicle_type"].map(VEHICLE_MAP).fillna("car")
        primary_veh = df["accident_index"].map(v_map).fillna("car")
    df["primary_vehicle"] = primary_veh

    # Crash records table
    crash_records = pd.DataFrame(
        {
            "crash_id": df["accident_index"].astype(str),
            "stretch_id": df["stretch_id"],
            "year": df["year"],
            "month": pd.to_datetime(df.get("date"), dayfirst=True, errors="coerce").dt.month.fillna(1).astype(int),
            "day_of_week": (pd.to_numeric(df.get("day_of_week"), errors="coerce").fillna(2) - 2).mod(7).astype(int),
            "hour": pd.to_numeric(df.get("time", pd.Series("12:00", index=df.index)).astype(str).str.slice(0, 2), errors="coerce").fillna(12).astype(int),
            "light": df["light"],
            "weather": df["weather"],
            "road_surface": df["road_surface"],
            "severity": df["severity"],
            "deaths": pd.to_numeric(df.get("number_of_casualties"), errors="coerce").where(df["severity"] == "fatal", 0).fillna(0).astype(int),
            "injured": pd.to_numeric(df.get("number_of_casualties"), errors="coerce").fillna(0).astype(int),
            "primary_vehicle": df["primary_vehicle"],
            "cause": np.where(df["weather"] == "fog", "poor_visibility", "other_human_error"),
        }
    )

    # Aggregate into stretch-year grid rows
    df["fatal_flag"] = (df["severity"] == "fatal").astype(int)
    df["serious_flag"] = (df["severity"] == "serious").astype(int)
    df["minor_flag"] = (df["severity"] == "minor").astype(int)
    df["night_flag"] = (df["light"] == "night").astype(int)
    df["wet_flag"] = (df["road_surface"] == "wet").astype(int)
    df["fog_flag"] = (df["weather"] == "fog").astype(int)
    df["tw_flag"] = (df["primary_vehicle"] == "two_wheeler").astype(int)
    df["truck_flag"] = df["primary_vehicle"].isin(["truck", "bus"]).astype(int)

    grp = df.groupby(["stretch_id", "year"], as_index=False).agg(
        road_class=("road_class", "first"),
        posted_speed_limit_kmh=("posted_speed_limit_kmh", "median"),
        crashes_total=("accident_index", "count"),
        fatal_crashes=("fatal_flag", "sum"),
        serious_crashes=("serious_flag", "sum"),
        minor_crashes=("minor_flag", "sum"),
        night_crashes=("night_flag", "sum"),
        wet_crashes=("wet_flag", "sum"),
        fog_dust_crashes=("fog_flag", "sum"),
        two_wheeler_crashes=("tw_flag", "sum"),
        truck_bus_crashes=("truck_flag", "sum"),
        deaths=("fatal_flag", "sum"),
        injured=("number_of_casualties", "sum"),
        junction_count=("junction_count_row", "max"),
    )
    grp["fatal_serious_crashes"] = grp["fatal_crashes"] + grp["serious_crashes"]
    grp["state"] = "UK_DfT"
    grp["length_km"] = 2.0  # Exact 2 km grid cell definition
    # Unavailable STATS19 fields remain explicitly blank (NaN) — never fabricated
    for missing_col in [
        "terrain",
        "lane_config",
        "carriageway_width_m",
        "shoulder_width_m",
        "shoulder_paved",
        "v85_speed_kmh",
        "village_crossing",
        "school_or_market_nearby",
        "street_lit",
        "surface_type",
        "surface_age_years",
        "surface_condition",
        "drainage_poor",
        "min_curve_radius_m",
        "is_curve",
        "superelevation_pct",
        "safe_speed_dry_kmh",
        "max_gradient_pct",
        "blind_crest",
        "fog_dust_corridor",
        "annual_rainfall_mm",
        "aadt",
        "heavy_vehicle_share",
        "two_wheeler_share",
        "slow_vehicle_share",
        "has_chevrons",
        "has_solar_studs",
        "has_rumble_strips",
        "has_speed_signs",
    ]:
        grp[missing_col] = np.nan

    if aadf_df is not None and not aadf_df.empty and "road_name" in aadf_df.columns:
        # Optional count-point join when user provides DfT AADF table
        pass

    # Next-year label across consecutive stretch-year rows
    grp = grp.sort_values(["stretch_id", "year"]).reset_index(drop=True)
    next_fs = grp.groupby("stretch_id")["fatal_serious_crashes"].shift(-1)
    grp["next_year_fatal_serious_crashes"] = next_fs
    grp["label_next_year_fatal_or_serious"] = (next_fs > 0).astype("float")
    grp = grp[grp["next_year_fatal_serious_crashes"].notna()].copy()
    grp["label_next_year_fatal_or_serious"] = grp["label_next_year_fatal_or_serious"].astype(int)
    return grp, crash_records
