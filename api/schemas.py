"""Pydantic request and response schemas for the Road Safety Digital Twin API."""

from __future__ import annotations

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class WhatIfRequest(BaseModel):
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


class BudgetRequest(BaseModel):
    budget_inr: float = Field(1000000.0, ge=0, le=500000000.0)
    state: Optional[str] = None
    road_class: Optional[str] = None
    focus: str = Field("overall", pattern="^(overall|vru|night|monsoon)$")
    mode: str = Field("dry", pattern="^(dry|monsoon)$")


class SeverityRequest(BaseModel):
    hour: int = Field(22, ge=0, le=23)
    light: str = "night"
    weather: str = "clear"
    road_surface: str = "dry"
    day_of_week: int = Field(5, ge=0, le=6)
    month: int = Field(7, ge=1, le=12)
    primary_vehicle: str = "two_wheeler"
    cause: str = "over_speeding"
    road_class: str = "NH"
    terrain: str = "plain"
    is_curve: bool = True
    street_lit: bool = False
    posted_speed_limit_kmh: float = Field(80.0, ge=20, le=120)
    junction_count: int = Field(1, ge=0, le=20)
    village_crossing: bool = False


class VillageWindow(BaseModel):
    label: str
    start_hour: int = Field(..., ge=0, le=23)
    end_hour: int = Field(..., ge=0, le=23)
    suggested_speed_kmh: int = Field(..., ge=20, le=80)
    days: Optional[List[str]] = None


class LocalOverridesPayload(BaseModel):
    village_peak_windows: List[VillageWindow]
    notes: str = ""
