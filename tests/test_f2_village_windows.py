"""F2 Tests: Village crossing time-of-day + weekday alert, overlapping windows, midnight wrap, PUT /local_overrides."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from api.main import app
from engine.safe_speed import load_safespeed_config
from engine.vru_score import evaluate_village_window_advisory


def test_village_window_advisory_weekday_overlap_and_midnight_wrap():
    ss_cfg = load_safespeed_config()
    cap = int(ss_cfg["adjustments_kmh"]["village_crossing_cap"])
    windows = [
        {"label": "Tuesday Haat", "start_hour": 15, "end_hour": 19, "suggested_speed_kmh": 30, "days": ["Tue"]},
        {"label": "School Dispersal", "start_hour": 15, "end_hour": 18, "suggested_speed_kmh": 35},  # backward compatible no days
        {"label": "Night Market Wrap", "start_hour": 22, "end_hour": 4, "suggested_speed_kmh": 45, "days": ["Fri"]},
    ]

    # Overlap on Tue 16:00 picks min(30, 35, village_cap) = min(30, cap)
    res_tue = evaluate_village_window_advisory("Tue", 16, village_windows=windows, ss_cfg=ss_cfg)
    assert res_tue["in_peak"] is True
    assert res_tue["advisory_speed_kmh"] == min(30, cap)
    assert len(res_tue["active_windows"]) == 2

    # Wed 16:00 only hits School Dispersal (35)
    res_wed = evaluate_village_window_advisory("Wed", 16, village_windows=windows, ss_cfg=ss_cfg)
    assert res_wed["in_peak"] is True
    assert res_wed["advisory_speed_kmh"] == min(35, cap)
    assert len(res_wed["active_windows"]) == 1

    # Midnight wrap: Fri 23:00 and Sat 02:00 are active, capped at village_crossing_cap
    res_fri_night = evaluate_village_window_advisory("Fri", 23, village_windows=windows, ss_cfg=ss_cfg)
    assert res_fri_night["in_peak"] is True
    assert res_fri_night["advisory_speed_kmh"] == min(45, cap)

    res_sat_early = evaluate_village_window_advisory("Sat", 2, village_windows=windows, ss_cfg=ss_cfg)
    assert res_sat_early["in_peak"] is True
    assert res_sat_early["advisory_speed_kmh"] == min(45, cap)

    # Off-peak returns next_window info
    res_off = evaluate_village_window_advisory("Mon", 11, village_windows=windows, ss_cfg=ss_cfg)
    assert res_off["in_peak"] is False
    assert res_off["advisory_speed_kmh"] is None
    assert res_off["next_window"] is not None
    assert res_off["next_window"]["start_hour"] == 15


def test_local_overrides_put_and_restore():
    overrides_path = Path(__file__).resolve().parent.parent / "config" / "local_overrides.json"
    original = overrides_path.read_text(encoding="utf-8")
    try:
        with TestClient(app) as client:
            payload = {
                "village_peak_windows": [
                    {"label": "Tuesday Haat", "start_hour": 14, "end_hour": 18, "suggested_speed_kmh": 30, "days": ["Tue"]},
                ],
                "notes": "Updated by local highway test",
            }
            put_res = client.put("/api/local_overrides", json=payload)
            assert put_res.status_code == 200
            data = put_res.json()
            assert data["village_peak_windows"][0]["days"] == ["Tue"]
            got = client.get("/api/local_overrides").json()
            assert got["village_peak_windows"][0]["label"] == "Tuesday Haat"
    finally:
        overrides_path.write_text(original, encoding="utf-8")
