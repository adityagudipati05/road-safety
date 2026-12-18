"""Cross-endpoint consistency test: single source of truth twin per user case."""

from fastapi.testclient import TestClient

from api.main import app


def test_single_source_of_truth_across_case_endpoints():
    with TestClient(app) as client:
        msg = (
            "NH stretch near Nalgonda, 4 km, plain terrain, two-lane 7 m, "
            "curve radius 150 m, no street lights, limit 80, asphalt bitumen fair, "
            "village crossing, last year 3 crashes, 1 fatal."
        )
        chat = client.post("/api/chat", json={"message": msg, "use_llm": False}).json()
        cid = chat["active_case_id"]
        score_from_chat = chat["result"]["twin"]["risk"]["risk_score"]

        twin = client.get(f"/api/case/{cid}/twin").json()["twin"]
        wo = client.get(f"/api/case/{cid}/work_order").json()
        stud = client.get(f"/api/case/{cid}/stud_plan?mode=dry&vehicle=car").json()
        decel = client.get(f"/api/case/{cid}/decel_ladder?vehicle=car&mode=dry").json()
        surf = client.get(f"/api/case/{cid}/surface?budget_tier=moderate").json()

        assert score_from_chat == twin["risk"]["risk_score"]
        assert wo["total_cost_inr"] == twin["fixes"]["default_bundle"]["total_cost_inr"]
        assert wo["risk_summary"]["risk_score"] == twin["risk"]["risk_score"]
        assert stud["stud_count"] == twin["stud_plan"]["stud_count"]
        assert stud["solar_total_cost_inr"] == twin["stud_plan"]["solar_total_cost_inr"]
        assert decel["safe_transition_zone_m"] == twin["decel_ladder"]["safe_transition_zone_m"]
        assert surf["recommended_surface"]["id"] == twin["surface"]["recommended_surface"]["id"]
