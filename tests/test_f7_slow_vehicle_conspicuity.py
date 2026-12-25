"""Tests for F7: Slow-vehicle conspicuity kit (vehicle-side fix)."""

from engine.budget_planner import optimize_budget
from engine.fix_recommender import recommend_fixes
from engine.twin_builder import build_twin
from nlp.rule_parser import parse_road_text


def _sample_score(prob=0.45):
    return {
        "risk_score": int(round(prob * 100)),
        "risk_prob": prob,
        "variant_used": "full",
        "champion_model": "XGBoost",
        "confidence": {"label": "Medium", "level": "medium", "score": 0.7},
        "reasons": {"top_features": [], "top_positive": [], "top_negative": [], "by_group": [], "reason_text": "Test"},
    }


def test_slow_vehicle_conspicuity_with_and_without_village_count():
    parsed = parse_road_text(
        "DR plain 3 km, 2 villages, 18% tractors, limit 60, unlit, 4 crashes last year, 2 at night."
    )
    assert parsed["fields"]["village_count"]["value"] == 2
    assert parsed["fields"]["slow_vehicle_share"]["value"] == 0.18

    raw_with_villages = {
        "case_id": "C-F7-1",
        "road_class": "DR",
        "state": "Telangana",
        "terrain": "plain",
        "length_km": 3.0,
        "is_curve": 0,
        "posted_speed_limit_kmh": 60,
        "slow_vehicle_share": 0.18,
        "crashes_total": 4,
        "night_crashes": 2,
        "village_count": 2,
        "risk_prob": 0.45,
    }
    twin_with = build_twin(raw_with_villages, _sample_score())
    vs = twin_with["fixes"]["vehicle_side_fixes"]
    assert len(vs) == 1
    assert vs[0]["id"] == "slow_vehicle_conspicuity_drive"
    assert vs[0]["cost_status"] == "ok"
    assert vs[0]["cost_inr"] == 2 * vs[0]["unit_cost_inr"]
    assert "vehicle-side fix, not road asphalt" in vs[0]["vehicle_side_label"]
    assert "slow_vehicle_conspicuity_drive" not in twin_with["fixes"]["default_bundle"]["fix_ids"]

    budget_res = optimize_budget([twin_with], budget_inr=500000)
    assert len(budget_res["vehicle_side_items"]) == 1
    assert budget_res["vehicle_side_items"][0]["label"] == "vehicle-side fix, not road asphalt"

    raw_missing_villages = {k: v for k, v in raw_with_villages.items() if k != "village_count"}
    fixes_missing = recommend_fixes(raw_missing_villages, risk_prob=0.45)
    vs_missing = fixes_missing["vehicle_side_fixes"]
    assert len(vs_missing) == 1
    assert vs_missing[0]["cost_status"] == "needs_input"
    assert vs_missing[0]["cost_inr"] is None
    assert vs_missing[0]["needs_input_field"] == "village_count"
