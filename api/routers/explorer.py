"""Step 9: Training Data Explorer routes (/api/explorer/* — corpus inspection only, never user cases)."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query

from api.routers.analytics import get_chart_data
from api.routers.stretches import get_followup, get_stretch_detail, get_summary, list_stretches

router = APIRouter(prefix="/api/explorer", tags=["training-data-explorer"])

EXPLORER_NOTICE = "Training Data Explorer: these are the historical/simulated training corpus records, NOT your described road case."


@router.get("/summary")
def explorer_summary(
    state: Optional[str] = Query(None),
    road_class: Optional[str] = Query(None),
    mode: str = Query("dry", pattern="^(dry|monsoon)$"),
) -> Dict[str, Any]:
    res = get_summary(state=state, road_class=road_class, mode=mode)
    return {**res, "explorer_notice": EXPLORER_NOTICE}


@router.get("/stretches")
def explorer_stretches(
    state: Optional[str] = Query(None),
    road_class: Optional[str] = Query(None),
    mode: str = Query("dry", pattern="^(dry|monsoon)$"),
    sort: str = Query("risk"),
    search: Optional[str] = Query(None),
    vru_only: bool = Query(False),
    fog_only: bool = Query(False),
    monsoon_traps_only: bool = Query(False),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    res = list_stretches(
        state=state,
        road_class=road_class,
        mode=mode,
        sort=sort,
        search=search,
        vru_only=vru_only,
        fog_only=fog_only,
        monsoon_traps_only=monsoon_traps_only,
        limit=limit,
        offset=offset,
    )
    return {**res, "explorer_notice": EXPLORER_NOTICE}


@router.get("/stretch/{stretch_id}")
def explorer_stretch(stretch_id: str) -> Dict[str, Any]:
    res = get_stretch_detail(stretch_id)
    return {**res, "explorer_notice": EXPLORER_NOTICE}


@router.get("/charts/{name}")
def explorer_chart(
    name: str,
    state: Optional[str] = Query(None),
    road_class: Optional[str] = Query(None),
    mode: str = Query("dry", pattern="^(dry|monsoon)$"),
) -> Dict[str, Any]:
    res = get_chart_data(name=name, state=state, road_class=road_class, mode=mode)
    return {**res, "explorer_notice": EXPLORER_NOTICE}


@router.get("/followup/{stretch_id}")
def explorer_followup(stretch_id: str) -> Dict[str, Any]:
    res = get_followup(stretch_id)
    return {**res, "explorer_notice": EXPLORER_NOTICE}
