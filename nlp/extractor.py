"""Step 8: Hybrid NLP Extractor (rule parser + optional LLM with strict quote-span verification)."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Tuple

from engine.llm_client import chat_json, get_llm_status
from nlp.field_registry import get_extractor_schema_json, get_fields_map, normalize_digits
from nlp.lang import detect_language
from nlp.rule_parser import parse_road_text

ROOT = Path(__file__).resolve().parent.parent
EXTRACTOR_PROMPT_PATH = ROOT / "nlp" / "prompts" / "extractor.txt"


def _quote_exists_in_text(quote: str, original_text: str) -> bool:
    """Verify LLM quote really came from the user's message (exact or case-insensitive substring)."""
    if not quote or not isinstance(quote, str):
        return False
    q = quote.strip().lower()
    if len(q) < 2:
        return False
    orig_low = original_text.lower()
    norm_low = normalize_digits(original_text).lower()
    if q in orig_low or q in norm_low:
        return True
    # Allow minor punctuation/whitespace differences by checking token overlap (>= 75%)
    q_tokens = [t for t in q.split() if len(t) >= 2]
    if not q_tokens:
        return False
    hits = sum(1 for t in q_tokens if t in orig_low or t in norm_low)
    return hits / len(q_tokens) >= 0.75


def _validate_field_against_registry(
    name: str, val: Any, fields_map: Dict[str, Dict[str, Any]]
) -> Tuple[Any, str | None]:
    meta = fields_map.get(name)
    if not meta:
        return None, f"Unknown field '{name}' ignored"

    ftype = meta["type"]
    if ftype == "bool":
        if isinstance(val, bool):
            return (1 if val else 0), None
        if val in (0, 1, "0", "1", "yes", "no", "true", "false"):
            return (1 if val in (1, "1", "yes", "true") else 0), None
        return None, f"Rejected {name}: expected boolean, got '{val}'"

    if ftype == "enum":
        sval = str(val).strip()
        if sval in meta.get("allowed", []):
            return sval, None
        return None, f"Rejected {name}='{val}': allowed values are {meta.get('allowed')}"

    if ftype in ("float", "int"):
        try:
            num = float(val)
        except (TypeError, ValueError):
            return None, f"Rejected {name}: non-numeric '{val}'"
        lo = meta.get("min")
        hi = meta.get("max")
        if lo is not None and num < float(lo):
            return None, f"Rejected {name}={num:g}: below minimum allowed {lo} {meta.get('unit') or ''}".strip()
        if hi is not None and num > float(hi):
            return None, f"Rejected {name}={num:g}: exceeds maximum allowed {hi} {meta.get('unit') or ''}".strip()
        return (int(round(num)) if ftype == "int" else round(num, 3)), None

    return str(val), None


def extract_from_message(
    text: str,
    pending_field: str | None = None,
    use_llm: bool = True,
) -> Dict[str, Any]:
    """Run deterministic rule_parser first, then optional LLM extraction verified by quote spans & registry."""
    lang = detect_language(text)
    fields_map = get_fields_map()
    warnings: List[str] = []

    rule_res = parse_road_text(text, pending_field=pending_field)
    merged_fields = dict(rule_res["fields"])
    merged_hints = dict(rule_res["hints"])
    whatif_edits = dict(rule_res["whatif_edits"])
    intent = rule_res["intent"]

    # Validate rule-parsed numeric bounds cleanly
    for fname in list(merged_fields.keys()):
        raw_v = merged_fields[fname]["value"]
        v_clean, err = _validate_field_against_registry(fname, raw_v, fields_map)
        if err:
            warnings.append(err)
            del merged_fields[fname]
        else:
            merged_fields[fname]["value"] = v_clean

    llm_status = get_llm_status()
    llm_used = False
    if use_llm and llm_status["enabled"] and llm_status["key_configured"]:
        sys_prompt = EXTRACTOR_PROMPT_PATH.read_text(encoding="utf-8").replace(
            "{registry_json_schema}", get_extractor_schema_json()
        )
        llm_out = chat_json(sys_prompt, text)
        if llm_out:
            llm_used = True
            llm_fields = llm_out.get("fields") or {}
            if isinstance(llm_fields, dict):
                for fname, fobj in llm_fields.items():
                    if not isinstance(fobj, dict) or fobj.get("value") is None:
                        continue
                    quote = str(fobj.get("quote", ""))
                    if not _quote_exists_in_text(quote, text):
                        warnings.append(f"LLM extraction for '{fname}' dropped (quote not found in message)")
                        continue
                    v_clean, err = _validate_field_against_registry(fname, fobj["value"], fields_map)
                    if err:
                        warnings.append(err)
                        continue
                    # Rule parser wins on exact numeric matches; LLM fills non-English/unparsed fields
                    if fname not in merged_fields or lang in ("hi", "te"):
                        merged_fields[fname] = {
                            "value": v_clean,
                            "source": "Stated",
                            "quote": quote,
                            "approximate": bool(fobj.get("approximate", False)),
                            "correction": bool(fobj.get("correction", False)),
                        }

            llm_hints = llm_out.get("hints") or {}
            if isinstance(llm_hints, dict):
                for hname, hval in llm_hints.items():
                    q_str = hval.get("quote", hval) if isinstance(hval, dict) else str(hval)
                    if _quote_exists_in_text(q_str, text) and hname not in merged_hints:
                        merged_hints[hname] = q_str

            llm_whatif = llm_out.get("whatif_edits") or {}
            if isinstance(llm_whatif, dict):
                for wname, wobj in llm_whatif.items():
                    if not isinstance(wobj, dict) or wobj.get("value") is None:
                        continue
                    q_str = str(wobj.get("quote", ""))
                    if not _quote_exists_in_text(q_str, text):
                        continue
                    v_clean, err = _validate_field_against_registry(wname, wobj["value"], fields_map)
                    if err:
                        warnings.append(err)
                        continue
                    if wname not in whatif_edits:
                        whatif_edits[wname] = {
                            "value": v_clean,
                            "source": "Stated",
                            "quote": q_str,
                            "approximate": False,
                        }

            if llm_out.get("intent") in ("whatif", "correct", "budget", "new_stretch", "compare_cases") and intent == "describe":
                intent = llm_out["intent"]

    return {
        "language": lang,
        "intent": intent,
        "fields": merged_fields,
        "hints": merged_hints,
        "whatif_edits": whatif_edits,
        "segments": rule_res["segments"],
        "warnings": warnings,
        "llm_used": llm_used,
    }
