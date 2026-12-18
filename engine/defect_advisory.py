"""Step 6: Defect advisory & rule-based bridge from potholes/defects to surface_condition (§15)."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import yaml

ROOT = Path(__file__).resolve().parent.parent
DEFECT_RULES_PATH = ROOT / "config" / "defect_rules.yaml"

_DEFECT_CFG_CACHE: Dict[str, Any] | None = None


def load_defect_rules() -> Dict[str, Any]:
    global _DEFECT_CFG_CACHE
    if _DEFECT_CFG_CACHE is None:
        with open(DEFECT_RULES_PATH, "r", encoding="utf-8") as f:
            _DEFECT_CFG_CACHE = yaml.safe_load(f)
    return _DEFECT_CFG_CACHE


def derive_surface_condition_from_defects(fields: Dict[str, Any]) -> Optional[Tuple[str, str]]:
    """Bridge pothole/defect inputs to `surface_condition` strictly via config/defect_rules.yaml."""
    cfg = load_defect_rules()
    th = cfg["thresholds"]

    potholes = fields.get("potholes_per_km")
    max_cm = fields.get("max_pothole_cm")
    cracking = fields.get("cracking_level")
    rut_cm = fields.get("rutting_depth_cm")

    if potholes is None and max_cm is None and cracking is None and rut_cm is None:
        return None

    if potholes is not None and float(potholes) > float(th["potholes_fair_max"]):
        return "poor", f"Rule fired: {float(potholes):g} potholes/km (> {th['potholes_fair_max']}/km) -> surface_condition='poor' (Assumed)"
    if max_cm is not None and float(max_cm) >= float(th["large_pothole_cm"]):
        return "poor", f"Rule fired: largest pothole {float(max_cm):g} cm (>= {th['large_pothole_cm']} cm) -> surface_condition='poor' (Assumed)"
    if cracking == "alligator":
        return "poor", "Rule fired: alligator cracking present -> surface_condition='poor' (Assumed)"
    if rut_cm is not None and float(rut_cm) >= float(th["severe_rutting_cm"]):
        return "poor", f"Rule fired: rutting {float(rut_cm):g} cm (>= {th['severe_rutting_cm']} cm) -> surface_condition='poor' (Assumed)"

    if (potholes is not None and float(potholes) >= 1) or cracking == "some":
        return "fair", "Rule fired: 1–3 potholes/km or some cracking -> surface_condition='fair' (Assumed)"

    if (potholes is not None and float(potholes) == 0) and (cracking in (None, "none")):
        return "good", "Rule fired: 0 potholes/km and no cracking -> surface_condition='good' (Assumed)"

    return None


def evaluate_defect_advisory(case_fields: Dict[str, Any]) -> Dict[str, Any]:
    """Generate rule-based surface defect advisory flags (never added numerically to ML risk score)."""
    cfg = load_defect_rules()
    th = cfg["thresholds"]

    potholes = case_fields.get("potholes_per_km")
    max_cm = case_fields.get("max_pothole_cm")
    on_curve_wp = bool(case_fields.get("potholes_on_curve_or_wheelpath"))
    cracking = case_fields.get("cracking_level")
    rut_cm = case_fields.get("rutting_depth_cm")
    edge_break = bool(case_fields.get("edge_breaking"))
    edge_drop = case_fields.get("edge_dropoff_cm")
    markings = case_fields.get("markings_condition")
    drain_poor = bool(case_fields.get("drainage_poor"))
    is_curve = bool(case_fields.get("is_curve"))
    twov = case_fields.get("two_wheeler_share")
    heavy = case_fields.get("heavy_vehicle_share")
    width_m = case_fields.get("carriageway_width_m")
    night_c = case_fields.get("night_crashes")

    flags: List[Dict[str, Any]] = []

    if potholes is not None and float(potholes) > 0:
        if on_curve_wp and (twov is None or float(twov) >= 0.25):
            flags.append(
                {
                    "id": "two_wheeler_fall_hazard",
                    "severity": "high",
                    "title": "Two-wheeler fall hazard: priority patching",
                    "rule": "potholes on curve/wheel-path + two-wheeler exposure",
                    "recommended_action": "pothole_patching",
                    "tag": "Suggested",
                }
            )
        if drain_poor or (case_fields.get("annual_rainfall_mm") is not None and float(case_fields["annual_rainfall_mm"]) >= 1000):
            flags.append(
                {
                    "id": "water_filled_potholes",
                    "severity": "high",
                    "title": "Water-filled potholes hide depth in monsoon",
                    "rule": "potholes present + poor drainage / heavy rainfall",
                    "recommended_action": "drainage_improvement",
                    "tag": "Suggested",
                }
            )
        if not flags:
            flags.append(
                {
                    "id": "pothole_patching_needed",
                    "severity": "medium",
                    "title": f"{float(potholes):g} potholes/km require cold-mix/hot-mix patching",
                    "rule": "potholes_per_km > 0",
                    "recommended_action": "pothole_patching",
                    "tag": "Suggested",
                }
            )

    if cracking == "alligator" or (rut_cm is not None and float(rut_cm) >= float(th["severe_rutting_cm"])):
        flags.append(
            {
                "id": "structural_overlay_needed",
                "severity": "high",
                "title": "Structural cracking / rutting: crack sealing + resurfacing overlay",
                "rule": "alligator cracking or rutting >= 2.5 cm",
                "recommended_action": "resurfacing_overlay",
                "tag": "Suggested",
            }
        )
    elif cracking == "some":
        flags.append(
            {
                "id": "crack_sealing_needed",
                "severity": "medium",
                "title": "Surface cracking: preventive crack sealing before monsoon",
                "rule": "cracking_level == 'some'",
                "recommended_action": "crack_sealing",
                "tag": "Suggested",
            }
        )

    if edge_break or (edge_drop is not None and float(edge_drop) >= float(th["edge_dropoff_hazard_cm"])):
        narrow = width_m is not None and float(width_m) <= 5.5
        hv_high = heavy is not None and float(heavy) >= 0.15
        flags.append(
            {
                "id": "edge_shoulder_repair",
                "severity": "high" if (narrow or hv_high) else "medium",
                "title": "Edge breaking / shoulder drop-off: shoulder reconstruction & edge repair",
                "rule": "edge breaking or drop-off >= 7.5 cm" + (" on narrow/heavy corridor" if (narrow or hv_high) else ""),
                "recommended_action": "edge_shoulder_repair",
                "tag": "Suggested",
            }
        )

    if markings in ("faded", "none") and (night_c is None or int(night_c) > 0 or not case_fields.get("street_lit")):
        flags.append(
            {
                "id": "remarking_and_studs",
                "severity": "medium",
                "title": f"Markings {markings}: thermoplastic re-marking + road studs recommended",
                "rule": "faded/missing markings + night/unlit exposure",
                "recommended_action": "road_remarking",
                "tag": "Suggested",
            }
        )

    if is_curve and case_fields.get("surface_type") == "bitumen" and (
        (case_fields.get("wet_crashes") is not None and int(case_fields["wet_crashes"]) > 0) or drain_poor
    ):
        flags.append(
            {
                "id": "wet_skid_curve",
                "severity": "medium",
                "title": "Wet-skid curve risk: consider high-friction surface treatment (HFST)",
                "rule": "curve + bitumen + wet crashes or poor drainage",
                "recommended_action": "high_friction_surfacing",
                "tag": "Suggested",
            }
        )

    return {
        "flags": flags,
        "flag_count": len(flags),
        "derived_surface_bridge": derive_surface_condition_from_defects(case_fields),
        "note": "Defects are assessed by deterministic rules (config/defect_rules.yaml), NOT by the trained ML model.",
        "tag": "Assumed",
    }
