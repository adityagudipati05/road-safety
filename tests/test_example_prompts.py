"""Regression tests for the 10 ready-made road-safety prompts (offline parser & variant routing)."""
from __future__ import annotations

import pytest

from engine.case_runner import route_variant
from nlp.rule_parser import parse_road_text


PROMPTS = [
    (
        1,
        "SH hilly ghat section near Bhadrachalam, Telangana. 1.5 km, single lane 3.75 m. Curve radius 70 m, 4% superelevation, max gradient 5%. No street lights. Speed limit 50 km/h. Lots of trucks. 1 crash last year.",
        {
            "road_class": "SH",
            "state": "Telangana",
            "length_km": 1.5,
            "terrain": "hilly",
            "lane_config": "single",
            "carriageway_width_m": 3.75,
            "min_curve_radius_m": 70.0,
            "superelevation_pct": 4.0,
            "max_gradient_pct": 5.0,
            "street_lit": 0,
            "posted_speed_limit_kmh": 50.0,
            "crashes_total": 1,
        },
        {"heavy_vehicle_share": "lots of trucks"},
        {},
        "counts",
    ),
    (
        2,
        "NH two-lane 7 m near Karimnagar, Telangana. 1.5 km, plain terrain. Curve radius 180 m, 3% superelevation. Village crossing with a school. Speed limit 80 km/h, v85 speed 90 km/h. 40% two wheelers. No street lights. 1 crash last year.",
        {
            "road_class": "NH",
            "state": "Telangana",
            "length_km": 1.5,
            "terrain": "plain",
            "lane_config": "two_lane",
            "carriageway_width_m": 7.0,
            "min_curve_radius_m": 180.0,
            "superelevation_pct": 3.0,
            "village_crossing": 1,
            "school_or_market_nearby": 1,
            "posted_speed_limit_kmh": 80.0,
            "v85_speed_kmh": 90.0,
            "two_wheeler_share": 0.40,
            "street_lit": 0,
            "crashes_total": 1,
        },
        {},
        {},
        "counts",
    ),
    (
        3,
        "SH rolling terrain near Ratnagiri, Maharashtra. 2 km, two-lane 7 m. Curve radius 130 m, 5% superelevation. Annual rainfall 2000 mm, poor drainage, 6 potholes per km. Speed limit 70 km/h. 1 crash last year.",
        {
            "road_class": "SH",
            "state": "Maharashtra",
            "length_km": 2.0,
            "terrain": "rolling",
            "lane_config": "two_lane",
            "carriageway_width_m": 7.0,
            "min_curve_radius_m": 130.0,
            "superelevation_pct": 5.0,
            "annual_rainfall_mm": 2000.0,
            "drainage_poor": 1,
            "potholes_per_km": 6,
            "posted_speed_limit_kmh": 70.0,
            "crashes_total": 1,
        },
        {},
        {},
        "counts",
    ),
    (
        4,
        "NH four-lane divided near Agra, Uttar Pradesh. 1.5 km, plain terrain. Curve radius 250 m, 3% superelevation. Fog and dust corridor. No street lights. Speed limit 100 km/h. AADT 25000. Lots of trucks. 1 crash last year.",
        {
            "road_class": "NH",
            "state": "Uttar Pradesh",
            "length_km": 1.5,
            "terrain": "plain",
            "lane_config": "four_lane_divided",
            "min_curve_radius_m": 250.0,
            "superelevation_pct": 3.0,
            "fog_dust_corridor": 1,
            "street_lit": 0,
            "posted_speed_limit_kmh": 100.0,
            "aadt": 25000,
            "crashes_total": 1,
        },
        {"heavy_vehicle_share": "lots of trucks"},
        {},
        "counts",
    ),
    (
        5,
        "DR rural road near Nizamabad, Telangana. 1.5 km, intermediate lane 5.5 m, plain terrain. Sharp bend, radius 90 m. Village crossing. No street lights, no chevrons, no studs, no rumble strips, no speed signs. Speed limit 50 km/h. Lots of tractors. 1 crash last year.",
        {
            "road_class": "DR",
            "state": "Telangana",
            "length_km": 1.5,
            "terrain": "plain",
            "lane_config": "intermediate",
            "carriageway_width_m": 5.5,
            "min_curve_radius_m": 90.0,
            "village_crossing": 1,
            "street_lit": 0,
            "has_chevrons": 0,
            "has_solar_studs": 0,
            "has_rumble_strips": 0,
            "has_speed_signs": 0,
            "posted_speed_limit_kmh": 50.0,
            "crashes_total": 1,
        },
        {"slow_vehicle_share": "tractors"},
        {},
        "counts",
    ),
    (
        6,
        "NH two-lane 7 m near Warangal, Telangana. 1.5 km, plain terrain. Curve radius 100 m, 5% superelevation. Village crossing. Has chevrons, rumble strips and speed signs. No street lights. Speed limit 80 km/h.",
        {
            "road_class": "NH",
            "state": "Telangana",
            "length_km": 1.5,
            "terrain": "plain",
            "lane_config": "two_lane",
            "carriageway_width_m": 7.0,
            "min_curve_radius_m": 100.0,
            "superelevation_pct": 5.0,
            "village_crossing": 1,
            "has_chevrons": 1,
            "has_rumble_strips": 1,
            "has_speed_signs": 1,
            "street_lit": 0,
            "posted_speed_limit_kmh": 80.0,
        },
        {},
        {},
        "struct",
    ),
    (
        7,
        "SH hilly road near Shimla, Himachal Pradesh. 1.5 km, intermediate lane 5.5 m. Curve radius 60 m, 6% superelevation, max gradient 6%. Annual rainfall 1500 mm. No street lights. Speed limit 40 km/h. Lots of trucks. 1 crash last year.",
        {
            "road_class": "SH",
            "state": "Himachal Pradesh",
            "length_km": 1.5,
            "terrain": "hilly",
            "lane_config": "intermediate",
            "carriageway_width_m": 5.5,
            "min_curve_radius_m": 60.0,
            "superelevation_pct": 6.0,
            "max_gradient_pct": 6.0,
            "annual_rainfall_mm": 1500.0,
            "street_lit": 0,
            "posted_speed_limit_kmh": 40.0,
            "crashes_total": 1,
        },
        {"heavy_vehicle_share": "lots of trucks"},
        {},
        "counts",
    ),
    (
        8,
        "DR near Adilabad, Telangana. 1.5 km, single lane 3.75 m, hilly terrain. Curve radius 80 m. 10 potholes per km. No street lights. Village crossing. Speed limit 50 km/h. 1 crash last year. What if I add street lights, chevrons, solar studs and speed signs, and cut the limit to 40?",
        {
            "road_class": "DR",
            "state": "Telangana",
            "length_km": 1.5,
            "terrain": "hilly",
            "lane_config": "single",
            "carriageway_width_m": 3.75,
            "min_curve_radius_m": 80.0,
            "potholes_per_km": 10,
            "street_lit": 0,
            "village_crossing": 1,
            "posted_speed_limit_kmh": 50.0,
            "crashes_total": 1,
        },
        {},
        {
            "street_lit": 1,
            "has_chevrons": 1,
            "has_solar_studs": 1,
            "has_speed_signs": 1,
            "posted_speed_limit_kmh": 40.0,
        },
        "counts",
    ),
    (
        9,
        "SH rolling terrain near Mahabubnagar, Telangana. 2 km, two-lane 7 m. Curve radius 110 m, 3% superelevation. Village crossing with a market. No street lights. 4 potholes per km. Speed limit 70 km/h, v85 speed 80 km/h. 40% two wheelers. 1 crash last year. Budget is 5 lakh rupees.",
        {
            "road_class": "SH",
            "state": "Telangana",
            "length_km": 2.0,
            "terrain": "rolling",
            "lane_config": "two_lane",
            "carriageway_width_m": 7.0,
            "min_curve_radius_m": 110.0,
            "superelevation_pct": 3.0,
            "village_crossing": 1,
            "school_or_market_nearby": 1,
            "street_lit": 0,
            "potholes_per_km": 4,
            "posted_speed_limit_kmh": 70.0,
            "v85_speed_kmh": 80.0,
            "two_wheeler_share": 0.40,
            "crashes_total": 1,
            "budget_inr": 500000,
        },
        {},
        {},
        "counts",
    ),
    (
        10,
        "NH two-lane 7 m near Nagpur, Maharashtra. 1.5 km, rolling terrain. Curve radius 140 m, 4% superelevation. Village crossing with a school. Speed limit 80 km/h, v85 speed 95 km/h. Camera enforcement. No street lights. Annual rainfall 1100 mm. 1 crash last year. Evaluate at night in rain for a truck.",
        {
            "road_class": "NH",
            "state": "Maharashtra",
            "length_km": 1.5,
            "terrain": "rolling",
            "lane_config": "two_lane",
            "carriageway_width_m": 7.0,
            "min_curve_radius_m": 140.0,
            "superelevation_pct": 4.0,
            "village_crossing": 1,
            "school_or_market_nearby": 1,
            "posted_speed_limit_kmh": 80.0,
            "v85_speed_kmh": 95.0,
            "enforcement_type": "camera",
            "street_lit": 0,
            "annual_rainfall_mm": 1100.0,
            "crashes_total": 1,
            "eval_light": "night",
            "eval_weather": "rain",
            "eval_primary_vehicle": "truck",
        },
        {},
        {},
        "counts",
    ),
    (
        11,
        "SH off-grid corridor near Suryapet, Telangana. 2.5 km, plain terrain, two-lane 7 m. Curve radius 160 m, 4% superelevation. Stray cattle crossing corridor. 2 informal bus stops right on the curve. No street lights. Speed limit 70 km/h. 2 crashes last year.",
        {
            "road_class": "SH",
            "state": "Telangana",
            "length_km": 2.5,
            "terrain": "plain",
            "lane_config": "two_lane",
            "min_curve_radius_m": 160.0,
            "superelevation_pct": 4.0,
            "off_grid_mode": True,
            "animal_crossing_corridor": True,
            "animal_type": "cattle",
            "informal_bus_stop_in_lane": True,
            "bus_stop_on_curve_or_crest": True,
            "bus_stop_count": 2,
            "street_lit": 0,
            "posted_speed_limit_kmh": 70.0,
            "crashes_total": 2,
        },
        {},
        {},
        "counts",
    ),
    (
        12,
        "DR corridor near Khammam, Telangana. 2 km, intermediate lane 5.5 m, plain terrain. Curve radius 120 m, 3% superelevation. Village crossing. 45% two wheelers. Loose gravel near junctions and agricultural turn-offs. No street lights. Speed limit 60 km/h. 1 crash last year.",
        {
            "road_class": "DR",
            "state": "Telangana",
            "length_km": 2.0,
            "lane_config": "intermediate",
            "terrain": "plain",
            "min_curve_radius_m": 120.0,
            "village_crossing": 1,
            "two_wheeler_share": 0.45,
            "loose_gravel_or_mud_near_junction": True,
            "agricultural_turnoffs": True,
            "street_lit": 0,
            "posted_speed_limit_kmh": 60.0,
            "crashes_total": 1,
        },
        {},
        {},
        "counts",
    ),
    (
        13,
        "DR rural road near Kurnool, Andhra Pradesh. 3.5 km, single lane 3.75 m, rolling terrain. Curve radius 110 m. 3 villages along stretch. 18% tractors. No street lights. Speed limit 50 km/h. 4 crashes last year, 2 at night.",
        {
            "road_class": "DR",
            "state": "Andhra Pradesh",
            "length_km": 3.5,
            "lane_config": "single",
            "terrain": "rolling",
            "min_curve_radius_m": 110.0,
            "village_count": 3,
            "slow_vehicle_share": 0.18,
            "street_lit": 0,
            "posted_speed_limit_kmh": 50.0,
            "crashes_total": 4,
            "night_crashes": 2,
        },
        {},
        {},
        "full",
    ),
]


@pytest.mark.parametrize("idx,text,expected_fields,expected_hints,expected_whatif,expected_route", PROMPTS)
def test_example_prompt_extraction(idx, text, expected_fields, expected_hints, expected_whatif, expected_route):
    parsed = parse_road_text(text)
    fields = parsed["fields"]
    hints = parsed["hints"]
    whatif = parsed["whatif_edits"]

    for k, exp_v in expected_fields.items():
        assert k in fields, f"Prompt #{idx}: missing field {k}; parsed={list(fields.keys())}"
        got = fields[k]["value"]
        if isinstance(exp_v, float):
            assert got == pytest.approx(exp_v, rel=1e-4), f"Prompt #{idx} field {k}: got {got}, expected {exp_v}"
        else:
            assert got == exp_v, f"Prompt #{idx} field {k}: got {got}, expected {exp_v}"

    for hk, hv_sub in expected_hints.items():
        assert hk in hints, f"Prompt #{idx}: missing hint {hk}"
        assert hv_sub in hints[hk].lower()

    if idx == 6:
        assert "crashes_total" not in fields
        assert "fatal_crashes" not in fields

    if expected_whatif:
        for wk, wv in expected_whatif.items():
            assert wk in whatif, f"Prompt #{idx}: missing whatif_edits[{wk}]"
            assert whatif[wk]["value"] == wv
        # Base road geometry/history must never leak into whatif_edits
        assert "min_curve_radius_m" not in whatif
        assert "potholes_per_km" not in whatif
        assert "crashes_total" not in whatif
    else:
        assert not whatif, f"Prompt #{idx}: unexpected whatif_edits={whatif}"

    assert route_variant(fields) == expected_route


def test_mostly_at_night_does_not_trigger_eval_light():
    parsed = parse_road_text(
        "NH near Nalgonda, 4 km, two-lane 7 m, radius 150 m, limit 80 km/h, last year 3 crashes, 1 fatal, mostly at night."
    )
    assert "eval_light" not in parsed["fields"]
    assert parsed["hints"].get("night_crashes") == "mostly at night"
    assert parsed["fields"]["crashes_total"]["value"] == 3
    assert parsed["fields"]["fatal_crashes"]["value"] == 1
