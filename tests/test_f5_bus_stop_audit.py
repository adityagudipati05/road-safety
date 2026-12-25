"""Tests for F5: Informal bus stop and safe pull-off audit."""

from engine.fix_recommender import recommend_fixes
from engine.vru_score import evaluate_bus_stop_audit
from nlp.rule_parser import parse_road_text


def test_bus_stop_high_severity_on_curve():
    parsed = parse_road_text(
        "NH 2 km near Nalgonda, 2 informal bus stops right on the curve, limit 80, radius 150 m."
    )
    f = parsed["fields"]
    assert f["informal_bus_stop_in_lane"]["value"] is True
    assert f["bus_stop_on_curve_or_crest"]["value"] is True
    assert f["bus_stop_count"]["value"] == 2

    stretch = {
        "road_class": "NH",
        "length_km": 2.0,
        "is_curve": 1,
        "min_curve_radius_m": 150.0,
        "posted_speed_limit_kmh": 80,
        "informal_bus_stop_in_lane": True,
        "bus_stop_on_curve_or_crest": True,
        "bus_stop_count": 2,
        "risk_prob": 0.4,
    }
    audit = evaluate_bus_stop_audit(stretch)
    assert audit["active"] is True
    assert audit["severity"] == "High"
    assert audit["bus_stop_count"] == 2

    fixes = recommend_fixes(stretch, risk_prob=0.4)
    bus_fix = next(x for x in fixes["recommended_fixes"] if x["id"] == "bus_stop_safety_pack")
    assert bus_fix["cost_status"] == "ok"
    assert bus_fix["cost_inr"] == 2 * bus_fix["unit_cost_inr"]


def test_bus_stop_medium_severity_and_needs_input_without_count():
    stretch = {
        "road_class": "SH",
        "length_km": 1.5,
        "is_curve": 0,
        "blind_crest": 0,
        "posted_speed_limit_kmh": 60,
        "informal_bus_stop_in_lane": True,
        "risk_prob": 0.3,
    }
    audit = evaluate_bus_stop_audit(stretch)
    assert audit["severity"] == "Medium"
    assert audit["needs_count_input"] is True

    fixes = recommend_fixes(stretch, risk_prob=0.3)
    bus_fix = next(x for x in fixes["recommended_fixes"] if x["id"] == "bus_stop_safety_pack")
    assert bus_fix["cost_status"] == "needs_input"
    assert bus_fix["cost_inr"] is None
