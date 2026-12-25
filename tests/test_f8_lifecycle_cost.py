"""Tests for F8: Life-cycle cost calculation and optional ranking toggle."""

from engine.budget_planner import optimize_budget
from engine.fix_recommender import compute_lifecycle_metrics, load_fixes_config, recommend_fixes
from engine.twin_builder import build_twin


def test_lifecycle_fields_in_fixes_and_default_ranking_unchanged():
    cfg = load_fixes_config()
    for fix in cfg["fixes"]:
        assert float(fix["service_life_years"]) >= 1
        assert "annual_maintenance_pct" in fix
        assert "loss_pct_per_year" in fix

    lc = compute_lifecycle_metrics(100000, 0.2, cfg["fixes"][0])
    assert lc["annualised_cost_inr"] is not None
    assert lc["annualised_cost_inr"] > 0
    assert lc["avoided_fs_per_lakh_per_year"] > 0

    stretch = {
        "road_class": "NH",
        "state": "Telangana",
        "terrain": "plain",
        "length_km": 2.0,
        "is_curve": 1,
        "min_curve_radius_m": 150.0,
        "posted_speed_limit_kmh": 80,
        "street_lit": 0,
        "village_crossing": 1,
        "school_or_market_nearby": 1,
        "crashes_total": 3,
        "night_crashes": 2,
        "risk_prob": 0.45,
    }
    rec = recommend_fixes(stretch, risk_prob=0.45)
    assert "recommended_fixes_by_lifecycle" in rec
    for f in rec["recommended_fixes"]:
        assert "annualised_cost_inr" in f
        assert "avoided_fs_per_lakh_per_year" in f
        assert f["cost_per_protected_year_inr"] == f["annualised_cost_inr"]

    twin = build_twin(
        {"case_id": "C-F8", **stretch},
        {
            "risk_score": 45,
            "risk_prob": 0.45,
            "variant_used": "full",
            "champion_model": "XGBoost",
            "confidence": {"label": "Medium", "level": "medium", "score": 0.7},
            "reasons": {"top_features": [], "top_positive": [], "top_negative": [], "by_group": [], "reason_text": "Test"},
        },
    )
    b_default = optimize_budget([twin], budget_inr=500000, rank_by_lifecycle=False)
    b_lc = optimize_budget([twin], budget_inr=500000, rank_by_lifecycle=True)
    assert b_default["rank_by_lifecycle"] is False
    assert b_lc["rank_by_lifecycle"] is True
    assert b_default["selected_stretches"][0]["annualised_cost_inr"] > 0
    assert b_default["lifecycle_total_annualised_cost_inr"] > 0
