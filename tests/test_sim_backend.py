"""Backend verification gates for Simulation v2 (Steps 1-3)."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from api.main import app
from engine.case_runner import run_case
from engine.decel_ladder import build_speed_step_ladder
from engine.readiness import evaluate_tab_readiness
from engine.safe_speed import compute_safe_speed_matrix, compute_safe_speed_profile
from engine.sim_reference_run import run_reference_simulation
from engine.sim_scenario import build_simulation_spec
from nlp.dialogue import _apply_extracted_to_case, new_empty_case
from nlp.rule_parser import parse_road_text

ROOT = Path(__file__).resolve().parent.parent


def test_safe_speed_matrix_and_canonical_ladder_distances():
    lad_dry = build_speed_step_ladder(80, 50, mode="dry", unlit_night=False, vehicle="car")
    lad_wet = build_speed_step_ladder(80, 50, mode="monsoon", unlit_night=False, vehicle="car")
    assert round(lad_dry["safe_transition_zone_m"]) == 169 or round(lad_dry["safe_transition_zone_m"]) == 170
    assert round(lad_wet["safe_transition_zone_m"]) == 232

    stretch = {
        "posted_speed_limit_kmh": 80,
        "min_curve_radius_m": 150,
        "is_curve": 1,
        "superelevation_pct": 4,
    }
    matrix = compute_safe_speed_matrix(stretch)
    assert set(matrix.keys()) == {"car", "truck", "two_wheeler", "tractor"}
    prof_car_wet_night = compute_safe_speed_profile(stretch, mode="monsoon", vehicle="car", night=True)
    assert matrix["car"]["wet_night"] == prof_car_wet_night["recommended_safe_speed_kmh"]
    assert matrix["truck"]["dry_day"] <= matrix["car"]["dry_day"]


def test_sim_spec_single_source_defects_and_reference_parity():
    txt = (
        "SH rolling terrain near Ratnagiri, Maharashtra. 2 km, two-lane 7 m. "
        "Curve radius 130 m, 5% superelevation. Annual rainfall 2000 mm, poor drainage, "
        "6 potholes per km. Speed limit 70 km/h. 1 crash last year."
    )
    parsed = parse_road_text(txt)
    case = _apply_extracted_to_case(new_empty_case("en"), parsed)
    res = run_case(case)
    spec = build_simulation_spec(res["case"], res, {"vehicle": "truck", "hour": 22, "weather": "rain"})

    # Single-source parity: spec curve safe_speed equals engine profile
    curve_secs = [s for s in spec["sections"] if s["type"] == "curve"]
    assert len(curve_secs) >= 1
    csec = curve_secs[0]
    eng_prof = compute_safe_speed_profile(
        {"posted_speed_limit_kmh": 70, "min_curve_radius_m": 130, "is_curve": 1, "superelevation_pct": 5, "max_gradient_pct": 1.5, "village_crossing": 0},
        mode="monsoon",
        vehicle="truck",
        night=True,
    )
    assert csec["safe_speed"]["truck"]["wet_night"] == eng_prof["recommended_safe_speed_kmh"]

    # Defect density parity: 6/km * 2 km = 12 potholes deterministically seeded
    assert spec["defects"]["pothole_count"] == 12
    assert len(spec["defects"]["potholes"]) == 12
    assert spec["defects"]["placement_tag"] == "Illustrative"
    assert spec["case_radius_m"] == 130.0

    # Reference run determinism
    r1 = run_reference_simulation(spec)
    r2 = run_reference_simulation(spec)
    assert r1["summary"] == r2["summary"]
    assert r1["summary"]["distance_m"] == 2000
    assert r1["summary"]["pct_time_over_safe_speed"] > 0


def test_unknown_radius_spec_and_api_gating():
    empty = new_empty_case("en")
    rd = evaluate_tab_readiness(empty)
    assert rd["simulation"]["status"] == "locked"

    with TestClient(app) as client:
        c = client.post("/api/case", json={"fields": {"road_class": "NH"}}).json()
        cid = c["case_id"]
        locked_resp = client.get(f"/api/case/{cid}/simulation")
        assert locked_resp.status_code == 423

        # Score straight road without curve radius (all straight)
        chat_resp = client.post(
            "/api/chat",
            json={
                "message": "NH two-lane 7 m straight road, 2 km, plain terrain, limit 80 km/h, no street lights, 1 crash last year.",
                "use_llm": False,
            },
        ).json()
        scid = chat_resp["active_case_id"]
        sim_resp = client.get(f"/api/case/{scid}/simulation?vehicle=car&hour=22&weather=clear")
        assert sim_resp.status_code == 200
        body = sim_resp.json()
        assert body["case_radius_m"] is None
        assert not any(s["type"] == "curve" for s in body["sections"])
        assert body["reference_run"]["summary"]["distance_m"] == 2000


def test_proposed_run_differs_from_current_on_night_car_curve():
    txt = (
        "NH two-lane 7 m near Karimnagar, Telangana. 1.5 km, plain terrain. "
        "Curve radius 150 m, 4% superelevation. No street lights. Speed limit 80 km/h. 1 crash last year."
    )
    parsed = parse_road_text(txt)
    case = _apply_extracted_to_case(new_empty_case("en"), parsed)
    res = run_case(case)
    fixes = [fx["id"] for fx in res["twin"]["fixes"]["recommended_fixes"]]
    assert fixes, "Expected recommender fixes on unlit sharp bend"

    spec = build_simulation_spec(
        res["case"],
        res,
        {"vehicle": "car", "hour": 22, "weather": "clear", "proposed_fixes": fixes},
    )
    cur = spec["reference_current"]["summary"]
    prop = spec["reference_proposed"]["summary"]
    assert spec["active_proposed_names"]
    assert (
        prop["pct_time_over_safe_speed"] != cur["pct_time_over_safe_speed"]
        or prop["min_stopping_margin_m"] != cur["min_stopping_margin_m"]
        or prop["hard_brake_count"] != cur["hard_brake_count"]
    )
    assert prop["min_stopping_margin_m"] > cur["min_stopping_margin_m"]
    assert prop["hard_brake_count"] <= cur["hard_brake_count"]
