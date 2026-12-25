"""Tests for F4: Stray cattle and wildlife crossing corridor overlay."""

from engine.fix_recommender import recommend_fixes
from engine.safe_speed import compute_safe_speed_profile
from engine.vru_score import evaluate_animal_crossing
from nlp.rule_parser import parse_road_text


def test_animal_crossing_parser_and_overlay():
    parsed = parse_road_text(
        "SH plain 2 km, radius 200 m, limit 70 km/h, unlit, stray cattle crossing corridor."
    )
    fields = parsed["fields"]
    assert fields["animal_crossing_corridor"]["value"] is True
    assert fields["animal_type"]["value"] == "cattle"

    stretch = {
        "road_class": "SH",
        "terrain": "plain",
        "length_km": 2.0,
        "is_curve": 1,
        "min_curve_radius_m": 200.0,
        "posted_speed_limit_kmh": 70,
        "street_lit": 0,
        "animal_crossing_corridor": True,
        "animal_type": "cattle",
        "risk_prob": 0.35,
    }
    overlay = evaluate_animal_crossing(stretch)
    assert overlay["active"] is True
    assert overlay["animal_type"] == "cattle"
    assert overlay["night_advisory_speed_kmh"] == 50

    safe_night = compute_safe_speed_profile(stretch, mode="dry", vehicle="car", night=True)
    assert safe_night["animal_crossing_active"] is True
    assert safe_night["animal_night_advisory_kmh"] == 50

    fixes = recommend_fixes(stretch, risk_prob=0.35)
    assert any(f["id"] == "animal_crossing_pack" for f in fixes["recommended_fixes"])


def test_animal_crossing_inactive_when_unstated():
    stretch = {
        "road_class": "NH",
        "length_km": 2.0,
        "is_curve": 0,
        "posted_speed_limit_kmh": 80,
        "risk_prob": 0.25,
    }
    overlay = evaluate_animal_crossing(stretch)
    assert overlay["active"] is False
    fixes = recommend_fixes(stretch, risk_prob=0.25)
    assert all(f["id"] != "animal_crossing_pack" for f in fixes["recommended_fixes"])
