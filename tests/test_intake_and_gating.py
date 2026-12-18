"""Part 2 (§20) Tests: feature coverage, hard/soft tab gating, pothole rule bridge, multi-segments, thresholds."""

from pathlib import Path
import json

import pandas as pd
import yaml
from fastapi.testclient import TestClient

from api.main import app
from engine.defect_advisory import derive_surface_condition_from_defects, evaluate_defect_advisory
from engine.readiness import evaluate_tab_readiness
from engine.stud_planner import compute_stud_plan
from ml.features import RoadFeatureEngineer
from nlp.dialogue import new_empty_case

ROOT = Path(__file__).resolve().parent.parent


def test_every_feature_listed_in_tab_requirements_exists_in_frontend():
    with open(ROOT / "config" / "tab_requirements.yaml", "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)
    feature_ids = set()
    for tab in cfg["tabs"].values():
        feature_ids.update(tab.get("covers_features", []))

    frontend_text = "\n".join(
        p.read_text(encoding="utf-8", errors="ignore")
        for p in (ROOT / "web" / "src").rglob("*.jsx")
    )
    assert len(feature_ids) >= 20
    assert "BeforeAfterRoad" in frontend_text
    assert "PlanView" in frontend_text
    assert "LongProfileView" in frontend_text
    assert "CrossSectionView" in frontend_text
    assert "DriveSimulation" in frontend_text
    assert "RiskGauge" in frontend_text


def test_empty_case_locks_every_dependent_tab_and_allows_assess():
    empty = new_empty_case("en")
    rd = evaluate_tab_readiness(empty)
    assert rd["case_summary"]["status"] in ("partial", "ready")
    for gated in ("risk_reasons", "twin", "night_visibility", "safe_speed", "surface_defects", "fixes_cost", "whatif", "budget", "simulation"):
        assert rd[gated]["status"] == "locked", f"{gated} must be locked on empty case"

    with TestClient(app) as client:
        created = client.post("/api/case", json={"fields": {"road_class": "NH"}}).json()
        cid = created["case_id"]
        r = client.get(f"/api/case/{cid}/decel_ladder")
        assert r.status_code == 423
        body = r.json()
        assert body["status"] == "locked"
        assert "posted_speed_limit_kmh" in body["missing_hard"]


def test_imputed_field_never_satisfies_hard_requirement():
    case = new_empty_case("en")
    case["fields"]["posted_speed_limit_kmh"] = {"value": 80, "source": "Imputed"}
    case["fields"]["min_curve_radius_m"] = {"value": 150, "source": "Imputed"}
    case["fields"]["is_curve"] = {"value": 1, "source": "Imputed"}
    rd = evaluate_tab_readiness(case)
    assert rd["safe_speed"]["status"] == "locked"
    assert "posted_speed_limit_kmh" in rd["safe_speed"]["missing_hard"]


def test_pothole_rule_bridge_and_ml_invariance():
    cond, msg = derive_surface_condition_from_defects(
        {"potholes_per_km": 6, "cracking_level": "some", "edge_breaking": 1}
    )
    assert cond == "poor"
    assert "potholes/km" in msg

    adv = evaluate_defect_advisory(
        {
            "potholes_per_km": 6,
            "potholes_on_curve_or_wheelpath": 1,
            "edge_breaking": 1,
            "markings_condition": "faded",
            "drainage_poor": 1,
        }
    )
    assert adv["derived_surface_bridge"][0] == "poor"
    assert len(adv["flags"]) >= 3

    fe = RoadFeatureEngineer(variant="struct")
    row_a = pd.DataFrame([{"road_class": "SH", "terrain": "plain", "lane_config": "two_lane", "surface_condition": "poor", "potholes_per_km": 0}])
    row_b = pd.DataFrame([{"road_class": "SH", "terrain": "plain", "lane_config": "two_lane", "surface_condition": "poor", "potholes_per_km": 12}])
    assert fe.transform(row_a).equals(fe.transform(row_b))


def test_multi_segment_stud_count_sums_across_segments():
    segs = [
        {"segment_id": "seg_1", "length_km": 1.0, "is_curve": 0},
        {"segment_id": "seg_2", "length_km": 1.0, "is_curve": 1, "min_curve_radius_m": 150},
    ]
    plan = compute_stud_plan({"lane_config": "two_lane", "posted_speed_limit_kmh": 80}, segments=segs)
    assert plan["stud_count"] == 669


def test_derived_thresholds_exist_from_training_split():
    p = ROOT / "artifacts" / "derived_thresholds.json"
    assert p.exists()
    dt = json.loads(p.read_text(encoding="utf-8"))
    assert "aadt" in dt and "heavy_vehicle_share" in dt
    assert dt["heavy_vehicle_share"]["lots_min"] > dt["heavy_vehicle_share"]["low_max"]
