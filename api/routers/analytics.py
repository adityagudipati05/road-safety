"""Budget optimization, chart payloads with traceable captions, and severity endpoint."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query

from api.schemas import BudgetRequest, SeverityRequest
from api.store import store
from engine.budget_planner import optimize_budget
from ml.severity_model import predict_crash_severity

router = APIRouter(prefix="/api", tags=["analytics"])


@router.post("/budget")
def post_budget(req: BudgetRequest) -> Dict[str, Any]:
    res = optimize_budget(
        store.twins,
        budget_inr=req.budget_inr,
        state=req.state,
        road_class=req.road_class,
        focus=req.focus,
        mode=req.mode,
    )
    return {"as_of_year": store.as_of_year, **res, "tags": {"budget_split": "Suggested", "estimated_crashes_avoided_yr": "Assumed"}}


@router.post("/severity")
def post_severity(req: SeverityRequest) -> Dict[str, Any]:
    if store.severity_bundle is None:
        raise HTTPException(status_code=503, detail="Severity model not loaded")
    res = predict_crash_severity(store.severity_bundle, req.model_dump())
    return {"as_of_year": store.as_of_year, **res, "tags": {"prob_fatal_or_serious": "Calculated"}}


@router.get("/charts/{name}")
def get_chart_data(
    name: str,
    state: Optional[str] = Query(None),
    road_class: Optional[str] = Query(None),
    mode: str = Query("dry", pattern="^(dry|monsoon)$"),
) -> Dict[str, Any]:
    twins = store.twins
    if state and state != "ALL":
        twins = [t for t in twins if t["road"]["state"] == state]
    if road_class and road_class != "ALL":
        twins = [t for t in twins if t["road"]["road_class"] == road_class]

    if name == "top10_risky":
        key = "monsoon_risk_score" if mode == "monsoon" else "risk_score"
        pkey = "monsoon_prob" if mode == "monsoon" else "risk_prob"
        top10 = sorted(twins, key=lambda t: (-t["risk"][key], -t["risk"][pkey]))[:10]
        items = [
            {
                "stretch_id": t["stretch_id"],
                "display_name": t["display_name"],
                "risk_score": t["risk"][key],
                "risk_prob": t["risk"][pkey],
                "reason_short": t["reasons"]["reason_text"],
            }
            for t in top10
        ]
        top_item = items[0] if items else None
        caption = (
            f"{top_item['display_name']} ranks highest at {top_item['risk_score']}/100 ({top_item['risk_prob']*100:.1f}% prob)."
            if top_item
            else "No stretches match current filters."
        )
        return {"as_of_year": store.as_of_year, "items": items, "caption": caption, "tags": {"risk_score": "Calculated"}}

    if name == "crashes_by_hour":
        by_hour = store.severity_summary.get("by_hour", [])
        if not by_hour:
            return {"as_of_year": store.as_of_year, "items": [], "caption": "No hourly crash data available.", "tags": {"by_hour": "Measured"}}
        night_hours = [h for h in by_hour if h["hour"] >= 19 or h["hour"] <= 4]
        tot_deaths = max(sum(h["deaths"] for h in by_hour), 1)
        night_deaths = sum(h["deaths"] for h in night_hours)
        night_pct = round(100.0 * night_deaths / tot_deaths, 1)
        peak = max(by_hour, key=lambda h: h["fatal_serious"])
        caption = (
            f"Fatal/serious crashes peak at {peak['hour']:02d}:00 ({peak['fatal_serious']} severe crashes); "
            f"night hours (19:00-04:00) account for {night_pct}% of all deaths ({night_deaths:,} of {tot_deaths:,})."
        )
        return {"as_of_year": store.as_of_year, "items": by_hour, "caption": caption, "tags": {"items": "Measured"}}

    if name == "severity_by_condition":
        cr = store.severity_summary.get("condition_rates", {})
        items = [
            {"pair": "Light", "condition": "Day", "fatal_serious_pct": cr.get("day_pct", 0)},
            {"pair": "Light", "condition": "Night", "fatal_serious_pct": cr.get("night_pct", 0)},
            {"pair": "Surface", "condition": "Dry", "fatal_serious_pct": cr.get("dry_pct", 0)},
            {"pair": "Surface", "condition": "Wet", "fatal_serious_pct": cr.get("wet_pct", 0)},
        ]
        caption = (
            f"Night crashes are {cr.get('night_vs_day_ratio', 1)}x more likely to be fatal/serious than day "
            f"({cr.get('night_pct', 0)}% vs {cr.get('day_pct', 0)}%); wet is {cr.get('wet_pct', 0)}% vs dry {cr.get('dry_pct', 0)}%."
        )
        return {"as_of_year": store.as_of_year, "items": items, "rates": cr, "caption": caption, "tags": {"items": "Measured"}}

    if name == "crash_heatmap":
        hm = store.severity_summary.get("heatmap", [])
        day_names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        enriched = [{**r, "day_name": day_names[r["day_of_week"]]} for r in hm]
        peak_cell = max(enriched, key=lambda r: r["fatal_serious"]) if enriched else None
        caption = (
            f"Peak severe crash slot: {peak_cell['day_name']} at {peak_cell['hour']:02d}:00 "
            f"({peak_cell['fatal_serious']} fatal/serious crashes)."
            if peak_cell
            else "No heatmap data."
        )
        return {"as_of_year": store.as_of_year, "items": enriched, "caption": caption, "tags": {"items": "Measured"}}

    if name == "stacked_crashes":
        top12 = sorted(twins, key=lambda t: (-t["history"]["crashes_total"], -t["risk"]["risk_score"]))[:12]
        items = [
            {
                "stretch_id": t["stretch_id"],
                "display_name": t["display_name"],
                "fatal": t["history"]["fatal_crashes"],
                "serious": t["history"]["serious_crashes"],
                "slight": t["history"]["minor_crashes"],
                "total": t["history"]["crashes_total"],
            }
            for t in top12
        ]
        lead = items[0] if items else None
        caption = (
            f"Top crash-count stretch {lead['display_name']} recorded {lead['total']} crashes "
            f"({lead['fatal']} fatal, {lead['serious']} serious, {lead['slight']} slight) in {store.as_of_year}."
            if lead
            else "No crash data."
        )
        return {"as_of_year": store.as_of_year, "items": items, "caption": caption, "tags": {"items": "Measured"}}

    if name == "road_user_pie":
        by_veh = store.severity_summary.get("by_vehicle", [])
        tot = max(sum(v["crashes"] for v in by_veh), 1)
        items = [
            {
                "road_user": v["primary_vehicle"].replace("_", " ").title(),
                "raw_key": v["primary_vehicle"],
                "crashes": v["crashes"],
                "share_pct": round(100.0 * v["crashes"] / tot, 1),
                "fatal_serious_pct": v["fatal_serious_pct"],
            }
            for v in by_veh
        ]
        top_u = items[0] if items else None
        caption = (
            f"{top_u['road_user']} accounts for the largest crash share at {top_u['share_pct']}% "
            f"({top_u['crashes']:,} crashes, {top_u['fatal_serious_pct']}% fatal/serious)."
            if top_u
            else "No vehicle breakdown."
        )
        return {"as_of_year": store.as_of_year, "items": items, "caption": caption, "tags": {"items": "Measured"}}

    if name == "monsoon_shifts":
        jumps = sorted(twins, key=lambda t: (-t["risk"]["monsoon_rank_jump"], -t["risk"]["monsoon_risk_score"]))[:15]
        items = [
            {
                "stretch_id": t["stretch_id"],
                "display_name": t["display_name"],
                "dry_risk_score": t["risk"]["risk_score"],
                "monsoon_risk_score": t["risk"]["monsoon_risk_score"],
                "rank_jump": t["risk"]["monsoon_rank_jump"],
                "wet_crashes": t["history"]["wet_crashes"],
                "drainage_poor": t["road"]["drainage_poor"],
            }
            for t in jumps
        ]
        traps_count = sum(1 for t in twins if t["monsoon"]["is_monsoon_trap"])
        top_j = items[0] if items else None
        caption = (
            f"{traps_count} stretches jump >=200 rank places in Monsoon Mode; "
            f"biggest shift: {top_j['display_name']} (+{top_j['rank_jump']} ranks, {top_j['dry_risk_score']}->{top_j['monsoon_risk_score']})."
            if top_j
            else "No monsoon shifts found."
        )
        return {"as_of_year": store.as_of_year, "items": items, "monsoon_traps_count": traps_count, "caption": caption, "tags": {"items": "Assumed"}}

    raise HTTPException(status_code=404, detail=f"Unknown chart '{name}'")
