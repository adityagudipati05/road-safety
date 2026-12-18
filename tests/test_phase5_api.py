"""API contract & smoke tests: /api/chat, /api/case/* gated flow, and /api/explorer/* isolation."""

from fastapi.testclient import TestClient

from api.main import app


def test_api_chatbot_case_workflow_and_explorer_isolation():
    with TestClient(app) as client:
        # 1. Health & dynamic provenance
        r = client.get("/api/health")
        assert r.status_code == 200
        health = r.json()
        assert health["status"] == "ok"
        assert "data_provenance" in health

        # Legacy product-path dataset endpoints MUST be relocated solely under /api/explorer/*
        assert client.get("/api/stretches").status_code == 404
        assert client.get("/api/summary").status_code == 404
        assert client.get("/api/charts/top10_risky").status_code == 404

        # 2. Chat intake using the Part 1 §0 example sentence -> M-counts route
        msg = (
            "NH stretch near Nalgonda, about 4 km, plain terrain, two-lane 7 m, "
            "sharp bend with radius around 150 m, no street lights, village crossing with a school, "
            "limit is 80, lots of trucks, heavy rain area, last year 3 crashes, 1 fatal, mostly at night."
        )
        rc = client.post("/api/chat", json={"message": msg, "use_llm": False})
        assert rc.status_code == 200
        chat = rc.json()
        cid = chat["active_case_id"]
        sid = chat["session_id"]
        assert chat["result"]["variant_used"] == "counts"
        assert chat["result"]["scored"] is True
        assert 1 <= len(chat["next_questions"]) <= 3

        # 3. Case-scoped endpoints work for unlocked tabs
        assert client.get(f"/api/case/{cid}/twin").status_code == 200
        assert client.get(f"/api/case/{cid}/shap").status_code == 200
        assert client.get(f"/api/case/{cid}/comparables").status_code == 200
        assert client.get(f"/api/case/{cid}/stud_plan").status_code == 200
        assert client.get(f"/api/case/{cid}/decel_ladder?approach=80&vehicle=car&mode=dry").status_code == 200
        wo = client.get(f"/api/case/{cid}/work_order")
        assert wo.status_code == 200 and wo.json()["total_cost_inr"] > 0
        wo_html = client.get(f"/api/case/{cid}/work_order?format=html")
        assert wo_html.status_code == 200 and "Road Safety Work Order" in wo_html.text

        # What-If & Session Budget & Marginalised Severity
        wi = client.post(
            f"/api/case/{cid}/whatif",
            json={"posted_speed_limit_kmh": 50, "has_solar_studs": 1, "mode": "dry"},
        )
        assert wi.status_code == 200
        assert "after_config_authoritative" in wi.json() and "after_model_rescore" in wi.json()

        bud = client.post(f"/api/session/{sid}/budget", json={"budget_inr": 1000000, "focus": "overall"})
        assert bud.status_code == 200
        assert bud.json()["total_cost_inr"] <= 1000000

        # Severity stays locked until condition stated or marginalised opted in (§16)
        assert client.get(f"/api/case/{cid}/severity").status_code == 423
        assert client.patch(f"/api/case/{cid}", json={"accept_all_conditions_marginal": True}).status_code == 200
        sev = client.get(f"/api/case/{cid}/severity")
        assert sev.status_code == 200
        assert "marginalization_note" in sev.json()

        # 4. Model Lab & Relocated Training Data Explorer
        assert client.get("/api/models/comparison").status_code == 200
        assert client.get("/api/models/training_curve").status_code == 200
        assert client.get("/api/models/shap_global").status_code == 200
        assert client.get("/api/registry").status_code == 200
        assert client.get("/api/data_provenance").status_code == 200
        assert client.get("/api/assumptions").status_code == 200
        assert client.get("/api/local_overrides").status_code == 200

        ex_sum = client.get("/api/explorer/summary")
        assert ex_sum.status_code == 200 and ex_sum.json()["stretches_scanned"] == 9000
        ex_list = client.get("/api/explorer/stretches?limit=5&sort=risk")
        assert ex_list.status_code == 200 and len(ex_list.json()["items"]) == 5
        assert client.get("/api/explorer/charts/crashes_by_hour").status_code == 200
