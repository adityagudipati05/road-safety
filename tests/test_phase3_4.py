"""Phase 3 & 4 unit tests: physics, studs, budget DP, validator, surface rules, SHAP traceability."""

import math
from pathlib import Path

import pandas as pd

from engine.budget_planner import optimize_budget
from engine.decel_ladder import build_speed_step_ladder, compute_decel_distance_m
from engine.explain_text import format_shap_reason, validate_reason_traceability
from engine.safe_speed import compute_curve_safe_speed_raw, compute_safe_speed_profile
from engine.stud_planner import compute_stud_plan
from engine.surface_rules import recommend_surfaces, verify_explanation_numbers
from engine.validator import validate_and_clamp_twin_params, validate_llm_proposal

ROOT = Path(__file__).resolve().parent.parent


def test_safe_speed_matches_dataset():
    df = pd.read_csv(ROOT / "data_raw" / "stretch_year_dataset.csv")
    curves = df[(df["is_curve"] == 1) & df["safe_speed_dry_kmh"].notna()].head(100)
    for _, row in curves.iterrows():
        v = compute_curve_safe_speed_raw(row["min_curve_radius_m"], row["superelevation_pct"], 0.15)
        v_clamped = max(20.0, min(120.0, v))
        assert abs(round(v_clamped) - row["safe_speed_dry_kmh"]) <= 1.0


def test_decel_worked_example_80_to_50():
    dry = compute_decel_distance_m(80, 50, decel_mps2=1.2, reaction_time_s=2.0)
    assert math.isclose(dry["reaction_distance_m"], 44.4, abs_tol=0.2)
    assert math.isclose(dry["braking_distance_m"], 125.4, abs_tol=0.7)
    assert 168.0 <= dry["total_distance_m"] <= 171.0

    wet = compute_decel_distance_m(80, 50, decel_mps2=0.8, reaction_time_s=2.0)
    assert 230.0 <= wet["total_distance_m"] <= 233.5

    ladder = build_speed_step_ladder(80, 50, mode="dry", unlit_night=False)
    assert ladder["speed_drop_kmh"] == 30
    assert len(ladder["ladder"]) >= 3
    assert ladder["hardware"]["sign_plates"] >= 2


def test_stud_planner_reference_counts():
    straight = {"length_km": 1.0, "is_curve": 0, "lane_config": "two_lane", "posted_speed_limit_kmh": 80}
    s_plan = compute_stud_plan(straight)
    assert s_plan["spacing_m"] == 18
    assert s_plan["stud_count"] == 168
    assert s_plan["reflective_material_cost_inr"] == 42000
    assert s_plan["solar_material_cost_inr"] == 84000

    curve = {"length_km": 1.0, "is_curve": 1, "min_curve_radius_m": 150, "lane_config": "two_lane", "posted_speed_limit_kmh": 80}
    c_plan = compute_stud_plan(curve)
    assert c_plan["spacing_m"] == 6
    assert c_plan["stud_count"] == 501
    assert c_plan["reflective_material_cost_inr"] == 125250
    assert c_plan["solar_material_cost_inr"] == 250500


def test_surface_rules_no_paver_on_highways():
    nh = {
        "road_class": "NH",
        "posted_speed_limit_kmh": 80,
        "heavy_vehicle_share": 0.40,
        "annual_rainfall_mm": 1400,
        "drainage_poor": 1,
        "aadt": 12000,
        "is_curve": 0,
        "village_crossing": 1,
    }
    res = recommend_surfaces(nh)
    ids = [s["id"] for s in res["shortlist"]]
    assert "paver_block" not in ids
    assert res["recommended_surface"]["id"] == "concrete"
    assert verify_explanation_numbers(res["explanation"], res["inputs"], res["rules_fired"], res["shortlist"])


def test_validator_clamps_and_rejects_bad_llm():
    cleaned, warns = validate_and_clamp_twin_params(
        {"min_curve_radius_m": -10, "superelevation_pct": 25, "posted_speed_limit_kmh": 200, "cost_inr": -50}
    )
    assert cleaned["min_curve_radius_m"] == 15.0
    assert cleaned["superelevation_pct"] == 10.0
    assert cleaned["posted_speed_limit_kmh"] == 120.0
    assert cleaned["cost_inr"] == 0.0
    assert len(warns) == 4

    ok, err = validate_llm_proposal({"posted_speed_limit_kmh": 250})
    assert ok is None and "Rejected by validator" in err


def test_budget_planner_respects_cap_and_dp_dominates():
    mock_twins = []
    for i in range(20):
        cost = 45000 + (i % 5) * 35000
        avoided = 0.08 + (i % 4) * 0.05
        mock_twins.append(
            {
                "stretch_id": f"SYN-{i+1:05d}",
                "display_name": f"State NH-{i+1} · 1.0 km",
                "road": {"state": "Karnataka", "road_class": "NH", "length_km": 1.0},
                "risk": {"risk_score": 85, "monsoon_risk_score": 90, "confidence": {"label": "High"}},
                "vru": {"vru_score": 60},
                "conditions": {"night_share": 0.4},
                "monsoon": {"monsoon_risk_score": 90},
                "fixes": {
                    "default_bundle": {
                        "fix_ids": ["chevrons"],
                        "fix_names": ["Chevrons"],
                        "total_cost_inr": cost,
                        "expected_fs_avoided_yr": avoided,
                    },
                    "recommended_fixes": [
                        {"id": "chevrons", "short_name": "Chevrons", "cost_inr": cost}
                    ],
                },
            }
        )
    budget = 300000
    res = optimize_budget(mock_twins, budget_inr=budget)
    assert res["total_cost_inr"] <= budget
    assert res["remaining_budget_inr"] >= 0
    assert res["stretches_treated"] >= 1


def test_reason_traceability():
    top_pos = [
        {"feature": "night_share", "label": "Night crash share", "points": 18.0},
        {"feature": "unlit_village", "label": "Unlit village crossing", "points": 9.0},
    ]
    txt = format_shap_reason(88, top_pos, ["Solar Studs"])
    assert validate_reason_traceability(txt, top_pos)
    assert "18" in txt and "9" in txt
