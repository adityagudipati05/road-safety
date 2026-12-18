"""Loads config/feature_registry.yaml and normalizes multilingual digits/units."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List
import yaml

ROOT = Path(__file__).resolve().parent.parent
REGISTRY_PATH = ROOT / "config" / "feature_registry.yaml"

_REG_CACHE: Dict[str, Any] | None = None

DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")
TELUGU_DIGITS = str.maketrans("౦౧౨౩౪౫౬౭౮౯", "0123456789")


def normalize_digits(text: str) -> str:
    return text.translate(DEVANAGARI_DIGITS).translate(TELUGU_DIGITS)


def load_field_registry() -> Dict[str, Any]:
    global _REG_CACHE
    if _REG_CACHE is None:
        with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
            _REG_CACHE = yaml.safe_load(f)
    return _REG_CACHE


def get_fields_map() -> Dict[str, Dict[str, Any]]:
    return {f["name"]: f for f in load_field_registry()["fields"]}


def get_extractor_schema_json() -> str:
    reg = load_field_registry()
    schema = {}
    for f in reg["fields"]:
        entry: Dict[str, Any] = {"type": f["type"], "section": f["section"]}
        if f.get("unit"):
            entry["unit"] = f["unit"]
        if f.get("allowed"):
            entry["allowed"] = f["allowed"]
        if f.get("min") is not None:
            entry["min"] = f["min"]
            entry["max"] = f["max"]
        schema[f["name"]] = entry
    return json.dumps(schema, indent=2)
