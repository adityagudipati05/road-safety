"""Real-data adapter tests (§3.2): UK STATS19, India iRAD/eDAR YAML mapper, and OSM geometry."""

from pathlib import Path
import pandas as pd

from data_adapters.irad_edar import load_mapping_yaml, map_irad_edar_dataframe
from data_adapters.openstreetmap import estimate_curve_from_polyline
from data_adapters.stats19 import build_stretch_year_from_stats19

FIXTURES = Path(__file__).resolve().parent / "fixtures"


def test_stats19_adapter_filters_rural_high_speed_and_leaves_unknowns_nan():
    col = pd.read_csv(FIXTURES / "stats19_collisions_sample.csv")
    veh = pd.read_csv(FIXTURES / "stats19_vehicles_sample.csv")

    sy, crashes = build_stretch_year_from_stats19(col, veh, min_speed_mph=50)
    # 30 mph urban row (202309999) must be filtered out
    assert len(crashes) == 3
    assert set(sy["stretch_id"]) == {"UK-NH44-206_109"}
    # 60 mph converts to ~97 km/h
    assert abs(float(sy.iloc[0]["posted_speed_limit_kmh"]) - 97.0) <= 1.0
    # Unavailable fields in STATS19 must remain NaN, never fabricated
    assert pd.isna(sy.iloc[0]["superelevation_pct"])
    assert pd.isna(sy.iloc[0]["shoulder_paved"])


def test_irad_edar_yaml_mapper():
    cfg = load_mapping_yaml(FIXTURES / "irad_mapping_sample.yaml")
    df_raw = pd.read_csv(FIXTURES / "irad_export_sample.csv")
    out = map_irad_edar_dataframe(df_raw, cfg)
    assert list(out["road_class"]) == ["NH", "SH"]
    assert list(out["street_lit"]) == [0, 1]
    assert list(out["posted_speed_limit_kmh"]) == [80, 60]


def test_osm_polyline_curvature_estimate():
    # Three points approximating a curve near Hyderabad
    coords = [(17.1000, 78.5000), (17.1012, 78.5015), (17.1015, 78.5032)]
    res = estimate_curve_from_polyline(coords)
    assert res["min_curve_radius_m"] is not None
    assert res["length_km"] > 0.2
