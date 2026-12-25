"""Step 9: Chat, Intake, Case-scoped Gated Tabs, Provenance, and Registry API routes."""

import json
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel, Field

from api.schemas import LocalOverridesPayload, SeverityRequest
from api.session_store import session_store
from api.store import CONFIG_DIR, store
from engine.budget_planner import optimize_budget
from engine.case_runner import _load_registry_and_models, run_case
from engine.decel_ladder import build_speed_step_ladder
from engine.readiness import compute_intake_progress, evaluate_tab_readiness, requires_tab
from engine.safe_speed import compute_safe_speed_profile
from engine.sim_reference_run import run_reference_simulation
from engine.sim_scenario import build_simulation_spec
from engine.stud_planner import compute_stud_plan
from engine.surface_rules import recommend_surfaces
from engine.whatif import run_whatif_simulation
from engine.work_order import build_work_order, render_work_order_html
from ml.provenance import load_data_provenance
from ml.severity_model import predict_crash_severity
from nlp.dialogue import new_empty_case, process_chat_turn
from nlp.field_registry import load_field_registry

router = APIRouter(prefix="/api", tags=["chat-and-cases"])


class ChatRequest(BaseModel):
    session_id: Optional[str] = None
    message: str = Field(..., min_length=1)
    language: Optional[str] = None
    use_llm: bool = True


class CaseCreateRequest(BaseModel):
    session_id: Optional[str] = None
    label: str = "Guided Road Case"
    fields: Dict[str, Any] = Field(default_factory=dict)
    conditions_for_severity: Dict[str, Any] = Field(default_factory=dict)
    accept_all_conditions_marginal: bool = False
    segments: List[Dict[str, Any]] = Field(default_factory=list)


class CasePatchRequest(BaseModel):
    label: Optional[str] = None
    fields: Dict[str, Any] = Field(default_factory=dict)
    conditions_for_severity: Optional[Dict[str, Any]] = None
    accept_all_conditions_marginal: Optional[bool] = None


class CaseWhatIfRequest(BaseModel):
    posted_speed_limit_kmh: Optional[float] = Field(None, ge=20, le=120)
    street_lit: Optional[int] = Field(None, ge=0, le=1)
    surface_type: Optional[str] = None
    shoulder_paved: Optional[int] = Field(None, ge=0, le=1)
    has_solar_studs: Optional[int] = Field(None, ge=0, le=1)
    has_chevrons: Optional[int] = Field(None, ge=0, le=1)
    has_rumble_strips: Optional[int] = Field(None, ge=0, le=1)
    has_speed_signs: Optional[int] = Field(None, ge=0, le=1)
    drainage_poor: Optional[int] = Field(None, ge=0, le=1)
    superelevation_pct: Optional[float] = Field(None, ge=0, le=10)
    mode: str = Field("dry", pattern="^(dry|monsoon)$")


class SessionBudgetRequest(BaseModel):
    budget_inr: float = Field(..., gt=0)
    focus: str = Field("overall", pattern="^(overall|vru|night|monsoon)$")
    mode: str = Field("dry", pattern="^(dry|monsoon)$")
    rank_by_lifecycle: bool = False


class SimulationRunRequest(BaseModel):
    vehicle: Optional[str] = None
    hour: Optional[int] = Field(None, ge=0, le=23)
    weather: Optional[str] = None
    season: Optional[str] = None
    driver: Optional[str] = None
    lighting_proposed: Optional[bool] = False
    proposed_fixes: List[str] = Field(default_factory=list)
    override_limit_kmh: Optional[float] = Field(None, ge=20, le=120)
    progressive_layout: bool = False
    use_proposed: bool = False
    post_to_chat: bool = False


def _ensure_artifacts_ready():
    try:
        return _load_registry_and_models()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail={"missing_artifact": str(exc)})


@router.post("/chat")
def post_chat(req: ChatRequest) -> Dict[str, Any]:
    _ensure_artifacts_ready()
    sess = session_store.get_or_create_session(req.session_id)
    session_store.append_message(sess["session_id"], "user", req.message, "user_input")

    out = process_chat_turn(sess, req.message, use_llm=req.use_llm)
    session_store.save_session(sess)
    session_store.append_message(sess["session_id"], "assistant", out["assistant_text"], out["intent"])

    prov = load_data_provenance()
    return {
        "session_id": sess["session_id"],
        "data_provenance": prov,
        "variant_used": out.get("result", {}).get("variant_used") if out.get("result") else None,
        "model_version": out.get("result", {}).get("model_version") if out.get("result") else None,
        **out,
    }


@router.get("/session/{session_id}")
def get_session(session_id: str) -> Dict[str, Any]:
    sess = session_store.get_or_create_session(session_id)
    active_id = sess.get("active_case_id")
    cases_map = sess.get("cases", {})
    results_map = sess.get("results", {})
    return {
        "session_id": sess["session_id"],
        "active_case_id": active_id,
        "cases": list(cases_map.values()),
        "results": results_map,
        "active_result": results_map.get(active_id) if active_id else None,
        "messages": sess.get("messages", []),
        "data_provenance": load_data_provenance(),
    }


@router.delete("/session/{session_id}")
def delete_session(session_id: str) -> Dict[str, Any]:
    session_store.delete_session(session_id)
    return {"status": "deleted", "session_id": session_id}


@router.get("/session/{session_id}/cases")
def get_session_cases(session_id: str) -> Dict[str, Any]:
    sess = session_store.get_or_create_session(session_id)
    items = []
    for cid, cobj in sess.get("cases", {}).items():
        res = sess.get("results", {}).get(cid)
        items.append(
            {
                "case_id": cid,
                "label": cobj.get("label", cid),
                "scored": bool(res and res.get("scored")),
                "risk_score": res["twin"]["risk"]["risk_score"] if res and res.get("scored") else None,
                "variant_used": res.get("variant_used") if res else None,
                "intake_pct": res["intake"]["overall_pct"] if res else 0,
            }
        )
    return {"session_id": session_id, "active_case_id": sess.get("active_case_id"), "cases": items}


@router.post("/case")
def create_case(req: CaseCreateRequest) -> Dict[str, Any]:
    _ensure_artifacts_ready()
    sess = session_store.get_or_create_session(req.session_id)
    case = new_empty_case(label=req.label)
    for k, v in req.fields.items():
        if isinstance(v, dict) and "value" in v:
            case["fields"][k] = v
        elif v is not None:
            case["fields"][k] = {"value": v, "source": "Stated"}
    case["conditions_for_severity"] = req.conditions_for_severity
    case["accept_all_conditions_marginal"] = req.accept_all_conditions_marginal
    case["segments"] = req.segments

    res = run_case(case)
    session_store.save_case_direct(sess["session_id"], res["case"], res)
    return {"session_id": sess["session_id"], "case_id": res["case"]["case_id"], **res}


@router.patch("/case/{case_id}")
def patch_case(case_id: str, req: CasePatchRequest) -> Dict[str, Any]:
    _ensure_artifacts_ready()
    bundle = session_store.get_case_bundle(case_id)
    if not bundle:
        raise HTTPException(status_code=404, detail=f"Case {case_id} not found")
    case = bundle["case"]
    if req.label is not None:
        case["label"] = req.label
    for k, v in req.fields.items():
        if v is None:
            case["fields"].pop(k, None)
        elif isinstance(v, dict) and "value" in v:
            case["fields"][k] = v
        else:
            case["fields"][k] = {"value": v, "source": "Stated"}
    if req.conditions_for_severity is not None:
        case["conditions_for_severity"].update(req.conditions_for_severity)
    if req.accept_all_conditions_marginal is not None:
        case["accept_all_conditions_marginal"] = req.accept_all_conditions_marginal

    res = run_case(case)
    session_store.save_case_direct(bundle["session_id"], res["case"], res)
    return {"session_id": bundle["session_id"], "case_id": case_id, **res}


@router.post("/case/{case_id}/score")
def score_case(case_id: str) -> Dict[str, Any]:
    _ensure_artifacts_ready()
    bundle = session_store.get_case_bundle(case_id)
    if not bundle:
        raise HTTPException(status_code=404, detail=f"Case {case_id} not found")
    res = run_case(bundle["case"])
    session_store.save_case_direct(bundle["session_id"], res["case"], res)
    return res


@router.get("/case/{case_id}/intake")
def get_case_intake(case_id: str) -> Dict[str, Any]:
    bundle = session_store.get_case_bundle(case_id)
    if not bundle:
        raise HTTPException(status_code=404, detail=f"Case {case_id} not found")
    case = bundle["case"]
    res = bundle.get("result")
    return {
        "case_id": case_id,
        "case": case,
        "intake": compute_intake_progress(case),
        "next_questions": res.get("next_questions", []) if res else [],
    }


@router.get("/case/{case_id}/readiness")
def get_case_readiness(case_id: str) -> Dict[str, Any]:
    bundle = session_store.get_case_bundle(case_id)
    if not bundle:
        raise HTTPException(status_code=404, detail=f"Case {case_id} not found")
    return {"case_id": case_id, "tabs": evaluate_tab_readiness(bundle["case"])}


def _get_scored_bundle(case_id: str) -> Dict[str, Any]:
    _ensure_artifacts_ready()
    bundle = session_store.get_case_bundle(case_id)
    if not bundle:
        raise HTTPException(status_code=404, detail=f"Case {case_id} not found")
    if not bundle.get("result"):
        res = run_case(bundle["case"])
        session_store.save_case_direct(bundle["session_id"], res["case"], res)
        bundle["result"] = res
    return bundle


@router.get("/case/{case_id}/twin")
@requires_tab("twin")
def get_case_twin(case_id: str) -> Dict[str, Any]:
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["twin"]
    return {"status": info["status"], "missing_hard": info["missing_hard"], "missing_soft": info["missing_soft"], "twin": bundle["result"]["twin"]}


@router.get("/case/{case_id}/shap")
@requires_tab("risk_reasons")
def get_case_shap(case_id: str) -> Dict[str, Any]:
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["risk_reasons"]
    return {"status": info["status"], "missing_hard": info["missing_hard"], "missing_soft": info["missing_soft"], **bundle["result"]["twin"]["reasons"]}


@router.get("/case/{case_id}/comparables")
@requires_tab("risk_reasons")
def get_case_comparables(case_id: str) -> Dict[str, Any]:
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["risk_reasons"]
    return {"status": info["status"], "missing_hard": info["missing_hard"], "missing_soft": info["missing_soft"], **bundle["result"]["twin"]["risk"]["comparables"]}


@router.get("/case/{case_id}/stud_plan")
@requires_tab("night_visibility")
def get_case_stud_plan(
    case_id: str,
    mode: str = Query("dry", pattern="^(dry|monsoon)$"),
    vehicle: str = Query("car", pattern="^(car|truck|two_wheeler)$"),
) -> Dict[str, Any]:
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["night_visibility"]
    twin = bundle["result"]["twin"]
    raw_flat = {k: v.get("value") for k, v in bundle["case"]["fields"].items() if v.get("value") is not None}
    raw_flat["risk_prob"] = twin["risk"].get("risk_prob")
    plan = compute_stud_plan(raw_flat, mode=mode, vehicle=vehicle, segments=bundle["case"].get("segments"))
    return {
        "status": info["status"],
        "missing_hard": info["missing_hard"],
        "missing_soft": info["missing_soft"],
        "glare_blindcrest": twin["glare_blindcrest"],
        "fog_dust": twin["fog_dust"],
        **plan,
    }


@router.get("/case/{case_id}/decel_ladder")
@requires_tab("safe_speed")
def get_case_decel_ladder(
    case_id: str,
    approach: Optional[float] = Query(None, ge=20, le=120),
    vehicle: str = Query("car", pattern="^(car|truck|two_wheeler)$"),
    mode: str = Query("dry", pattern="^(dry|monsoon)$"),
    night: bool = Query(False),
) -> Dict[str, Any]:
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["safe_speed"]
    twin = bundle["result"]["twin"]
    if approach is None and vehicle == "car" and mode == "dry" and not night:
        dl = twin.get("decel_ladder") or {}
        if dl.get("status") == "needs_input":
            return {"status": "locked", "missing_hard": dl.get("missing", []), "missing_soft": [], "result": None}
        return {"status": info["status"], "missing_hard": info["missing_hard"], "missing_soft": info["missing_soft"], "safe_speed": twin["safe_speed"]["dry_car"], **dl}
    raw_flat = {k: v.get("value") for k, v in bundle["case"]["fields"].items() if v.get("value") is not None}
    safe_prof = compute_safe_speed_profile(raw_flat, mode=mode, vehicle=vehicle, night=night)
    if safe_prof.get("status") == "needs_input":
        return {"status": "locked", "missing_hard": safe_prof["missing"], "missing_soft": [], "result": None}
    v1 = float(approach) if approach is not None else float(safe_prof["posted_speed_limit_kmh"])
    v2 = float(safe_prof["curve_safe_speed_kmh"] if safe_prof["is_curve"] else safe_prof["straight_safe_speed_kmh"])
    ladder = build_speed_step_ladder(v1, v2, mode=mode, unlit_night=(night and not bool(raw_flat.get("street_lit"))), vehicle=vehicle)
    return {"status": info["status"], "missing_hard": info["missing_hard"], "missing_soft": info["missing_soft"], "safe_speed": safe_prof, **ladder}


@router.get("/case/{case_id}/surface")
@requires_tab("surface_defects")
def get_case_surface(
    case_id: str,
    budget_tier: str = Query("moderate", pattern="^(tight|moderate|long_life)$"),
    use_llm: bool = Query(False),
) -> Dict[str, Any]:
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["surface_defects"]
    twin = bundle["result"]["twin"]
    raw_flat = {k: v.get("value") for k, v in bundle["case"]["fields"].items() if v.get("value") is not None}
    # Use imputed traffic/rain from twin only when unstated, keeping defects from raw_flat
    surf_in = {
        **raw_flat,
        "aadt": twin["conditions"].get("aadt"),
        "annual_rainfall_mm": twin["conditions"].get("annual_rainfall_mm"),
        "heavy_vehicle_share": twin["conditions"].get("heavy_vehicle_share"),
    }
    res = recommend_surfaces(surf_in, budget_tier=budget_tier, use_llm=use_llm)
    return {
        "status": info["status"],
        "missing_hard": info["missing_hard"],
        "missing_soft": info["missing_soft"],
        "defects": twin["defects"],
        **res,
    }


@router.get("/case/{case_id}/defects")
@requires_tab("surface_defects")
def get_case_defects(case_id: str) -> Dict[str, Any]:
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["surface_defects"]
    return {"status": info["status"], "missing_hard": info["missing_hard"], "missing_soft": info["missing_soft"], **bundle["result"]["twin"]["defects"]}


@router.get("/case/{case_id}/work_order")
@requires_tab("fixes_cost")
def get_case_work_order(case_id: str, format: str = Query("json", pattern="^(json|html)$")):
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["fixes_cost"]
    wo = build_work_order(bundle["result"]["twin"])
    if format == "html":
        return HTMLResponse(content=render_work_order_html(wo))
    return {"status": info["status"], "missing_hard": info["missing_hard"], "missing_soft": info["missing_soft"], **wo}


@router.get("/case/{case_id}/severity")
@requires_tab("severity")
def get_case_severity(
    case_id: str,
    light: Optional[str] = Query(None),
    weather: Optional[str] = Query(None),
    road_surface: Optional[str] = Query(None),
    primary_vehicle: Optional[str] = Query(None),
    cause: Optional[str] = Query(None),
    hour: Optional[int] = Query(None, ge=0, le=23),
) -> Dict[str, Any]:
    ctx = _ensure_artifacts_ready()
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["severity"]
    raw_flat = {k: v.get("value") for k, v in bundle["case"]["fields"].items() if v.get("value") is not None}
    cond = {
        **bundle["case"].get("conditions_for_severity", {}),
        "road_class": raw_flat.get("road_class"),
        "terrain": raw_flat.get("terrain"),
        "is_curve": raw_flat.get("is_curve"),
        "street_lit": raw_flat.get("street_lit"),
        "posted_speed_limit_kmh": raw_flat.get("posted_speed_limit_kmh"),
        "junction_count": raw_flat.get("junction_count"),
        "village_crossing": raw_flat.get("village_crossing"),
    }
    for k, v in [("light", light), ("weather", weather), ("road_surface", road_surface), ("primary_vehicle", primary_vehicle), ("cause", cause), ("hour", hour)]:
        if v is not None:
            cond[k] = v
    sev = predict_crash_severity(ctx["severity_bundle"], cond)
    return {"status": info["status"], "missing_hard": info["missing_hard"], "missing_soft": info["missing_soft"], **sev}


@router.post("/case/{case_id}/whatif")
@requires_tab("whatif")
def post_case_whatif(case_id: str, req: CaseWhatIfRequest) -> Dict[str, Any]:
    ctx = _ensure_artifacts_ready()
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["whatif"]
    res = bundle["result"]
    vbundle = ctx["models"][res["variant_used"]]
    twin = res["twin"]
    raw_flat = {k: v.get("value") for k, v in bundle["case"]["fields"].items() if v.get("value") is not None}
    raw_flat["stretch_id"] = case_id
    for col in ("aadt", "annual_rainfall_mm", "heavy_vehicle_share", "two_wheeler_share", "slow_vehicle_share"):
        if col not in raw_flat and twin["conditions"].get(col) is not None:
            raw_flat[col] = twin["conditions"][col]
    wi = run_whatif_simulation(raw_flat, req.model_dump(exclude_none=True), vbundle["champion"])
    return {"status": info["status"], "missing_hard": info["missing_hard"], "missing_soft": info["missing_soft"], **wi}


def _build_sim_whatif(ctx, bundle, proposed_fixes: List[str], lighting_proposed: bool, override_limit_kmh: Optional[float], season: Optional[str]) -> Optional[Dict[str, Any]]:
    res = bundle["result"]
    if not res.get("scored"):
        return None
    edits: Dict[str, Any] = {}
    if lighting_proposed or "street_lighting_village" in proposed_fixes:
        edits["street_lit"] = 1
    if "solar_studs" in proposed_fixes or "reflective_studs" in proposed_fixes or "fog_dust_active_studs_and_close_chevrons" in proposed_fixes:
        edits["has_solar_studs"] = 1
    if "chevrons" in proposed_fixes or "fog_dust_active_studs_and_close_chevrons" in proposed_fixes:
        edits["has_chevrons"] = 1
    if "rumble_strips" in proposed_fixes or "speed_step_ladder" in proposed_fixes:
        edits["has_rumble_strips"] = 1
    if "speed_signs_and_curve_warning" in proposed_fixes or "speed_step_ladder" in proposed_fixes:
        edits["has_speed_signs"] = 1
    if "high_friction_surfacing" in proposed_fixes:
        edits["surface_type"] = "bitumen_hfst"
    if "shoulder_paving" in proposed_fixes:
        edits["shoulder_paved"] = 1
    if override_limit_kmh is not None:
        edits["posted_speed_limit_kmh"] = override_limit_kmh
    elif bundle["case"].get("whatif_edits") and not proposed_fixes:
        edits.update(bundle["case"]["whatif_edits"])
    if not edits:
        return res.get("whatif")
    edits["mode"] = "monsoon" if season == "monsoon" else "dry"
    vbundle = ctx["models"][res["variant_used"]]
    twin = res["twin"]
    raw_flat = {k: v.get("value") for k, v in bundle["case"]["fields"].items() if v.get("value") is not None}
    raw_flat["stretch_id"] = bundle["case"]["case_id"]
    for col in ("aadt", "annual_rainfall_mm", "heavy_vehicle_share", "two_wheeler_share", "slow_vehicle_share"):
        if col not in raw_flat and twin["conditions"].get(col) is not None:
            raw_flat[col] = twin["conditions"][col]
    return run_whatif_simulation(raw_flat, edits, vbundle["champion"])


@router.get("/case/{case_id}/simulation")
@requires_tab("simulation")
def get_case_simulation(
    case_id: str,
    vehicle: Optional[str] = Query(None),
    hour: Optional[int] = Query(None, ge=0, le=23),
    weather: Optional[str] = Query(None),
    season: Optional[str] = Query(None),
    driver: Optional[str] = Query(None),
    view: str = Query("current", pattern="^(current|proposed|split)$"),
    lighting_proposed: bool = Query(False),
    proposed_fixes: Optional[str] = Query(None),
    override_limit_kmh: Optional[float] = Query(None, ge=20, le=120),
    progressive_layout: bool = Query(False),
) -> Dict[str, Any]:
    ctx = _ensure_artifacts_ready()
    bundle = _get_scored_bundle(case_id)
    info = evaluate_tab_readiness(bundle["case"])["simulation"]
    fix_list = [f.strip() for f in (proposed_fixes or "").split(",") if f.strip()]

    raw_flat = {k: v.get("value") for k, v in bundle["case"]["fields"].items() if v.get("value") is not None}
    eff_hour = hour
    eff_light = ("night" if (eff_hour >= 18 or eff_hour < 6) else "day") if eff_hour is not None else raw_flat.get("eval_light")
    sev_cond = {
        **bundle["case"].get("conditions_for_severity", {}),
        "road_class": raw_flat.get("road_class"),
        "terrain": raw_flat.get("terrain"),
        "is_curve": raw_flat.get("is_curve"),
        "street_lit": raw_flat.get("street_lit"),
        "posted_speed_limit_kmh": raw_flat.get("posted_speed_limit_kmh"),
        "junction_count": raw_flat.get("junction_count"),
        "village_crossing": raw_flat.get("village_crossing"),
        "light": eff_light,
        "weather": weather or raw_flat.get("eval_weather"),
        "primary_vehicle": ("tractor_or_slow" if vehicle == "tractor" else vehicle) or raw_flat.get("eval_primary_vehicle"),
        "hour": eff_hour,
    }
    sev_cond = {k: v for k, v in sev_cond.items() if v is not None}
    sev_res = predict_crash_severity(ctx["severity_bundle"], sev_cond)
    wi_res = _build_sim_whatif(ctx, bundle, fix_list, lighting_proposed, override_limit_kmh, season)

    overrides = {
        "vehicle": vehicle,
        "hour": hour,
        "weather": weather,
        "season": season,
        "driver": driver,
        "view": view,
        "lighting_proposed": lighting_proposed,
        "proposed_fixes": fix_list,
        "override_limit_kmh": override_limit_kmh,
        "progressive_layout": progressive_layout,
    }
    spec = build_simulation_spec(bundle["case"], bundle["result"], overrides=overrides, whatif_res=wi_res, severity_res=sev_res)
    return {"status": info["status"], "missing_hard": info["missing_hard"], "missing_soft": info["missing_soft"], **spec}


@router.post("/case/{case_id}/simulation/run")
@requires_tab("simulation")
def post_case_simulation_run(case_id: str, req: SimulationRunRequest) -> Dict[str, Any]:
    _ensure_artifacts_ready()
    bundle = _get_scored_bundle(case_id)
    spec = build_simulation_spec(
        bundle["case"],
        bundle["result"],
        overrides=req.model_dump(exclude={"use_proposed", "post_to_chat"}),
    )
    run_out = run_reference_simulation(
        spec,
        use_proposed=req.use_proposed,
        proposed_fixes=req.proposed_fixes,
        override_limit_kmh=req.override_limit_kmh,
    )
    if req.post_to_chat:
        sm = run_out["summary"]
        msg = (
            f"Simulation run scorecard ({spec['scenario']['vehicle']}, {spec['scenario']['weather']}, "
            f"hour {spec['scenario']['hour']}): distance {sm['distance_m']} m, "
            f"over safe speed {sm['pct_time_over_safe_speed']}%, max overspeed {sm['max_overspeed_kmh']} km/h, "
            f"hard brakes {sm['hard_brake_count']}, min stopping margin {sm['min_stopping_margin_m']} m, "
            f"near misses {sm['near_miss_count']}."
        )
        session_store.append_message(bundle["session_id"], "assistant", msg, "simulation_run")
    return {"case_id": case_id, "scenario": spec["scenario"], **run_out}


@router.post("/session/{session_id}/budget")
def post_session_budget(session_id: str, req: SessionBudgetRequest) -> Dict[str, Any]:
    _ensure_artifacts_ready()
    sess = session_store.get_or_create_session(session_id)
    twins = [r["twin"] for r in sess.get("results", {}).values() if r.get("scored")]
    if not twins:
        return {"status": "locked", "missing_hard": ["scored_case"], "result": None}
    b_res = optimize_budget(
        twins,
        budget_inr=req.budget_inr,
        focus=req.focus,
        mode=req.mode,
        rank_by_lifecycle=req.rank_by_lifecycle,
    )
    return {"status": "ready", "missing_hard": [], "missing_soft": [], **b_res}


@router.post("/case/{case_id}/segments")
def add_or_replace_segments(case_id: str, segments: List[Dict[str, Any]]) -> Dict[str, Any]:
    _ensure_artifacts_ready()
    bundle = session_store.get_case_bundle(case_id)
    if not bundle:
        raise HTTPException(status_code=404, detail=f"Case {case_id} not found")
    bundle["case"]["segments"] = segments
    res = run_case(bundle["case"])
    session_store.save_case_direct(bundle["session_id"], res["case"], res)
    return res


@router.patch("/case/{case_id}/segments/{segment_id}")
def patch_segment(case_id: str, segment_id: str, edits: Dict[str, Any]) -> Dict[str, Any]:
    _ensure_artifacts_ready()
    bundle = session_store.get_case_bundle(case_id)
    if not bundle:
        raise HTTPException(status_code=404, detail=f"Case {case_id} not found")
    segs = bundle["case"].get("segments", [])
    for seg in segs:
        if seg.get("segment_id") == segment_id:
            seg.update(edits)
            break
    res = run_case(bundle["case"])
    session_store.save_case_direct(bundle["session_id"], res["case"], res)
    return res


@router.get("/data_provenance")
def get_data_provenance() -> Dict[str, Any]:
    return load_data_provenance()


@router.get("/registry")
def get_registry(section: Optional[str] = Query(None)) -> Dict[str, Any]:
    reg = load_field_registry()
    fields = reg["fields"]
    if section:
        fields = [f for f in fields if f["section"] == section.upper()]
    return {"sections": reg["sections"], "fields": fields}


@router.post("/severity")
def post_ad_hoc_severity(req: SeverityRequest) -> Dict[str, Any]:
    ctx = _ensure_artifacts_ready()
    res = predict_crash_severity(ctx["severity_bundle"], req.model_dump())
    return {"as_of_year": store.as_of_year, **res, "tags": {"prob_fatal_or_serious": "Calculated"}}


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
    return {"status": "saved", "as_of_year": store.as_of_year, **data, "tags": {"village_peak_windows": "Assumed"}}
