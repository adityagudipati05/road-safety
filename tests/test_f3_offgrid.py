"""Tests for F3: Off-grid No-Power, No-Network fix filtering."""

from engine.fix_recommender import load_fixes_config, recommend_fixes


def test_fixes_yaml_has_offgrid_metadata():
    cfg = load_fixes_config()
    for fix in cfg["fixes"]:
        assert "off_grid_compatible" in fix, f"{fix['id']} missing off_grid_compatible"
        assert "maintenance_burden" in fix, f"{fix['id']} missing maintenance_burden"
        assert "needs_network" in fix, f"{fix['id']} missing needs_network"


def test_offgrid_mode_excludes_grid_fixes_and_preserves_default_when_off():
    stretch = {
        "road_class": "NH",
        "terrain": "plain",
        "length_km": 2.0,
        "is_curve": 1,
        "min_curve_radius_m": 150.0,
        "posted_speed_limit_kmh": 80,
        "street_lit": 0,
        "village_crossing": 1,
        "school_or_market_nearby": 1,
        "fog_dust_corridor": 1,
        "crashes_total": 3,
        "night_crashes": 2,
        "fog_dust_crashes": 1,
        "risk_prob": 0.45,
    }
    res_default = recommend_fixes(stretch, risk_prob=0.45, off_grid_only=False)
    res_offgrid = recommend_fixes(stretch, risk_prob=0.45, off_grid_only=True)

    assert res_default["off_grid_mode"] is False
    assert res_default["excluded_off_grid"] == []

    assert res_offgrid["off_grid_mode"] is True
    rec_ids = {f["id"] for f in res_offgrid["recommended_fixes"]}
    assert "street_lighting_village" not in rec_ids
    assert "fog_dust_active_studs_and_close_chevrons" not in rec_ids
    excl_ids = {e["id"] for e in res_offgrid["excluded_off_grid"]}
    assert "street_lighting_village" in excl_ids
    assert all(f["off_grid_compatible"] for f in res_offgrid["recommended_fixes"])
