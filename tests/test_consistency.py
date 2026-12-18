"""Cross-endpoint consistency test: single source of truth twin record."""

from fastapi.testclient import TestClient

from api.main import app


def test_single_source_of_truth_across_endpoints():
    with TestClient(app) as client:
        top = client.get("/api/stretches?limit=1&sort=risk").json()["items"][0]
        sid = top["stretch_id"]

        twin = client.get(f"/api/stretch/{sid}").json()
        wo = client.get(f"/api/stretch/{sid}/work_order").json()
        stud = client.get(f"/api/stretch/{sid}/stud_plan?mode=dry&vehicle=car").json()
        decel = client.get(f"/api/stretch/{sid}/decel_ladder?vehicle=car&mode=dry").json()
        surf = client.get(f"/api/surface/{sid}?budget_tier=moderate").json()

        assert top["risk_score"] == twin["risk"]["risk_score"]
        assert top["bundle_cost_inr"] == twin["fixes"]["default_bundle"]["total_cost_inr"]
        assert wo["total_cost_inr"] == twin["fixes"]["default_bundle"]["total_cost_inr"]
        assert wo["risk_summary"]["risk_score"] == twin["risk"]["risk_score"]
        assert stud["stud_count"] == twin["stud_plan"]["stud_count"]
        assert stud["solar_total_cost_inr"] == twin["stud_plan"]["solar_total_cost_inr"]
        assert decel["safe_transition_zone_m"] == twin["decel_ladder"]["safe_transition_zone_m"]
        assert surf["recommended_surface"]["id"] == twin["surface"]["recommended_surface"]["id"]
