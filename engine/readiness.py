"""Step 7: Tab readiness evaluator, intake progress scorer, and @requires_tab decorator (§16, §19)."""

from __future__ import annotations

import functools
import json
from pathlib import Path
from fastapi.responses import JSONResponse
from typing import Any, Callable, Dict, List

import yaml

ROOT = Path(__file__).resolve().parent.parent
TAB_REQ_PATH = ROOT / "config" / "tab_requirements.yaml"
REGISTRY_PATH = ROOT / "config" / "feature_registry.yaml"
ARTIFACTS_DIR = ROOT / "artifacts"

NON_IMPUTED_SOURCES = {"Stated", "Inferred", "Calculated", "Inferred (photo)"}

_TAB_REQ_CACHE: Dict[str, Any] | None = None
_REG_CACHE: Dict[str, Any] | None = None


def load_tab_requirements() -> Dict[str, Any]:
    global _TAB_REQ_CACHE
    if _TAB_REQ_CACHE is None:
        with open(TAB_REQ_PATH, "r", encoding="utf-8") as f:
            _TAB_REQ_CACHE = yaml.safe_load(f)
    return _TAB_REQ_CACHE


def load_registry() -> Dict[str, Any]:
    global _REG_CACHE
    if _REG_CACHE is None:
        with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
            _REG_CACHE = yaml.safe_load(f)
    return _REG_CACHE


def _is_field_known(case: Dict[str, Any], name: str) -> bool:
    fields = case.get("fields", {})
    entry = fields.get(name)
    if not entry or entry.get("value") is None:
        return False
    return entry.get("source") in NON_IMPUTED_SOURCES


def _field_val(case: Dict[str, Any], name: str) -> Any:
    entry = case.get("fields", {}).get(name)
    return entry.get("value") if entry else None


def _check_hard_req(case: Dict[str, Any], req: str) -> bool:
    if req == "lane_or_width":
        return _is_field_known(case, "lane_config") or _is_field_known(case, "carriageway_width_m")
    if req == "curve_or_straight":
        return _is_field_known(case, "is_curve") or _is_field_known(case, "min_curve_radius_m")
    if req == "radius_or_straight":
        if _is_field_known(case, "min_curve_radius_m"):
            return True
        # Explicit "all straight" (is_curve == 0)
        return _is_field_known(case, "is_curve") and not bool(_field_val(case, "is_curve"))
    if req == "surface_or_defect":
        return any(
            _is_field_known(case, f)
            for f in (
                "surface_type",
                "surface_condition",
                "potholes_per_km",
                "cracking_level",
                "rutting_depth_cm",
                "edge_breaking",
                "markings_condition",
            )
        )
    if req == "severity_condition_or_marginal":
        conds = case.get("conditions_for_severity", {})
        if any(v is not None and v != "" for v in conds.values()):
            return True
        if any(_is_field_known(case, f) for f in ("eval_light", "eval_weather", "eval_primary_vehicle", "eval_cause")):
            return True
        return bool(case.get("accept_all_conditions_marginal"))
    if req == "village_or_school_known":
        return _is_field_known(case, "village_crossing") or _is_field_known(case, "school_or_market_nearby")
    if req == "vru_exposure_known":
        return any(
            _is_field_known(case, f)
            for f in ("two_wheeler_share", "pedestrian_crashes", "two_wheeler_crashes", "pedestrian_activity")
        )
    if req == "treatment_year_known":
        return bool(case.get("treatment_year"))
    if req == "post_treatment_crashes_known":
        return case.get("post_treatment_crashes") is not None
    return _is_field_known(case, req)


def evaluate_tab_readiness(case: Dict[str, Any] | None) -> Dict[str, Any]:
    """Compute locked/partial/ready status for every dashboard tab strictly from non-imputed case fields."""
    cfg = load_tab_requirements()["tabs"]
    reg = load_registry()
    fields_by_name = {f["name"]: f for f in reg["fields"]}
    tabs_out: Dict[str, Any] = {}

    if not case or not case.get("fields"):
        for tab_id, spec in cfg.items():
            if not spec["hard"]:
                tabs_out[tab_id] = {
                    "title": spec["title"],
                    "accent": spec["accent"],
                    "status": "ready" if tab_id == "model_lab" else "partial",
                    "missing_hard": [],
                    "missing_soft": spec["soft"],
                    "reason": "Always available" if tab_id == "model_lab" else "Waiting for first road detail",
                    "ask_prompt": spec["ask_prompt"],
                }
            else:
                tabs_out[tab_id] = {
                    "title": spec["title"],
                    "accent": spec["accent"],
                    "status": "locked",
                    "missing_hard": spec["hard"],
                    "missing_soft": spec["soft"],
                    "reason": f"Needs: {', '.join(spec['hard'])}",
                    "ask_prompt": spec["ask_prompt"],
                }
        return tabs_out

    for tab_id, spec in cfg.items():
        missing_hard = [r for r in spec["hard"] if not _check_hard_req(case, r)]
        missing_soft = [s for s in spec["soft"] if not _is_field_known(case, s) and s not in ("irc64_friction",)]

        if missing_hard:
            status = "locked"
            reason = f"Missing required input(s): {', '.join(missing_hard)}"
        elif missing_soft:
            status = "partial"
            reason = f"Ready with imputed/optional fields for: {', '.join(missing_soft[:4])}"
        else:
            status = "ready"
            reason = "All required and supporting inputs provided."

        next_q = spec["ask_prompt"]
        if missing_hard and missing_hard[0] in fields_by_name:
            lang = case.get("language", "en")
            q_map = fields_by_name[missing_hard[0]].get("question_text", {})
            next_q = q_map.get(lang, q_map.get("en", next_q))

        tabs_out[tab_id] = {
            "title": spec["title"],
            "accent": spec["accent"],
            "status": status,
            "missing_hard": missing_hard,
            "missing_soft": missing_soft,
            "reason": reason,
            "ask_prompt": next_q,
        }
    return tabs_out


def compute_intake_progress(case: Dict[str, Any] | None) -> Dict[str, Any]:
    """Compute per-section and overall intake progress weighted by global SHAP + rule weights (§16)."""
    reg = load_registry()
    sections_meta = reg["sections"]
    shap_weights: Dict[str, float] = {}
    sg_path = ARTIFACTS_DIR / "shap_global.json"
    if sg_path.exists():
        try:
            sg = json.loads(sg_path.read_text(encoding="utf-8"))
            for item in sg.get("top_features", []):
                shap_weights[item["feature"]] = float(item["mean_abs_shap"]) * 100.0
        except Exception:
            pass

    section_stats: Dict[str, Dict[str, Any]] = {
        sec: {"label": lbl, "known": 0, "total": 0, "pct": 0}
        for sec, lbl in sections_meta.items()
    }
    total_w = 0.0
    known_w = 0.0

    for f in reg["fields"]:
        sec = f["section"]
        role = f["role"]
        tier = f["tier"]
        base_w = 3.0 if tier == "required" else (2.0 if tier == "important" else 1.0)
        if role == "model_feature":
            w = base_w + shap_weights.get(f["name"], 0.5)
        elif role == "rule_input":
            w = base_w * 1.1
        else:
            w = 0.5

        section_stats[sec]["total"] += 1
        total_w += w
        if case and _is_field_known(case, f["name"]):
            section_stats[sec]["known"] += 1
            known_w += w

    for sec, st in section_stats.items():
        st["pct"] = round(100 * st["known"] / max(st["total"], 1))

    overall_pct = round(100 * known_w / max(total_w, 1e-6))
    readiness = evaluate_tab_readiness(case)
    risk_status = readiness["risk_reasons"]["status"]

    if risk_status == "locked":
        stage = "Incomplete"
    elif overall_pct >= 75:
        stage = "Complete"
    elif overall_pct >= 40:
        stage = "Good"
    else:
        stage = "Minimum met"

    return {
        "overall_pct": overall_pct,
        "stage": stage,
        "sections": section_stats,
    }


def enforce_tab_response(tab_id: str, case: Dict[str, Any] | None) -> Dict[str, Any] | None:
    """Return locked payload if tab hard requirements are unmet, else None."""
    readiness = evaluate_tab_readiness(case)
    info = readiness.get(tab_id)
    if not info:
        return None
    if info["status"] == "locked":
        return {
            "status": "locked",
            "tab": tab_id,
            "missing_hard": info["missing_hard"],
            "missing_soft": info["missing_soft"],
            "reason": info["reason"],
            "ask_prompt": info["ask_prompt"],
            "result": None,
        }
    return None


def requires_tab(tab_id: str) -> Callable:
    """Decorator enforcing tab readiness on case-scoped FastAPI route handlers (§19)."""

    def decorator(fn: Callable) -> Callable:
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            # Look up case from session_store using case_id path param
            from api.session_store import session_store

            case_id = kwargs.get("case_id")
            case = session_store.get_case(case_id) if case_id else None
            locked = enforce_tab_response(tab_id, case)
            if locked is not None:
                return JSONResponse(status_code=423, content=locked)
            return fn(*args, **kwargs)

        return wrapper

    return decorator
