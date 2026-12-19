"""Step 8: Intake-first dialogue state machine, corrections diffing, what-if & budget routing."""

from __future__ import annotations

import copy
import uuid
from typing import Any, Dict, List

from engine.budget_planner import optimize_budget
from engine.case_runner import run_case
from engine.whatif import run_whatif_simulation
from nlp.composer import compose_reply
from nlp.extractor import extract_from_message
from nlp.field_registry import load_field_registry


def new_empty_case(label: str = "Untitled Road Stretch", language: str = "en") -> Dict[str, Any]:
    return {
        "case_id": f"c_{uuid.uuid4().hex[:8]}",
        "label": label,
        "fields": {},
        "segments": [],
        "conditions_for_severity": {},
        "accept_all_conditions_marginal": False,
        "history_years_stated": 0,
        "variant_route": None,
        "language": language,
        "asked_counts": {},
        "pending_field": None,
    }


def _apply_extracted_to_case(case: Dict[str, Any], ext: Dict[str, Any]) -> Dict[str, Any]:
    updated = copy.deepcopy(case)
    updated["language"] = ext.get("language", updated.get("language", "en"))

    for fname, fobj in ext.get("fields", {}).items():
        if fname == "stretch_label" and fobj.get("value"):
            updated["label"] = str(fobj["value"])
        if fname in ("eval_light", "eval_weather", "eval_primary_vehicle"):
            cond_key = fname.replace("eval_", "")
            updated["conditions_for_severity"][cond_key] = fobj["value"]
        updated["fields"][fname] = {
            "value": fobj["value"],
            "source": fobj.get("source", "Stated"),
            "quote": fobj.get("quote", ""),
            "approximate": bool(fobj.get("approximate", False)),
        }
        if fname in ("crashes_total", "fatal_crashes", "serious_crashes"):
            updated["history_years_stated"] = max(updated["history_years_stated"], 1)
        if fname in ("crashes_prev_3y", "fatal_serious_prev_3y"):
            updated["history_years_stated"] = 3

    for hname, hquote in ext.get("hints", {}).items():
        existing = updated["fields"].get(hname, {})
        if existing.get("value") is None:
            updated["fields"][hname] = {"value": None, "source": "Unknown", "hint": hquote}

    if ext.get("segments"):
        updated["segments"] = ext["segments"]

    return updated


def process_chat_turn(
    session: Dict[str, Any],
    message: str,
    use_llm: bool = True,
) -> Dict[str, Any]:
    """Process one user chat turn against the session's cases & return structured reply."""
    active_id = session.get("active_case_id")
    cases_map: Dict[str, Dict[str, Any]] = session.setdefault("cases", {})
    results_map: Dict[str, Dict[str, Any]] = session.setdefault("results", {})

    if not active_id or active_id not in cases_map:
        c0 = new_empty_case()
        cases_map[c0["case_id"]] = c0
        active_id = c0["case_id"]
        session["active_case_id"] = active_id

    active_case = cases_map[active_id]
    ext = extract_from_message(message, pending_field=active_case.get("pending_field"), use_llm=use_llm)
    intent = ext["intent"]

    def _build_scenario_patch(msg: str, fld_map: Dict[str, Any]) -> tuple[Dict[str, Any] | None, bool]:
        mlow = msg.lower()
        patch: Dict[str, Any] = {}
        ev = fld_map.get("eval_primary_vehicle", {}).get("value")
        el = fld_map.get("eval_light", {}).get("value")
        ew = fld_map.get("eval_weather", {}).get("value")
        if ev:
            patch["vehicle"] = "tractor" if ev == "tractor_or_slow" else ("truck" if ev == "bus" else ev)
        if el:
            patch["hour"] = 22 if el == "night" else (18 if el == "dawn_dusk" else 11)
        if ew:
            patch["weather"] = ew
            if ew == "rain":
                patch["season"] = "monsoon"
        wants_sim = any(p in mlow for p in ("simulation", "simulate", "show it ", "switch to ", "monsoon version", "school time"))
        if wants_sim:
            if any(w in mlow for w in ("truck", "heavy vehicle")):
                patch["vehicle"] = "truck"
            elif any(w in mlow for w in ("two-wheeler", "two wheeler", "bike")):
                patch["vehicle"] = "two_wheeler"
            elif "tractor" in mlow:
                patch["vehicle"] = "tractor"
            elif "car" in mlow:
                patch["vehicle"] = "car"
            if "night" in mlow:
                patch["hour"] = 22
            elif "school time" in mlow or "morning" in mlow:
                patch["hour"] = 9
            elif "day" in mlow:
                patch["hour"] = 11
            if "rain" in mlow or "monsoon" in mlow:
                patch["weather"] = "rain"
                patch["season"] = "monsoon"
            elif "fog" in mlow:
                patch["weather"] = "fog"
            elif "dust" in mlow:
                patch["weather"] = "dust"
        return (patch or None), wants_sim

    scenario_patch, wants_sim_nav = _build_scenario_patch(message, ext.get("fields", {}))
    if wants_sim_nav and not ext.get("fields") and not ext.get("whatif_edits") and results_map.get(active_id, {}).get("scored"):
        prev_res = results_map[active_id]
        desc = ", ".join(f"{k}={v}" for k, v in (scenario_patch or {}).items()) or "current scenario"
        return {
            "active_case_id": active_id,
            "intent": "simulation",
            "case": active_case,
            "result": prev_res,
            "scenario_patch": scenario_patch,
            "open_simulation": True,
            "assistant_text": f"Opened the simulation for: {desc}.",
            "next_questions": prev_res.get("next_questions", []),
            "warnings": ext["warnings"],
        }

    # Handle new stretch / reset
    if intent == "new_stretch":
        c_new = new_empty_case(language=ext["language"])
        cases_map[c_new["case_id"]] = c_new
        session["active_case_id"] = c_new["case_id"]
        # Re-extract on the message in case the user described the new stretch in the same turn
        if ext["fields"]:
            c_new = _apply_extracted_to_case(c_new, ext)
            cases_map[c_new["case_id"]] = c_new
            res = run_case(c_new)
            results_map[c_new["case_id"]] = res
            cases_map[c_new["case_id"]] = res["case"]
            text = compose_reply("describe", res["case"], res, warnings=ext["warnings"], use_llm=use_llm)
            return {"active_case_id": c_new["case_id"], "intent": "new_stretch", "case": res["case"], "result": res, "assistant_text": text, "next_questions": res.get("next_questions", []), "warnings": ext["warnings"]}
        return {
            "active_case_id": c_new["case_id"],
            "intent": "new_stretch",
            "case": c_new,
            "result": None,
            "assistant_text": "Started a new road stretch case. Describe the road in your own words or answer section by section.",
            "next_questions": [],
            "warnings": ext["warnings"],
        }

    if intent == "reset":
        c_fresh = new_empty_case()
        cases_map[c_fresh["case_id"]] = c_fresh
        session["active_case_id"] = c_fresh["case_id"]
        return {
            "active_case_id": c_fresh["case_id"],
            "intent": "reset",
            "case": c_fresh,
            "result": None,
            "assistant_text": "Cleared the active case. Tell me about the road stretch you want to assess.",
            "next_questions": [],
            "warnings": [],
        }

    if intent == "unknown_answer" and active_case.get("pending_field"):
        pf = active_case["pending_field"]
        active_case["fields"][pf] = {"value": None, "source": "Unknown-confirmed"}
        active_case["pending_field"] = None
        res = run_case(active_case)
        results_map[active_id] = res
        cases_map[active_id] = res["case"]
        txt = compose_reply("answer_followup", res["case"], res, warnings=ext["warnings"], use_llm=use_llm)
        return {"active_case_id": active_id, "intent": "answer_followup", "case": res["case"], "result": res, "assistant_text": txt, "next_questions": res.get("next_questions", []), "warnings": ext["warnings"]}

    if intent == "out_of_scope":
        prev_res = results_map.get(active_id)
        txt = compose_reply("out_of_scope", active_case, prev_res, warnings=ext["warnings"], use_llm=False)
        return {"active_case_id": active_id, "intent": "out_of_scope", "case": active_case, "result": prev_res, "assistant_text": txt, "next_questions": [], "warnings": ext["warnings"]}

    def _run_whatif_for_case(c_obj: Dict[str, Any], res_obj: Dict[str, Any], edits_dict: Dict[str, Any]) -> Dict[str, Any]:
        from engine.case_runner import _load_registry_and_models
        ctx = _load_registry_and_models()
        vbundle = ctx["models"][res_obj["variant_used"]]
        raw_for_wi = {k: v.get("value") for k, v in c_obj["fields"].items() if v.get("value") is not None}
        raw_for_wi["stretch_id"] = active_id
        for col in res_obj.get("imputed_fields", []):
            if col not in raw_for_wi:
                raw_for_wi[col] = res_obj["twin"]["conditions"].get(col)
        return run_whatif_simulation(raw_for_wi, edits_dict, vbundle["champion"])

    whatif_edits_map = {k: v["value"] for k, v in ext.get("whatif_edits", {}).items()}

    if intent == "whatif" and not ext.get("fields") and results_map.get(active_id, {}).get("scored"):
        prev_res = results_map[active_id]
        wi_res = _run_whatif_for_case(active_case, prev_res, whatif_edits_map)
        active_case["whatif_edits"] = dict(whatif_edits_map)
        prev_res["whatif_edits"] = dict(whatif_edits_map)
        prev_res["whatif"] = wi_res
        txt = compose_reply("whatif", active_case, prev_res, whatif_res=wi_res, warnings=ext["warnings"], use_llm=use_llm)
        return {
            "active_case_id": active_id,
            "intent": "whatif",
            "case": active_case,
            "result": prev_res,
            "whatif": wi_res,
            "whatif_edits": dict(whatif_edits_map),
            "assistant_text": txt,
            "next_questions": prev_res.get("next_questions", []),
            "warnings": ext["warnings"],
        }

    if intent == "budget":
        budget_inr = ext["fields"].get("budget_inr", {}).get("value") or 1000000
        scored_twins = [r["twin"] for r in results_map.values() if r.get("scored")]
        if not scored_twins:
            return {"active_case_id": active_id, "intent": "budget", "case": active_case, "result": results_map.get(active_id), "assistant_text": "Describe and score at least one road stretch first so I can allocate your safety budget across fixes.", "next_questions": [], "warnings": ext["warnings"]}
        b_res = optimize_budget(scored_twins, budget_inr=float(budget_inr))
        txt = compose_reply("budget", active_case, results_map.get(active_id), budget_res=b_res, warnings=ext["warnings"], use_llm=use_llm)
        return {"active_case_id": active_id, "intent": "budget", "case": active_case, "result": results_map.get(active_id), "budget": b_res, "assistant_text": txt, "next_questions": [], "warnings": ext["warnings"]}

    # Normal describe / correct / answer_followup (also handles combo describe + what-if or describe + budget)
    prev_res = results_map.get(active_id)
    old_score = prev_res["twin"]["risk"]["risk_score"] if prev_res and prev_res.get("scored") else None
    old_safe = prev_res["twin"]["safe_speed"]["dry_car"].get("curve_safe_speed_kmh") if prev_res and prev_res.get("scored") else None

    updated_case = _apply_extracted_to_case(active_case, ext)
    new_res = run_case(updated_case)

    # Track pending_field and prevent infinite loops (§5.4)
    next_qs = new_res.get("next_questions", [])
    if next_qs:
        top_f = next_qs[0]["field"]
        asked = updated_case.setdefault("asked_counts", {}).get(top_f, 0)
        if asked >= 2:
            updated_case["fields"][top_f] = {"value": None, "source": "Unknown-confirmed"}
            new_res = run_case(updated_case)
            next_qs = new_res.get("next_questions", [])
        if next_qs:
            nf = next_qs[0]["field"]
            updated_case["asked_counts"][nf] = updated_case["asked_counts"].get(nf, 0) + 1
            new_res["case"]["pending_field"] = nf
            new_res["case"]["asked_counts"] = dict(updated_case["asked_counts"])
        else:
            new_res["case"]["pending_field"] = None

    wi_res = None
    if whatif_edits_map:
        new_res["case"]["whatif_edits"] = dict(whatif_edits_map)
        new_res["whatif_edits"] = dict(whatif_edits_map)
        if new_res.get("scored"):
            wi_res = _run_whatif_for_case(new_res["case"], new_res, whatif_edits_map)
            new_res["whatif"] = wi_res

    b_res = None
    budget_val = updated_case["fields"].get("budget_inr", {}).get("value")
    if budget_val and new_res.get("scored"):
        scored_twins = [new_res["twin"]] + [r["twin"] for cid, r in results_map.items() if cid != active_id and r.get("scored")]
        b_res = optimize_budget(scored_twins, budget_inr=float(budget_val))
        new_res["budget"] = b_res

    cases_map[active_id] = new_res["case"]
    results_map[active_id] = new_res

    diff = None
    if old_score is not None and new_res.get("scored") and intent == "correct":
        new_score = new_res["twin"]["risk"]["risk_score"]
        new_safe = new_res["twin"]["safe_speed"]["dry_car"].get("curve_safe_speed_kmh")
        diff = {"old_score": old_score, "new_score": new_score, "old_safe": old_safe, "new_safe": new_safe}

    if wi_res is not None:
        base_txt = compose_reply("describe", new_res["case"], new_res, diff=diff, warnings=ext["warnings"], use_llm=use_llm)
        wi_txt = compose_reply("whatif", new_res["case"], new_res, whatif_res=wi_res, warnings=ext["warnings"], use_llm=False)
        txt = f"{base_txt}\n\n{wi_txt}"
    else:
        txt = compose_reply(intent, new_res["case"], new_res, diff=diff, budget_res=b_res, warnings=ext["warnings"], use_llm=use_llm)

    if scenario_patch:
        txt = f"{txt} Opened simulation settings: {', '.join(f'{k}={v}' for k, v in scenario_patch.items())}."

    return {
        "active_case_id": active_id,
        "intent": intent,
        "case": new_res["case"],
        "result": new_res,
        "diff": diff,
        "whatif": wi_res,
        "whatif_edits": dict(whatif_edits_map) if whatif_edits_map else None,
        "budget": b_res,
        "scenario_patch": scenario_patch,
        "open_simulation": bool(scenario_patch and new_res.get("scored")),
        "assistant_text": txt,
        "next_questions": new_res.get("next_questions", []),
        "warnings": ext["warnings"],
    }
