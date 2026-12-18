"""Step 8: Deterministic + Verified LLM Narrator/Composer (§5.5, §5.6)."""

from __future__ import annotations

import json
import re
from typing import Any, Dict, List

from engine.llm_client import get_llm_status, narrate_text


def verify_numbers(text: str, payload: Any) -> bool:
    """Ensure every numeric token in LLM prose exists in the structured payload JSON (allows rounded forms)."""
    allowed = set()

    def _collect(obj: Any) -> None:
        if isinstance(obj, bool):
            return
        if isinstance(obj, (int, float)):
            if obj != obj:
                return
            allowed.add(str(obj))
            allowed.add(str(int(round(obj))))
            allowed.add(f"{obj:.1f}")
            allowed.add(f"{obj:.2f}")
            allowed.add(f"{abs(obj):.1f}")
            allowed.add(f"{abs(obj):.2f}")
            allowed.add(str(int(round(obj * 100))))
            allowed.add(f"{obj * 100:.1f}")
            allowed.add(f"{obj / 100000.0:.2f}")
            allowed.add(f"{obj / 100000.0:.1f}")
        elif isinstance(obj, dict):
            for v in obj.values():
                _collect(v)
        elif isinstance(obj, list):
            for v in obj:
                _collect(v)
        elif isinstance(obj, str):
            for tok in re.findall(r"\b\d+(?:\.\d+)?\b", obj.replace(",", "")):
                allowed.add(tok)

    _collect(payload)
    # Strip standard common non-metric digits like step indices or ignore empty
    found = re.findall(r"\b\d+(?:\.\d+)?\b", text.replace(",", ""))
    return all(tok in allowed for tok in found)


def compose_deterministic_reply(
    intent: str,
    case: Dict[str, Any],
    case_result: Dict[str, Any] | None,
    diff: Dict[str, Any] | None = None,
    whatif_res: Dict[str, Any] | None = None,
    budget_res: Dict[str, Any] | None = None,
    warnings: List[str] | None = None,
) -> str:
    """Build structured plain-language summary strictly from computed outputs."""
    parts: List[str] = []

    if warnings:
        parts.append("Validation notes: " + "; ".join(warnings))

    if intent == "out_of_scope":
        return (
            "I am a rural road-safety digital twin assistant. Describe a road stretch "
            "(road class, length, terrain, speed limit, curves, lighting, potholes, or crash counts) "
            "and I will score its risk and recommend low-cost fixes."
        )

    if whatif_res is not None:
        b = whatif_res["before"]["risk_score"]
        ac = whatif_res["after_config_authoritative"]["risk_score"]
        am = whatif_res["after_model_rescore"]["risk_score"]
        cost_l = whatif_res["estimated_cost_inr"] / 100000.0
        parts.append(
            f"What-If comparison: current risk {b}/100 -> estimated {ac}/100 under Assumed config effects "
            f"(model re-score: {am}/100), estimated cost ₹{cost_l:.2f}L."
        )
        return " ".join(parts)

    if budget_res is not None:
        return budget_res.get("caption", "Budget optimization complete.")

    if not case_result:
        return "Tell me about the road in your own words, or choose section-by-section intake."

    intake = case_result["intake"]
    twin = case_result["twin"]
    fields = case_result["case"]["fields"]
    stated_names = [k.replace("_", " ") for k, v in fields.items() if v.get("value") is not None and v.get("source") in ("Stated", "Inferred")]
    parts.append(
        f"Understood {len(stated_names)} inputs ({', '.join(stated_names[:6])}{'...' if len(stated_names) > 6 else ''}). "
        f"Intake progress: {intake['overall_pct']}% ({intake['stage']})."
    )

    if diff:
        parts.append(
            f"Updated summary: risk {diff['old_score']} -> {diff['new_score']}/100"
            + (f", safe speed {diff['old_safe']} -> {diff['new_safe']} km/h." if diff.get("new_safe") else ".")
        )

    if not case_result["scored"]:
        qs = [q["question"] for q in case_result.get("next_questions", [])[:3]]
        if qs:
            parts.append("To unlock risk scoring, please share: " + " | ".join(qs))
        return " ".join(parts)

    r = twin["risk"]
    p10_pct = round((r.get("risk_prob_p10") or r["risk_prob"]) * 100, 1)
    p50_pct = round(r["risk_prob"] * 100, 1)
    p90_pct = round((r.get("risk_prob_p90") or r["risk_prob"]) * 100, 1)
    parts.append(
        f"Risk score: {r['risk_score']}/100 (median {p50_pct}%, p10–p90 interval {p10_pct}%–{p90_pct}%, "
        f"variant M-{r['variant_used']}, confidence {r['confidence']['label']})."
    )

    comp = r.get("comparables") or {}
    if comp.get("n"):
        parts.append(comp["message"])

    if twin.get("reasons", {}).get("reason_text"):
        parts.append(twin["reasons"]["reason_text"])

    defects = twin.get("defects", {})
    if defects.get("flag_count", 0) > 0:
        parts.append(
            f"Defect advisory ({defects['flag_count']} flag(s), rule-based): "
            + "; ".join(f["title"] for f in defects["flags"][:2])
            + "."
        )

    bundle = twin.get("fixes", {}).get("default_bundle", {})
    if bundle.get("fix_names"):
        parts.append(
            f"Suggested low-cost bundle: {' + '.join(bundle['fix_names'])} "
            f"(₹{bundle['total_cost_inr']/100000.0:.2f}L, est. -{bundle['expected_fs_avoided_yr']:.2f} FS crashes/yr, Assumed)."
        )

    ss = twin.get("safe_speed", {}).get("dry_car", {})
    if ss.get("status") != "needs_input" and ss.get("safe_speed_violation"):
        parts.append(
            f"Safe-speed alert: posted {ss['posted_speed_limit_kmh']} km/h exceeds curve safe speed {ss['curve_safe_speed_kmh']} km/h."
        )

    next_qs = case_result.get("next_questions", [])
    if next_qs:
        parts.append(f"Top question to narrow uncertainty: {next_qs[0]['question']}")

    return " ".join(parts)


def compose_reply(
    intent: str,
    case: Dict[str, Any],
    case_result: Dict[str, Any] | None,
    diff: Dict[str, Any] | None = None,
    whatif_res: Dict[str, Any] | None = None,
    budget_res: Dict[str, Any] | None = None,
    warnings: List[str] | None = None,
    use_llm: bool = True,
) -> str:
    """Compose verified natural-language summary (with Hindi/Telugu notice if LLM disabled)."""
    lang = case.get("language", "en")
    det_text = compose_deterministic_reply(intent, case, case_result, diff, whatif_res, budget_res, warnings)

    llm_st = get_llm_status()
    if lang in ("hi", "te") and (not use_llm or not llm_st["enabled"] or not llm_st["key_configured"]):
        return (
            "Hindi/Telugu input needs the LLM option enabled (guided English form is available). "
            + det_text
        )

    if not use_llm or not llm_st["enabled"] or not llm_st["key_configured"] or not case_result:
        return det_text

    if lang == "en" and intent in ("out_of_scope", "whatif", "budget"):
        return det_text

    # Build compact structured JSON payload for narrator LLM (strictly verified via verify_numbers)
    twin = case_result.get("twin") or {}
    fixes_list = (twin.get("fixes") or {}).get("recommended_fixes") or []
    payload = {
        "language": lang,
        "scored": case_result.get("scored"),
        "risk": twin.get("risk", {}),
        "headline_fs_risk_pct": round(float((twin.get("risk") or {}).get("risk_prob") or 0) * 100, 1),
        "fixes": twin.get("fixes", {}).get("default_bundle", {}),
        "fixes_top3": [
            {
                "name": f.get("name"),
                "cost_inr": f.get("cost_inr"),
                "estimated_fs_avoided_yr": f.get("estimated_fs_avoided_yr"),
                "cost_tag": "Assumed placeholder" if f.get("is_placeholder_cost", True) else f.get("source_type"),
            }
            for f in fixes_list[:3]
        ],
        "safe_speed": twin.get("safe_speed", {}).get("dry_car", {}),
        "defects": [f["title"] for f in twin.get("defects", {}).get("flags", [])],
        "next_question": (case_result.get("next_questions") or [{}])[0].get("question"),
        "warnings": warnings or [],
    }
    sys_prompt = (
        "You are a concise road-safety engineering assistant. Explain the structured assessment JSON to a road engineer "
        f"in {lang} (3 to 4 sentences). Rules: Lead with the fatal-or-serious (FS) crash risk % next year and band, "
        "state the top SHAP reasons why, and name the highest FS-avoided-per-rupee fix if available. "
        "Quote ONLY numbers that appear in the JSON payload. Never invent or round into new numbers. "
        "If costs are Assumed placeholder, say so briefly. If fields are missing, mention the top next_question."
    )
    llm_prose = narrate_text(sys_prompt, json.dumps(payload))
    if llm_prose and verify_numbers(llm_prose, payload):
        return llm_prose
    return det_text
