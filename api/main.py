"""FastAPI application entrypoint for Road Safety Digital Twin."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any, Dict

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.routers import analytics, models, stretches
from api.store import store
from engine.llm_client import get_llm_status


@asynccontextmanager
async def lifespan(_app: FastAPI):
    store.load()
    yield


app = FastAPI(
    title="Road Safety Digital Twin API",
    version="1.0.0",
    description="Budget-to-Action Planner for Rural Roads (Simulated Data, Seed 2026)",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(stretches.router)
app.include_router(analytics.router)
app.include_router(models.router)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    if not store.loaded:
        store.load()
    return {
        "status": "ok",
        "loaded": store.loaded,
        "stretches_count": len(store.twins),
        "as_of_year": store.as_of_year,
        "model_version": store.model_registry.get("model_version", "unknown"),
        "llm_status": get_llm_status(),
        "tags": {"status": "Measured"},
    }
