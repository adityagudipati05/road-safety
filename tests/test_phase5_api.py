"""Phase 5 API contract & smoke tests using FastAPI TestClient."""

from fastapi.testclient import TestClient

from api.main import app


def test_api_smoke_all_endpoints():
    with TestClient(app) as client:
        r = client.get("/api/health")
        assert r.status_code == 200
        health = r.json()
        assert health["status"] == "ok"
        assert health["stretches_count"] == 9000

        r = client.get("/api/summary")
        assert r.status_code == 200
        summary = r.json()
        assert summary["stretches_scanned"] == 9000
        assert "Simulated data" in summary["banner"]

        r = client.get("/api/stretches?limit=10&sort=risk")
        assert r.status_code == 200
        stretches = r.json()
        assert len(stretches["items"]) == 10
        top_id = stretches["items"][0]["stretch_id"]

        r = client.get(f"/api/stretch/{top_id}")
        assert r.status_code == 200
        twin = r.json()
        assert twin["stretch_id"] == top_id
        assert "risk" in twin and "fixes" in twin and "stud_plan" in twin

        r = client.get(f"/api/stretch/{top_id}/shap")
        assert r.status_code == 200
        assert "top_features" in r.json()

        r = client.post(
            f"/api/stretch/{top_id}/whatif",
            json={"posted_speed_limit_kmh": 50, "has_solar_studs": 1, "mode": "dry"},
        )
        assert r.status_code == 200
        wi = r.json()
        assert "after_config_authoritative" in wi and "after_model_rescore" in wi

        for chart_name in [
            "top10_risky",
            "crashes_by_hour",
            "severity_by_condition",
            "crash_heatmap",
            "stacked_crashes",
            "road_user_pie",
            "monsoon_shifts",
        ]:
            rc = client.get(f"/api/charts/{chart_name}")
            assert rc.status_code == 200
            assert "caption" in rc.json()

        r = client.post("/api/budget", json={"budget_inr": 1000000, "focus": "overall"})
        assert r.status_code == 200
        b = r.json()
        assert b["total_cost_inr"] <= 1000000
        assert b["stretches_treated"] >= 1

        r = client.get(f"/api/stretch/{top_id}/work_order")
        assert r.status_code == 200
        r_html = client.get(f"/api/stretch/{top_id}/work_order?format=html")
        assert r_html.status_code == 200
        assert "Road Safety Work Order" in r_html.text

        r = client.get(f"/api/stretch/{top_id}/decel_ladder?approach=80&vehicle=car&mode=dry")
        assert r.status_code == 200
        assert "ladder" in r.json()

        r = client.get(f"/api/stretch/{top_id}/stud_plan")
        assert r.status_code == 200
        assert "stud_count" in r.json()

        r = client.get(f"/api/surface/{top_id}")
        assert r.status_code == 200
        assert "shortlist" in r.json()

        r = client.post(
            "/api/severity",
            json={"hour": 22, "light": "night", "weather": "rain", "road_surface": "wet", "primary_vehicle": "two_wheeler"},
        )
        assert r.status_code == 200
        assert 0.0 < r.json()["prob_fatal_or_serious"] < 1.0

        assert client.get("/api/models/comparison").status_code == 200
        assert client.get("/api/models/training_curve").status_code == 200
        assert client.get("/api/models/shap_global").status_code == 200
        assert client.get(f"/api/followup/{top_id}").status_code == 200
        assert client.get("/api/local_overrides").status_code == 200
        assert client.get("/api/assumptions").status_code == 200
