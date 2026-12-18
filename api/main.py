"""FastAPI application entrypoint for Road Safety Digital Twin."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any, Dict

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.routers import chat, explorer, models
from api.store import store
from engine.llm_client import get_llm_status
from ml.provenance import load_data_provenance


@asynccontextmanager
async def lifespan(_app: FastAPI):
    store.load()
    yield


app = FastAPI(
    title="Road Safety Digital Twin API",
    version="2.0.0",
    description="Intake-First Chatbot & Budget-to-Action Planner for Rural Roads",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(chat.router)
app.include_router(explorer.router)
app.include_router(models.router)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    if not store.loaded:
        store.load()
    prov = load_data_provenance()
    thresholds = store.configs.get("app", {}).get("thresholds", {})
    return {
        "status": "ok",
        "loaded": store.loaded,
        "stretches_count": len(store.twins),
        "as_of_year": store.as_of_year,
        "model_version": store.model_registry.get("model_version", "unknown"),
        "data_provenance": prov,
        "thresholds": thresholds,
        "llm_status": get_llm_status(),
        "tags": {"status": "Measured"},
    }
