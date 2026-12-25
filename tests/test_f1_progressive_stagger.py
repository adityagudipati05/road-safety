"""F1 Tests: Anti-complacency progressive staggering in decel_ladder.py + safespeed.yaml."""

from __future__ import annotations

from fastapi.testclient import TestClient

from api.main import app
from engine.decel_ladder import build_speed_step_ladder
from engine.safe_speed import load_safespeed_config


def test_progressive_layout_tightens_and_checks_perception():
    cfg = load_safespeed_config()
    dl = build_speed_step_ladder(approach_speed_kmh=80.0, target_safe_speed_kmh=50.0, mode="dry", cfg=cfg)
    prog = dl["progressive_layout"]
    prog_cfg = cfg["decel_ladder"]["progressive_stagger"]

    assert prog["enabled"] is True
    assert prog["tag"] == "Assumed"
    spacings = prog["band_spacings_m"]
    assert len(spacings) == prog_cfg["bands"]
    # Spacings monotonically narrow approaching hazard
    assert all(spacings[i + 1] <= spacings[i] for i in range(len(spacings) - 1))
    assert spacings[0] > spacings[-1]
    assert prog["final_perception_time_s"] >= prog_cfg["perception_min_time_s"]
    assert prog["perception_ok"] is True
    assert prog["material_cost_delta_pct"] == prog_cfg["material_cost_delta_pct"]
    assert prog["material_cost_delta_inr"] > 0
    assert prog["positions_m_from_hazard"] == sorted(prog["positions_m_from_hazard"], reverse=True)


def test_uniform_default_ladder_unchanged_and_api_exposes_progressive_layout():
    with TestClient(app) as client:
        chat = client.post(
            "/api/chat",
            json={"message": "NH 2 km plain two-lane 7 m curve radius 150 m limit 80 no street lights.", "use_llm": False},
        ).json()
        cid = chat["active_case_id"]
        res = client.get(f"/api/case/{cid}/decel_ladder?vehicle=car&mode=dry").json()
        assert "progressive_layout" in res
        assert res["progressive_layout"]["enabled"] is True
        assert res["ladder"][0]["distance_before_curve_m"] >= res["ladder"][-1]["distance_before_curve_m"]
