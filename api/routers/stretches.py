"""Stretch listing, twin detail, SHAP, what-if, engineering tools, work orders, and follow-up endpoints."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional

import pandas as pd
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import HTMLResponse

from api.schemas import LocalOverridesPayload, WhatIfRequest
from api.store import CONFIG_DIR, store
from engine.decel_ladder import build_speed_step_ladder
from engine.followup_check import run_followup_check
from engine.llm_client import propose_whatif_params_groq
from engine.safe_speed import compute_safe_speed_profile
from engine.stud_planner import compute_stud_plan
from engine.surface_rules import recommend_surfaces
from engine.validator import validate_llm_proposal
from engine.whatif import run_whatif_simulation
from engine.work_order import build_work_order, render_work_order_html
from ml.explain import explain_rows, fast_approx_explain_row

router = APIRouter(prefix="/api", tags=["stretches"])


@router.get("/summary")
def get_summary(
    state: Optional[str] = Query(None),
    road_class: Optional[str] = Query(None),
    mode: str = Query("dry", pattern="^(dry|monsoon)$"),
) -> Dict[str, Any]:
    twins = store.twins
    if state and state != "ALL":
        twins = [t for t in twins if t["road"]["state"] == state]
    if road_class and road_class != "ALL":
        twins = [t for t in twins if t["road"]["road_class"] == road_class]

    score_key = "monsoon_risk_score" if mode == "monsoon" else "risk_score"
    high_risk = [t for t in twins if t["risk"][score_key] >= 80]
    est_cost_high_risk = sum(t["fixes"]["default_bundle"]["total_cost_inr"] for t in high_risk)
    est_avoided_high_risk = round(
        sum(t["fixes"]["default_bundle"]["expected_fs_avoided_yr"] for t in high_risk), 1
    )

    states = sorted({t["road"]["state"] for t in store.twins})
    road_classes = sorted({t["road"]["road_class"] for t in store.twins})

    # Risk road strip: 60 sampled/binned segments sorted by stretch_id for visual strip overview
    strip_step = max(1, len(twins) // 60)
    strip = [
        {
            "stretch_id": t["stretch_id"],
            "display_name": t["display_name"],
            "risk_score": t["risk"][score_key],
            "state": t["road"]["state"],
            "road_class": t["road"]["road_class"],
        }
        for t in twins[::strip_step][:60]
    ]

    return {
        "as_of_year": store.as_of_year,
        "prediction_target_year": store.as_of_year + 1,
        "mode": mode,
        "stretches_scanned": len(twins),
        "high_risk_count": len(high_risk),
        "high_risk_threshold": 80,
        "est_cost_to_treat_inr": est_cost_high_risk,
        "est_cost_to_treat_lakh": round(est_cost_high_risk / 100000.0, 1),
        "est_fs_avoided_yr": est_avoided_high_risk,
        "states": states,
        "road_classes": road_classes,
        "risk_strip": strip,
        "banner": "Simulated data. Not real findings. Replace with iRAD/eDAR records for deployment.",
        "tags": {
            "stretches_scanned": "Measured",
            "high_risk_count": "Calculated",
            "est_cost_to_treat_inr": "Assumed",
        },
    }


@router.get("/stretches")
def list_stretches(
    state: Optional[str] = Query(None),
    road_class: Optional[str] = Query(None),
    mode: str = Query("dry", pattern="^(dry|monsoon)$"),
    sort: str = Query("risk", pattern="^(risk|vru|monsoon_jump|night_priority|cost_efficiency)$"),
    search: Optional[str] = Query(None),
    vru_only: bool = Query(False),
    fog_only: bool = Query(False),
    monsoon_traps_only: bool = Query(False),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    rows = store.twins
    if state and state != "ALL":
        rows = [t for t in rows if t["road"]["state"] == state]
    if road_class and road_class != "ALL":
        rows = [t for t in rows if t["road"]["road_class"] == road_class]
    if search:
        q = search.strip().lower()
        rows = [
            t
            for t in rows
            if q in t["stretch_id"].lower() or q in t["display_name"].lower() or q in t["road"]["state"].lower()
        ]
    if vru_only:
        rows = [t for t in rows if t["vru"]["vru_score"] >= 60]
    if fog_only:
        rows = [t for t in rows if t["fog_dust"]["flagged"]]
    if monsoon_traps_only:
        rows = [t for t in rows if t["monsoon"]["is_monsoon_trap"]]

    def _sort_key(t: Dict[str, Any]):
        if sort == "vru":
            return (-t["vru"]["vru_score"], -t["risk"]["risk_score"])
        if sort == "monsoon_jump":
            return (-t["risk"]["monsoon_rank_jump"], -t["risk"]["monsoon_risk_score"])
        if sort == "night_priority":
            return (-t["stud_plan"]["night_priority_score"], -t["risk"]["risk_score"])
        if sort == "cost_efficiency":
            c = max(t["fixes"]["default_bundle"]["total_cost_inr"], 1)
            return (-(t["fixes"]["default_bundle"]["expected_fs_avoided_yr"] / c), -t["risk"]["risk_score"])
        if mode == "monsoon":
            return (-t["risk"]["monsoon_risk_score"], -t["risk"]["monsoon_prob"])
        return (-t["risk"]["risk_score"], -t["risk"]["risk_prob"])

    sorted_rows = sorted(rows, key=_sort_key)
    total = len(sorted_rows)
    page = sorted_rows[offset : offset + limit]

    compact = []
    for t in page:
        r_score = t["risk"]["monsoon_risk_score"] if mode == "monsoon" else t["risk"]["risk_score"]
        r_prob = t["risk"]["monsoon_prob"] if mode == "monsoon" else t["risk"]["risk_prob"]
        compact.append(
            {
                "stretch_id": t["stretch_id"],
                "display_name": t["display_name"],
                "state": t["road"]["state"],
                "road_class": t["road"]["road_class"],
                "terrain": t["road"]["terrain"],
                "length_km": t["road"]["length_km"],
                "lane_config": t["road"]["lane_config"],
                "posted_speed_limit_kmh": t["road"]["posted_speed_limit_kmh"],
                "is_curve": t["geometry"]["is_curve"],
                "village_crossing": t["road"]["village_crossing"],
                "street_lit": t["road"]["street_lit"],
                "risk_score": r_score,
                "risk_prob": r_prob,
                "dry_risk_score": t["risk"]["risk_score"],
                "monsoon_risk_score": t["risk"]["monsoon_risk_score"],
                "monsoon_rank_jump": t["risk"]["monsoon_rank_jump"],
                "is_monsoon_trap": t["monsoon"]["is_monsoon_trap"],
                "vru_score": t["vru"]["vru_score"],
                "night_priority_score": t["stud_plan"]["night_priority_score"],
                "confidence": t["risk"]["confidence"]["label"],
                "reason_text": t["reasons"]["reason_text"],
                "recommended_fixes": t["fixes"]["default_bundle"]["fix_names"],
                "bundle_cost_inr": t["fixes"]["default_bundle"]["total_cost_inr"],
                "expected_fs_avoided_yr": t["fixes"]["default_bundle"]["expected_fs_avoided_yr"],
                "safe_speed_violation": t["safe_speed"]["dry_car"]["safe_speed_violation"],
                "glare_flagged": t["glare_blindcrest"]["flagged"],
                "fog_flagged": t["fog_dust"]["flagged"],
            }
        )

    return {
        "as_of_year": store.as_of_year,
        "mode": mode,
        "sort": sort,
        "total": total,
        "items": compact,
        "tags": {"risk_score": "Calculated", "bundle_cost_inr": "Assumed"},
    }


@router.get("/stretch/{stretch_id}")
def get_stretch_detail(stretch_id: str) -> Dict[str, Any]:
    twin = store.twins_by_id.get(stretch_id)
    if not twin:
        raise HTTPException(status_code=404, detail=f"Stretch {stretch_id} not found")
    return twin


@router.get("/stretch/{stretch_id}/shap")
def get_stretch_shap(stretch_id: str) -> Dict[str, Any]:
    if stretch_id in store.shap_cache:
        return {"as_of_year": store.as_of_year, **store.shap_cache[stretch_id], "tags": {"points": "Calculated"}}

    raw = store.raw_latest_by_id.get(stretch_id)
    if not raw:
        raise HTTPException(status_code=404, detail=f"Stretch {stretch_id} not found")

    df_row = pd.DataFrame([raw])
    if store.shap_bg is not None and store.hybrid_pipe is not None:
        res = explain_rows(df_row, store.hybrid_pipe, store.shap_bg, store.feature_meta, nsamples=180)[0]
    else:
        res = fast_approx_explain_row(df_row, store.hybrid_pipe, store.feature_meta)
    store.shap_cache[stretch_id] = res
    return {"as_of_year": store.as_of_year, **res, "tags": {"points": "Calculated"}}


@router.post("/stretch/{stretch_id}/whatif")
def post_stretch_whatif(stretch_id: str, req: WhatIfRequest) -> Dict[str, Any]:
    raw = store.raw_latest_by_id.get(stretch_id)
    if not raw:
        raise HTTPException(status_code=404, detail=f"Stretch {stretch_id} not found")
    res = run_whatif_simulation(raw, req.model_dump(exclude_none=True), store.hybrid_pipe, store.configs.get("fixes"))
    return {"as_of_year": store.as_of_year, **res, "tags": {"after_config_authoritative": "Assumed", "after_model_rescore": "Calculated"}}


@router.get("/stretch/{stretch_id}/work_order")
def get_work_order(stretch_id: str, format: str = Query("json", pattern="^(json|html)$")):
    twin = store.twins_by_id.get(stretch_id)
    if not twin:
        raise HTTPException(status_code=404, detail=f"Stretch {stretch_id} not found")
    wo = build_work_order(twin)
    if format == "html":
        return HTMLResponse(content=render_work_order_html(wo))
    return {"as_of_year": store.as_of_year, **wo, "tags": {"line_items": "Assumed"}}


@router.get("/stretch/{stretch_id}/decel_ladder")
def get_decel_ladder(
    stretch_id: str,
    approach: Optional[float] = Query(None, ge=20, le=120),
    vehicle: str = Query("car", pattern="^(car|truck|two_wheeler)$"),
    mode: str = Query("dry", pattern="^(dry|monsoon)$"),
    night: Optional[bool] = Query(None),
) -> Dict[str, Any]:
    twin = store.twins_by_id.get(stretch_id)
    raw = store.raw_latest_by_id.get(stretch_id)
    if not raw or not twin:
        raise HTTPException(status_code=404, detail=f"Stretch {stretch_id} not found")
    if approach is None and vehicle == "car" and mode == "dry" and night is None:
        return {
            "as_of_year": store.as_of_year,
            "stretch_id": stretch_id,
            "safe_speed": twin["safe_speed"]["dry_car"],
            **twin["decel_ladder"],
        }
    use_night = False if night is None else night
    safe_prof = compute_safe_speed_profile(raw, mode=mode, vehicle=vehicle, night=use_night, cfg=store.configs.get("safespeed"))
    v1 = float(approach) if approach is not None else float(safe_prof["posted_speed_limit_kmh"])
    v2 = float(safe_prof["curve_safe_speed_kmh"] if safe_prof["is_curve"] else safe_prof["straight_safe_speed_kmh"])
    ladder = build_speed_step_ladder(
        v1, v2, mode=mode, unlit_night=(use_night and not bool(int(raw.get("street_lit") or 0))), vehicle=vehicle, cfg=store.configs.get("safespeed")
    )
    return {"as_of_year": store.as_of_year, "stretch_id": stretch_id, "safe_speed": safe_prof, **ladder}


@router.get("/stretch/{stretch_id}/stud_plan")
def get_stud_plan(
    stretch_id: str,
    mode: str = Query("dry", pattern="^(dry|monsoon)$"),
    vehicle: str = Query("car", pattern="^(car|truck|two_wheeler)$"),
) -> Dict[str, Any]:
    raw = store.raw_latest_by_id.get(stretch_id)
    if not raw:
        raise HTTPException(status_code=404, detail=f"Stretch {stretch_id} not found")
    twin = store.twins_by_id.get(stretch_id)
    enriched = dict(raw)
    if twin:
        enriched["risk_prob"] = twin["risk"]["risk_prob"]
    plan = compute_stud_plan(enriched, mode=mode, vehicle=vehicle, cfg=store.configs.get("safespeed"))
    return {"as_of_year": store.as_of_year, "stretch_id": stretch_id, **plan}


@router.get("/surface/{stretch_id}")
def get_surface_advice(
    stretch_id: str,
    budget_tier: str = Query("moderate", pattern="^(tight|moderate|long_life)$"),
    use_llm: bool = Query(False),
) -> Dict[str, Any]:
    raw = store.raw_latest_by_id.get(stretch_id)
    if not raw:
        raise HTTPException(status_code=404, detail=f"Stretch {stretch_id} not found")
    res = recommend_surfaces(raw, budget_tier=budget_tier, cfg=store.configs.get("surfaces"), use_llm=use_llm)
    return {"as_of_year": store.as_of_year, "stretch_id": stretch_id, **res, "tags": {"shortlist": "Suggested"}}


@router.post("/stretch/{stretch_id}/llm_propose")
def post_llm_propose(stretch_id: str, goal: str = Query("Reduce night and curve crash risk at lowest cost")) -> Dict[str, Any]:
    twin = store.twins_by_id.get(stretch_id)
    raw = store.raw_latest_by_id.get(stretch_id)
    if not twin or not raw:
        raise HTTPException(status_code=404, detail=f"Stretch {stretch_id} not found")
    summary = {
        "road_class": twin["road"]["road_class"],
        "posted_speed_limit_kmh": twin["road"]["posted_speed_limit_kmh"],
        "is_curve": twin["geometry"]["is_curve"],
        "street_lit": twin["road"]["street_lit"],
        "shoulder_paved": twin["road"]["shoulder_paved"],
        "treatments": twin["treatments"],
    }
    raw_proposal = propose_whatif_params_groq(summary, goal)
    if raw_proposal is None:
        return {"stretch_id": stretch_id, "proposed": None, "validator_note": "Groq LLM offline/unavailable; no edits applied.", "tag": "Assumed"}
    validated, err = validate_llm_proposal(raw_proposal)
    if err:
        return {"stretch_id": stretch_id, "raw_proposal": raw_proposal, "proposed": None, "validator_note": err, "tag": "Assumed"}
    sim = run_whatif_simulation(raw, validated, store.hybrid_pipe, store.configs.get("fixes"))
    return {"stretch_id": stretch_id, "proposed": validated, "validator_note": "Passed Pydantic bounds validator", "whatif": sim, "tag": "Suggested"}


@router.get("/followup/{stretch_id}")
def get_followup(stretch_id: str) -> Dict[str, Any]:
    if store.raw_all is None:
        raise HTTPException(status_code=503, detail="Dataset not loaded")
    res = run_followup_check(stretch_id, store.raw_all)
    return {"as_of_year": store.as_of_year, **res, "tags": {"difference_in_differences": "Calculated"}}


@router.get("/local_overrides")
def get_local_overrides() -> Dict[str, Any]:
    p = CONFIG_DIR / "local_overrides.json"
    if p.exists():
        data = json.loads(p.read_text(encoding="utf-8"))
    else:
        data = {"village_peak_windows": store.configs.get("app", {}).get("village_peak_windows", []), "notes": ""}
    return {"as_of_year": store.as_of_year, **data, "tags": {"village_peak_windows": "Assumed"}}


@router.put("/local_overrides")
def put_local_overrides(payload: LocalOverridesPayload) -> Dict[str, Any]:
    p = CONFIG_DIR / "local_overrides.json"
    data = payload.model_dump()
    p.write_text(json.dumps(data, indent=2), encoding="utf-8")
    # Update in-memory twin village windows immediately
    for t in store.twins:
        if t["vru"]["village_crossing"] or t["vru"]["school_or_market_nearby"]:
            t["vru"]["village_peak_windows"] = data["village_peak_windows"]
    return {"status": "saved", "as_of_year": store.as_of_year, **data, "tags": {"village_peak_windows": "Assumed"}}
