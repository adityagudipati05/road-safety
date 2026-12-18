"""Optional Groq LLM client with strict prompt, .env loading, and deterministic fallback."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
import yaml

ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = ROOT / ".env"
APP_CFG_PATH = ROOT / "config" / "app.yaml"


def _load_dotenv_if_present() -> None:
    if not ENV_PATH.exists():
        return
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        k, v = stripped.split("=", 1)
        key = k.strip()
        val = v.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


def get_llm_config() -> Dict[str, Any]:
    _load_dotenv_if_present()
    with open(APP_CFG_PATH, "r", encoding="utf-8") as f:
        return yaml.safe_load(f).get("llm", {})


def get_llm_status() -> Dict[str, Any]:
    """Return sanitized LLM hierarchy status (never exposes the raw API key)."""
    cfg = get_llm_config()
    env_var = str(cfg.get("api_key_env", "GROQ_API_KEY"))
    key_val = os.environ.get(env_var, "").strip()
    configured = bool(key_val) and key_val != "your_groq_api_key_here"
    return {
        "enabled": bool(cfg.get("enabled", False)),
        "provider": str(cfg.get("provider", "groq")),
        "model_name": str(cfg.get("model_name", "openai/gpt-oss-20b")),
        "fallback_model_name": str(cfg.get("fallback_model_name", "openai/gpt-oss-120b")),
        "api_key_env": env_var,
        "key_configured": configured,
        "strict_number_verification": bool(cfg.get("strict_number_verification", True)),
        "hierarchy": [
            "1. Deterministic rules & physics formulas decide shortlist/targets",
            "2. Groq LLM (optional) phrases explanation or proposes JSON edits",
            "3. Number & Pydantic validator verifies zero invented figures/bounds",
            "4. Deterministic template fallback if offline, disabled, or rejected",
        ],
    }


def _call_groq_chat(messages: List[Dict[str, str]], max_tokens: int = 1500) -> Optional[str]:
    cfg = get_llm_config()
    if not cfg.get("enabled", False):
        return None

    env_var = str(cfg.get("api_key_env", "GROQ_API_KEY"))
    api_key = os.environ.get(env_var, "").strip()
    if not api_key or api_key == "your_groq_api_key_here":
        return None

    endpoint = str(cfg.get("endpoint", "https://api.groq.com/openai/v1/chat/completions"))
    timeout_s = float(cfg.get("timeout_s", 8.0))
    temperature = float(cfg.get("temperature", 0.1))
    models_to_try = [
        str(cfg.get("model_name", "openai/gpt-oss-20b")),
        str(cfg.get("fallback_model_name", "openai/gpt-oss-120b")),
    ]

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "User-Agent": "RoadSafetyDigitalTwin/1.0",
    }

    for model in models_to_try:
        try:
            payload = {
                "model": model,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
            }
            resp = httpx.post(endpoint, headers=headers, json=payload, timeout=timeout_s)
            if resp.status_code == 200:
                data = resp.json()
                text = data["choices"][0]["message"]["content"].strip()
                if text:
                    return text
        except Exception:
            continue
    return None


def generate_surface_explanation_groq(
    inputs: Dict[str, Any],
    shortlist: List[Dict[str, Any]],
    rules_fired: List[str],
) -> Optional[str]:
    """Ask Groq LLM to phrase surface recommendation strictly from structured inputs & rules."""
    shortlist_compact = [
        {
            "rank": idx + 1,
            "name": s["name"],
            "irc_reference": s["irc_reference"],
            "relative_capex": s["relative_capex"],
            "note": s["design_life_note"],
        }
        for idx, s in enumerate(shortlist[:3])
    ]
    prompt = (
        "Explain only from the INPUTS, SHORTLIST and RULES_FIRED below. "
        "Quote only figures present. Do not add recommendations or invent numbers. "
        "Keep it to 2-3 concise sentences for a district road engineer.\n\n"
        f"INPUTS: {json.dumps(inputs)}\n"
        f"SHORTLIST: {json.dumps(shortlist_compact)}\n"
        f"RULES_FIRED: {json.dumps(rules_fired)}"
    )
    return _call_groq_chat(
        [
            {"role": "system", "content": "You are a concise road-safety engineering summarizer. Never invent numbers or new recommendations."},
            {"role": "user", "content": prompt},
        ],
        max_tokens=1500,
    )


def propose_whatif_params_groq(twin_summary: Dict[str, Any], goal: str) -> Optional[Dict[str, Any]]:
    """Ask Groq LLM for structured JSON parameter edits (subsequently checked by validator.py)."""
    prompt = (
        "Return ONLY a valid JSON object (no markdown) proposing realistic low-cost edits from these allowed keys: "
        "posted_speed_limit_kmh (20-120), street_lit (0 or 1), shoulder_paved (0 or 1), "
        "has_solar_studs (0 or 1), has_chevrons (0 or 1), has_rumble_strips (0 or 1), has_speed_signs (0 or 1).\n"
        f"GOAL: {goal}\n"
        f"CURRENT_STRETCH: {json.dumps(twin_summary)}"
    )
    raw = _call_groq_chat(
        [
            {"role": "system", "content": "Output strictly a single JSON object with only the allowed integer/float keys."},
            {"role": "user", "content": prompt},
        ],
        max_tokens=1500,
    )
    if not raw:
        return None
    try:
        cleaned = raw.strip().strip("`")
        if cleaned.startswith("json"):
            cleaned = cleaned[4:].strip()
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def chat_json(system_prompt: str, user_text: str, max_tokens: int = 1500) -> Optional[Dict[str, Any]]:
    """Call configured LLM expecting strictly one JSON object response."""
    raw = _call_groq_chat(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_text},
        ],
        max_tokens=max_tokens,
    )
    if not raw:
        return None
    try:
        cleaned = raw.strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.strip("`")
            if cleaned.startswith("json"):
                cleaned = cleaned[4:].strip()
        # Extract outermost JSON object if wrapped
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end > start:
            cleaned = cleaned[start : end + 1]
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def narrate_text(system_prompt: str, payload_json: str, max_tokens: int = 1200) -> Optional[str]:
    """Call configured LLM to phrase prose strictly from structured payload JSON."""
    return _call_groq_chat(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": payload_json},
        ],
        max_tokens=max_tokens,
    )
