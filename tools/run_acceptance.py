"""Execute all Acceptance Scenarios (§10 & Part 2 §21) against the FastAPI app and write docs/ACCEPTANCE.md."""

from __future__ import annotations

import json
import os
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from api.main import app

ROOT = Path(__file__).resolve().parent.parent
OUT_MD = ROOT / "docs" / "ACCEPTANCE.md"


def run_all_scenarios() -> str:
    lines = [
        "# Acceptance Verification Transcripts (§10 & §21)",
        "",
        "Every transcript below was executed against the live FastAPI backend and trained model variants (`M-struct`, `M-counts`, `M-full`).",
        "",
    ]

    with TestClient(app) as client:
        # Scenario 1: Full §0 description -> M-counts
        s1_msg = (
            "NH stretch near Nalgonda, about 4 km, plain terrain, two-lane 7 m, sharp bend with radius around 150 m, "
            "no street lights, village crossing with a school, limit is 80, lots of trucks, heavy rain area, "
            "last year 3 crashes, 1 fatal, mostly at night."
        )
        r1 = client.post("/api/chat", json={"message": s1_msg, "use_llm": False}).json()
        cid1 = r1["active_case_id"]
        sid1 = r1["session_id"]
        twin1 = r1["result"]["twin"]
        lines += [
            "## 1. Full Description (§0 Sentence -> M-counts)",
            f"- **Input:** `{s1_msg}`",
            f"- **Variant routed:** `M-{r1['result']['variant_used']}` | **Fields extracted:** {len(r1['case']['fields'])}",
            f"- **Risk score:** {twin1['risk']['risk_score']}/100 ({twin1['risk']['risk_prob']*100:.1f}% FS prob, p10–p90 {r1['result']['uncertainty']['p10']*100:.1f}%–{r1['result']['uncertainty']['p90']*100:.1f}%)",
            f"- **Comparables:** n={r1['result']['comparables']['n']}, rate={(r1['result']['comparables']['observed_fs_rate']*100):.1f}% CI {r1['result']['comparables']['ci95']}",
            f"- **Safe speed (dry car):** {twin1['safe_speed']['dry_car']['recommended_safe_speed_kmh']} km/h (violation: {twin1['safe_speed']['dry_car']['safe_speed_violation']})",
            f"- **Next questions (top <=3):** {[q['field'] for q in r1['next_questions']]}",
            f"- **Assistant reply:** {r1['assistant_text']}",
            "",
        ]

        # Scenario 2: Cold start -> asks missing length_km, then once length is given -> M-struct
        s2_msg = "Hilly state highway, single lane, no lights, 60 km/h, lots of tractors, steep downhill bend"
        r2a = client.post("/api/chat", json={"message": s2_msg, "use_llm": False}).json()
        r2 = client.post("/api/chat", json={"session_id": r2a["session_id"], "message": "3.5 km", "use_llm": False}).json()
        lines += [
            "## 2. Cold Start (Zero Crash History -> M-struct)",
            f"- **Turn 1:** `{s2_msg}` -> `scored={r2a['result']['scored']}`, questions=`{[q['field'] for q in r2a['next_questions']]}`",
            f"- **Turn 2:** `3.5 km` -> Variant routed: `M-{r2['result']['variant_used']}` | OOD flagged: {r2['result']['ood']['is_ood']}",
            f"- **Risk score:** {r2['result']['twin']['risk']['risk_score']}/100 (Confidence: {r2['result']['confidence']['label']})",
            f"- **Targeted follow-up questions:** {[q['field'] for q in r2['next_questions']]}",
            "",
        ]

        # Scenario 3: Correction + What-If on Scenario 1 case
        s3_msg = "Actually the radius is 220 m"
        r3a = client.post("/api/chat", json={"session_id": sid1, "message": s3_msg, "use_llm": False}).json()
        s3_wi = "What if I add solar studs and chevrons and reduce the limit to 60?"
        r3b = client.post("/api/chat", json={"session_id": sid1, "message": s3_wi, "use_llm": False}).json()
        wi_api = client.post(
            f"/api/case/{cid1}/whatif",
            json={"posted_speed_limit_kmh": 60, "has_solar_studs": 1, "has_chevrons": 1, "mode": "dry"},
        ).json()
        lines += [
            "## 3. Conversational Correction & What-If",
            f"- **Correction:** `{s3_msg}` -> radius={r3a['case']['fields'].get('min_curve_radius_m', {}).get('value')} m, diff={json.dumps(r3a.get('diff'))}",
            f"- **What-If:** `{s3_wi}` -> Config Effect Risk {wi_api['before']['risk_score']} -> {wi_api['after_config_authoritative']['risk_score']}; Model Re-Score -> {wi_api['after_model_rescore']['risk_score']}",
            f"- **Assistant reply:** {r3b['assistant_text']}",
            "",
        ]

        # Scenario 4: Multi-stretch budget
        client.post("/api/chat", json={"session_id": sid1, "message": "New stretch: DR 2.5 km, plain, 5.5 m, unlit, limit 60, village crossing, 2 crashes.", "use_llm": False})
        client.post("/api/chat", json={"session_id": sid1, "message": "New stretch: SH 6 km, rolling, 7 m, curve R=120 m, limit 80, unlit, 5 crashes.", "use_llm": False})
        r4 = client.post("/api/chat", json={"session_id": sid1, "message": "I have ₹8 lakh, what should I fix first?", "use_llm": False}).json()
        bud_api = client.post(f"/api/session/{sid1}/budget", json={"budget_inr": 800000, "focus": "overall"}).json()
        lines += [
            "## 4. Multi-Stretch Budget Optimization (3 Session Cases, ₹8 Lakh)",
            f"- **Stretches treated:** {bud_api['stretches_treated']} | **Total cost:** ₹{bud_api['total_cost_inr']:,} (<= ₹8,00,000)",
            f"- **Caption:** {bud_api['caption']}",
            f"- **Assistant reply:** {r4['assistant_text']}",
            "",
        ]

        # Scenario 5: Hindi/Telugu graceful offline message & LLM mock path
        r5 = client.post("/api/chat", json={"message": "गाँव के पास एनएच सड़क 4 किमी, कोई रोशनी नहीं", "use_llm": False}).json()
        lines += [
            "## 5. Multilingual / Hindi Gracefulness Without LLM",
            "- **Input:** `गाँव के पास एनएच सड़क 4 किमी, कोई रोशनी नहीं` (`use_llm=false`)",
            f"- **Assistant reply:** {r5['assistant_text']}",
            "",
        ]

        # Scenario 6: Contradiction / out-of-bounds / smalltalk
        r6a = client.post("/api/chat", json={"message": "NH road, radius 5 m, speed limit 150 km/h", "use_llm": False}).json()
        r6b = client.post("/api/chat", json={"message": "what's the weather like today?", "use_llm": False}).json()
        lines += [
            "## 6. Bounds Rejection & Out-of-Scope Redirect",
            f"- **Out-of-bounds (`R=5 m, 150 km/h`):** warnings=`{r6a['warnings']}`, scored=`{r6a.get('result', {}).get('scored')}`",
            f"- **Off-topic (`what's the weather`):** intent=`{r6b['intent']}`, reply=`{r6b['assistant_text']}`",
            "",
        ]

        # Scenario 7: No-LLM mode + Potholes (§21)
        old_key = os.environ.pop("GROQ_API_KEY", None)
        try:
            r7 = client.post(
                "/api/chat",
                json={"message": "SH road 4 km, bitumen, about 6 potholes per km, edge breaking, faded markings, limit 60, unlit, all straight.", "use_llm": True},
            ).json()
            surf7 = client.get(f"/api/case/{r7['active_case_id']}/surface").json()
        finally:
            if old_key is not None:
                os.environ["GROQ_API_KEY"] = old_key
        lines += [
            "## 7. No-LLM Offline Mode + Potholes Defect Advisory (§21)",
            f"- **Rule-derived condition:** `{surf7['defects']['derived_surface_bridge']}`",
            f"- **Defect advisory flags:** {len(surf7['defects']['flags'])} ({[f['title'] for f in surf7['defects']['flags']]})",
            f"- **Recommended surface:** {surf7['recommended_surface']['name']}",
            "",
        ]

    OUT_MD.write_text("\n".join(lines), encoding="utf-8")
    return str(OUT_MD)


if __name__ == "__main__":
    p = run_all_scenarios()
    print("Wrote acceptance transcript to", p)
