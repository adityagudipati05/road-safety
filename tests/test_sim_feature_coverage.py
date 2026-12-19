"""Feature coverage, single-source, scenario, defect-density, and no-mock tests for Simulation v2 (§12.1)."""

from __future__ import annotations

import json
from pathlib import Path
import re

import yaml

from engine.case_runner import run_case
from engine.decel_ladder import build_speed_step_ladder
from engine.safe_speed import compute_safe_speed_profile
from engine.sim_reference_run import run_reference_simulation
from engine.sim_scenario import build_simulation_spec
from nlp.dialogue import _apply_extracted_to_case, new_empty_case
from nlp.rule_parser import parse_road_text

ROOT = Path(__file__).resolve().parent.parent


def _resolve_dot(obj, path: str):
    cur = obj
    for part in path.split("."):
        if isinstance(cur, list):
            cur = cur[int(part)]
        elif isinstance(cur, dict):
            cur = cur.get(part)
        else:
            return None
    return cur


def test_sim_feature_coverage_matrix_and_frontend_testids():
    cfg = yaml.safe_load((ROOT / "config" / "sim_feature_matrix.yaml").read_text(encoding="utf-8"))
    features = cfg["features"]
    assert len(features) == 28

    sim_text = "\n".join(
        p.read_text(encoding="utf-8", errors="ignore")
        for p in (ROOT / "web" / "src" / "sim").rglob("*.jsx")
    )

    # Rich test prompt covering curves, village, potholes, camera, v85, rainfall, night+rain+truck
    txt = (
        "NH two-lane 7 m near Nagpur, Maharashtra. 1.5 km, rolling terrain. Curve radius 140 m, 4% superelevation, "
        "max gradient 6%, blind crest. Village crossing with a school. 6 potholes per km, poor drainage. "
        "Speed limit 80 km/h, v85 speed 95 km/h. Camera enforcement. No street lights. Annual rainfall 1100 mm. "
        "Budget is 5 lakh rupees. 1 crash last year. Evaluate at night in rain for a truck."
    )
    parsed = parse_road_text(txt)
    case = _apply_extracted_to_case(new_empty_case("en"), parsed)
    res = run_case(case)
    spec = build_simulation_spec(res["case"], res)

    for feat in features:
        fid = feat["id"]
        tid = feat["testid"]
        assert tid in sim_text, f"{fid}: missing data-testid='{tid}' in web/src/sim/*.jsx"
        val = _resolve_dot(spec, feat["spec_path"]) if feat["spec_path"] not in ("controls",) else spec["scenario"]
        assert val is not None, f"{fid}: spec path '{feat['spec_path']}' returned None"


def test_no_hardcoded_world_constants_in_sim_jsx():
    sim_dir = ROOT / "web" / "src" / "sim"
    for path in sim_dir.rglob("*.js*"):
        text = path.read_text(encoding="utf-8", errors="ignore")
        assert "Demo values" not in text
        assert not re.search(r"const\s+L\s*=\s*600\b", text), f"{path.name}: hardcoded L=600"
        assert not re.search(r"safeSpeedAt\s*\(", text), f"{path.name}: duplicated safeSpeedAt formula"
        assert not re.search(r"\b110\s*,\s*['\"]Curve", text), f"{path.name}: hardcoded 110m sign literal"
        assert not re.search(r"\b430\s*,\s*['\"]Village", text), f"{path.name}: hardcoded 430m sign literal"


def test_scenario_switches_and_fix_toggle_effects():
    txt = (
        "NH two-lane 7 m near Karimnagar, Telangana. 2 km, plain terrain. Curve radius 180 m, 3% superelevation. "
        "Village crossing with a school. Has chevrons. No street lights. Speed limit 80 km/h. 1 crash last year."
    )
    parsed = parse_road_text(txt)
    case = _apply_extracted_to_case(new_empty_case("en"), parsed)
    res = run_case(case)

    spec_dry_car = build_simulation_spec(res["case"], res, {"vehicle": "car", "hour": 11, "weather": "clear", "season": "dry"})
    spec_wet_truck = build_simulation_spec(res["case"], res, {"vehicle": "truck", "hour": 22, "weather": "rain", "season": "monsoon"})

    assert spec_wet_truck["ladders"][0]["distance_m"]["wet"] > spec_dry_car["ladders"][0]["distance_m"]["dry"]
    assert "has_chevrons" in spec_dry_car["furniture"]["installed"]
    assert not any(fx["id"] == "chevrons" for fx in spec_dry_car["furniture"]["proposed"])

    # Verify single-source parity with engine safe_speed & decel_ladder
    c_curve = next(s for s in spec_dry_car["sections"] if s["type"] == "curve")
    eng_prof = compute_safe_speed_profile(
        {"posted_speed_limit_kmh": 80, "min_curve_radius_m": 180, "is_curve": 1, "superelevation_pct": 3, "village_crossing": 0},
        mode="monsoon",
        vehicle="truck",
        night=True,
    )
    assert c_curve["safe_speed"]["truck"]["wet_night"] == eng_prof["recommended_safe_speed_kmh"]

    # Local overrides village window reflected dynamically in spec
    ov_path = ROOT / "config" / "local_overrides.json"
    orig_ov = ov_path.read_text(encoding="utf-8") if ov_path.exists() else None
    try:
        ov_path.write_text(
            json.dumps({"village_peak_windows": [{"label": "Custom Peak", "start_hour": 14, "end_hour": 15, "suggested_speed_kmh": 30}], "notes": ""}),
            encoding="utf-8",
        )
        spec_peak = build_simulation_spec(res["case"], res, {"hour": 14})
        assert any(w["in_peak"] and w["suggested_speed_kmh"] == 30 for w in spec_peak["road_users"]["village_windows"])
    finally:
        if orig_ov is not None:
            ov_path.write_text(orig_ov, encoding="utf-8")
        elif ov_path.exists():
            ov_path.unlink()
