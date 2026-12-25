"""Tests for F6: Two-wheeler skid and loose gravel/agricultural turn-off alert."""

from engine.fix_recommender import recommend_fixes
from engine.safe_speed import compute_safe_speed_profile
from engine.vru_score import evaluate_gravel_skid
from nlp.rule_parser import parse_road_text


def test_two_wheeler_gravel_triggered_only_with_high_share():
    parsed = parse_road_text(
        "SH 2 km, curve radius 140 m, limit 60, 45% two wheelers, loose gravel near junctions and agricultural turn-offs."
    )
    f = parsed["fields"]
    assert f["loose_gravel_or_mud_near_junction"]["value"] is True
    assert f["agricultural_turnoffs"]["value"] is True
    assert f["two_wheeler_share"]["value"] == 0.45

    base_stretch = {
        "road_class": "SH",
        "length_km": 2.0,
        "is_curve": 1,
        "min_curve_radius_m": 140.0,
        "posted_speed_limit_kmh": 60,
        "two_wheeler_share": 0.45,
        "risk_prob": 0.35,
    }
    gravel_stretch = {**base_stretch, "loose_gravel_or_mud_near_junction": True, "agricultural_turnoffs": True}

    car_norm = compute_safe_speed_profile(base_stretch, mode="dry", vehicle="car", night=False)
    car_gravel = compute_safe_speed_profile(gravel_stretch, mode="dry", vehicle="car", night=False)
    assert car_norm["curve_safe_speed_kmh"] == car_gravel["curve_safe_speed_kmh"]

    tw_norm = compute_safe_speed_profile(base_stretch, mode="dry", vehicle="two_wheeler", night=False)
    tw_gravel = compute_safe_speed_profile(gravel_stretch, mode="dry", vehicle="two_wheeler", night=False)
    assert tw_gravel["gravel_two_wheeler_active"] is True
    assert tw_gravel["curve_safe_speed_kmh"] < tw_norm["curve_safe_speed_kmh"]

    alert = evaluate_gravel_skid(gravel_stretch)
    assert alert["active"] is True
    fixes = recommend_fixes(gravel_stretch, risk_prob=0.35)
    assert any(x["id"] == "gravel_apron_and_sweeping" for x in fixes["recommended_fixes"])


def test_gravel_below_threshold_or_missing_share_not_flagged():
    low_tw = {
        "is_curve": 1,
        "min_curve_radius_m": 140.0,
        "posted_speed_limit_kmh": 60,
        "two_wheeler_share": 0.10,
        "loose_gravel_or_mud_near_junction": True,
        "risk_prob": 0.3,
    }
    res_low = evaluate_gravel_skid(low_tw)
    assert res_low["active"] is False
    assert res_low["status"] == "below_threshold"

    missing_tw = {
        "is_curve": 1,
        "min_curve_radius_m": 140.0,
        "posted_speed_limit_kmh": 60,
        "loose_gravel_or_mud_near_junction": True,
        "risk_prob": 0.3,
    }
    res_miss = evaluate_gravel_skid(missing_tw)
    assert res_miss["active"] is False
    assert res_miss["status"] == "needs_input"
