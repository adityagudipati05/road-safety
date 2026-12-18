"""Deterministic IRC-inspired surface recommendation engine + verified explanation."""

from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Any, Dict, List

import yaml

from engine.llm_client import generate_surface_explanation_groq

ROOT = Path(__file__).resolve().parent.parent
CFG_PATH = ROOT / "config" / "surfaces.yaml"


_SURFACE_CFG_CACHE: Dict[str, Any] | None = None


def load_surface_config() -> Dict[str, Any]:
    global _SURFACE_CFG_CACHE
    if _SURFACE_CFG_CACHE is None:
        with open(CFG_PATH, "r", encoding="utf-8") as f:
            _SURFACE_CFG_CACHE = yaml.safe_load(f)
    return _SURFACE_CFG_CACHE


def _format_surface_template(
    top: Dict[str, Any],
    runner_up: Dict[str, Any] | None,
    inputs: Dict[str, Any],
    rules_fired: List[str],
) -> str:
    """Deterministic explanation quoting only values present in `inputs` and `rules_fired`."""
    hv_pct = int(round(inputs["heavy_vehicle_share"] * 100))
    rain_mm = int(round(inputs["annual_rainfall_mm"]))
    aadt_val = int(round(inputs["aadt"]))
    reasons_str = "; ".join(rules_fired[:3]) if rules_fired else "general traffic and drainage profile"

    text = (
        f"{top['name']} is ranked #1 ({top['irc_reference']}) based on: {reasons_str} "
        f"(heavy vehicles {hv_pct}%, AADT {aadt_val:,}, annual rainfall {rain_mm} mm)."
    )
    if runner_up:
        text += (
            f" Alternative: {runner_up['name']} ({runner_up['relative_capex']} capex) — "
            f"{runner_up['design_life_note']}."
        )
    return text


def verify_explanation_numbers(
    text: str,
    allowed_inputs: Dict[str, Any],
    rules_fired: List[str] | None = None,
    shortlist: List[Dict[str, Any]] | None = None,
) -> bool:
    """Ensure any text only quotes numbers traceable to inputs, rules_fired, or shortlist labels."""
    allowed_nums = {"1"}  # rank #1
    for val in allowed_inputs.values():
        if isinstance(val, (int, float)):
            allowed_nums.add(str(int(round(val))))
            allowed_nums.add(str(round(val, 1)))
            allowed_nums.add(str(int(round(val * 100))))
    for r in rules_fired or []:
        for n in re.findall(r"\b\d+(?:\.\d+)?\b", str(r).replace(",", "")):
            allowed_nums.add(n)
    for s in shortlist or []:
        for field in ("irc_reference", "name"):
            for n in re.findall(r"\b\d+(?:\.\d+)?\b", str(s.get(field, "")).replace(",", "")):
                allowed_nums.add(n)
    found = re.findall(r"\b\d+(?:\.\d+)?\b", text.replace(",", ""))
    return all(num in allowed_nums for num in found)


def recommend_surfaces(
    stretch: Dict[str, Any],
    budget_tier: str = "moderate",
    cfg: Dict[str, Any] | None = None,
    llm_text_override: str | None = None,
    use_llm: bool = False,
) -> Dict[str, Any]:
    """Rank pavement surface options deterministically and return rules fired + safe explanation."""
    cfg = cfg or load_surface_config()
    th = cfg["thresholds"]

    def _num(key: str, default: float) -> float:
        v = stretch.get(key)
        if v is None or (isinstance(v, float) and math.isnan(v)):
            return default
        return float(v)

    heavy = _num("heavy_vehicle_share", 0.18)
    aadt = _num("aadt", 3500.0)
    rain = _num("annual_rainfall_mm", 950.0)
    drain_poor = bool(int(_num("drainage_poor", 0.0)))
    waterlogging = drain_poor and (rain >= float(th["heavy_rainfall_mm"]))
    road_class = str(stretch.get("road_class") or "DR")
    terrain = str(stretch.get("terrain") or "plain")
    posted = _num("posted_speed_limit_kmh", 60.0)
    is_curve = bool(int(_num("is_curve", 0.0)))
    village = bool(int(_num("village_crossing", 0.0)))
    crashes_tot = max(_num("crashes_total", 0.0), 1.0)
    wet_share = _num("wet_crashes", 0.0) / crashes_tot
    state = str(stretch.get("state") or "")
    hot_climate = state in ("Rajasthan", "Gujarat", "Telangana", "Andhra Pradesh", "Madhya Pradesh", "Maharashtra")

    scores: Dict[str, float] = {
        "concrete": 20.0,
        "high_friction_surfacing": 20.0,
        "bitumen": 40.0,
        "plastic_modified_bitumen": 15.0,
        "paver_block": 0.0,
    }
    rules_fired: List[str] = []

    if heavy >= float(th["high_heavy_share"]):
        scores["concrete"] += 35.0
        scores["bitumen"] -= 5.0
        rules_fired.append(f"Heavy vehicle share >= {int(th['high_heavy_share']*100)}% favors rigid concrete")

    if waterlogging:
        scores["concrete"] += 35.0
        scores["bitumen"] -= 15.0
        rules_fired.append("Poor drainage + high rainfall indicates waterlogging risk (concrete preferred over standard bitumen)")
    elif drain_poor:
        scores["concrete"] += 15.0
        rules_fired.append("Poor roadside drainage increases moisture damage risk")

    if aadt >= float(th["high_aadt"]):
        scores["concrete"] += 20.0
        rules_fired.append(f"High traffic (AADT >= {int(th['high_aadt']):,}) supports long-life pavement")

    if is_curve and (wet_share >= float(th["high_wet_share"]) or rain >= float(th["heavy_rainfall_mm"])):
        scores["high_friction_surfacing"] += 60.0
        rules_fired.append("Skid-prone curve with wet crash/rain exposure triggers HFST / micro-surfacing")
    elif is_curve:
        scores["high_friction_surfacing"] += 30.0
        rules_fired.append("Horizontal curve benefits from higher surface macro-texture")

    if budget_tier == "tight" or aadt <= float(th["tight_budget_max_aadt"]):
        scores["bitumen"] += 25.0
        if not waterlogging:
            rules_fired.append("Moderate traffic / tight budget favors conventional bitumen for upfront economy & easy repair")

    if hot_climate and road_class in ("SH", "DR") and not waterlogging:
        scores["plastic_modified_bitumen"] += 30.0
        rules_fired.append("Warm-climate SH/DR corridor eligible for plastic-modified bitumen (durability claims require field evidence)")

    # Paver block rule: village streets + low speed only; NEVER on highways (NH/SH)
    if road_class in ("NH", "SH") or posted > float(th["low_speed_village_kmh"]):
        scores["paver_block"] = -999.0
        rules_fired.append("Paver blocks excluded (never used on NH/SH or high-speed roads)")
    elif village and posted <= float(th["low_speed_village_kmh"]):
        scores["paver_block"] += 45.0
        rules_fired.append("Low-speed village district road eligible for interlocking paver blocks")

    meta_by_id = {s["id"]: s for s in cfg["surfaces"]}
    ranked = []
    for sid, sc in sorted(scores.items(), key=lambda kv: kv[1], reverse=True):
        if sc < 0:
            continue
        item = dict(meta_by_id[sid])
        item["rule_score"] = round(sc, 1)
        ranked.append(item)

    inputs_summary = {
        "heavy_vehicle_share": round(heavy, 3),
        "aadt": round(aadt, 0),
        "annual_rainfall_mm": round(rain, 0),
        "drainage_poor": drain_poor,
        "waterlogging_risk": waterlogging,
        "road_class": road_class,
        "terrain": terrain,
        "posted_speed_limit_kmh": int(round(posted)),
        "is_curve": is_curve,
        "wet_share": round(wet_share, 3),
        "budget_tier": budget_tier,
    }

    template_text = _format_surface_template(
        ranked[0], ranked[1] if len(ranked) > 1 else None, inputs_summary, rules_fired
    )
    explanation = template_text
    explanation_source = "deterministic-template"

    candidate_llm = llm_text_override
    if candidate_llm is None and use_llm:
        candidate_llm = generate_surface_explanation_groq(inputs_summary, ranked, rules_fired)
        if candidate_llm is None:
            explanation_source = "deterministic-template (Groq offline/unavailable)"

    if candidate_llm:
        if verify_explanation_numbers(candidate_llm, inputs_summary, rules_fired, ranked):
            explanation = candidate_llm
            explanation_source = "groq-llm-verified" if use_llm and llm_text_override is None else "llm-verified"
        else:
            explanation_source = "deterministic-template (LLM text rejected by number check)"

    return {
        "shortlist": ranked,
        "recommended_surface": ranked[0],
        "rules_fired": rules_fired,
        "inputs": inputs_summary,
        "explanation": explanation,
        "explanation_source": explanation_source,
        "disclaimer": cfg["disclaimer"],
        "tag": "Suggested",
    }
