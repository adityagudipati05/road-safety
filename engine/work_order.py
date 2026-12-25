"""One-page stretch work order generator (structured JSON + printable HTML)."""

from __future__ import annotations

from html import escape
from typing import Any, Dict, List


def build_work_order(twin: Dict[str, Any]) -> Dict[str, Any]:
    """Derive a clean, single-source-of-truth work order strictly from the stretch twin record."""
    road = twin["road"]
    risk = twin["risk"]
    stud_plan = twin["stud_plan"]
    ladder = twin["decel_ladder"]
    fixes = twin["fixes"]["recommended_fixes"]
    bundle = twin["fixes"]["default_bundle"]

    items: List[Dict[str, Any]] = []
    for f in fixes:
        if f["id"] not in bundle["fix_ids"]:
            continue
        qty = "1 stretch"
        if f["id"] in ("solar_studs", "reflective_studs"):
            qty = f"{stud_plan['stud_count']} studs ({stud_plan['spacing_m']} m spacing)"
        elif f["id"] == "speed_step_ladder":
            hw = ladder["hardware"]
            qty = f"{hw['sign_plates']} signs, {hw['rumble_strip_sets']} rumble sets, {hw['extra_transition_studs']} studs"
        elif f["id"] == "junction_improvement":
            qty = f"{max(1, int(road['junction_count']))} junction(s)"
        elif f["id"] in ("fog_dust_active_studs_and_close_chevrons", "drainage_improvement", "shoulder_paving"):
            qty = f"{road['length_km']} km"

        items.append(
            {
                "fix_id": f["id"],
                "item": f["name"],
                "quantity": qty,
                "total_cost_inr": f["cost_inr"],
                "expected_fs_avoided_yr": f["expected_fs_avoided_yr"],
                "tag": f["tag"],
                "source": f["source"],
            }
        )

    return {
        "stretch_id": twin["stretch_id"],
        "display_name": twin["display_name"],
        "location": {
            "state": road["state"],
            "road_class": road["road_class"],
            "terrain": road["terrain"],
            "lane_config": road["lane_config"],
            "length_km": road["length_km"],
        },
        "risk_summary": {
            "risk_score": risk["risk_score"],
            "risk_prob": risk["risk_prob"],
            "confidence": risk["confidence"],
            "reason_text": twin["reasons"]["reason_text"],
        },
        "line_items": items,
        "total_cost_inr": bundle["total_cost_inr"],
        "expected_fs_avoided_yr": bundle["expected_fs_avoided_yr"],
        "surface_advice": twin["surface"]["recommended_surface"]["name"],
        "advisories": _collect_advisories(twin),
        "vehicle_side_items": _collect_vehicle_side_items(twin),
        "lifecycle_summary": _collect_lifecycle_summary(twin, bundle["fix_ids"]),
        "off_grid": twin.get("off_grid", {"enabled": False, "excluded": []}),
        "disclaimer": (
            "Simulated data (seed 2026) and Assumed unit rates/effect sizes (config/fixes.yaml). "
            "Verify against state PWD Schedule of Rates, supplier quotes, and IRC codes before execution."
        ),
    }


def _collect_advisories(twin: Dict[str, Any]) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    prog = (twin.get("decel_ladder") or {}).get("progressive_layout")
    if prog and prog.get("strip_count"):
        out.append({"feature": "F1 Habit-proof stagger", "text": prog.get("reason", ""), "tag": "Assumed"})
    vru = twin.get("vru") or {}
    if vru.get("village_peak_windows"):
        out.append(
            {
                "feature": "F2 Village peak schedule",
                "text": f"{len(vru['village_peak_windows'])} peak/haat speed window(s) configured.",
                "tag": "Assumed",
            }
        )
    ani = twin.get("animal_crossing") or {}
    if ani.get("active"):
        out.append({"feature": "F4 Animal crossing", "text": ani.get("reason", ""), "tag": ani.get("tag", "Assumed")})
    bus = twin.get("bus_stop_audit") or {}
    if bus.get("active"):
        out.append({"feature": f"F5 Bus stop audit ({bus.get('severity')})", "text": bus.get("reason", ""), "tag": "Calculated"})
    gravel = twin.get("gravel_skid") or {}
    if gravel.get("status") in ("triggered", "needs_input"):
        out.append({"feature": "F6 Two-wheeler gravel skid", "text": gravel.get("reason", ""), "tag": gravel.get("tag", "Assumed")})
    return out


def _collect_vehicle_side_items(twin: Dict[str, Any]) -> List[Dict[str, Any]]:
    vs = (twin.get("fixes") or {}).get("vehicle_side_fixes") or []
    return [
        {
            "fix_id": f["id"],
            "item": f["name"],
            "label": f.get("vehicle_side_label", "vehicle-side fix, not road asphalt"),
            "village_count": f.get("village_count"),
            "total_cost_inr": f.get("cost_inr"),
            "cost_status": f.get("cost_status", "ok"),
            "needs_input_field": f.get("needs_input_field"),
            "expected_fs_avoided_yr": f.get("expected_fs_avoided_yr"),
            "tag": f.get("tag", "Assumed"),
        }
        for f in vs
    ]


def _collect_lifecycle_summary(twin: Dict[str, Any], bundle_ids: List[str]) -> Dict[str, Any]:
    fixes = (twin.get("fixes") or {}).get("recommended_fixes") or []
    chosen = [f for f in fixes if f.get("id") in bundle_ids]
    rows = [
        {
            "fix_id": f["id"],
            "item": f["name"],
            "service_life_years": f.get("service_life_years"),
            "annualised_cost_inr": f.get("annualised_cost_inr"),
            "avoided_fs_per_lakh_per_year": f.get("avoided_fs_per_lakh_per_year"),
            "tag": "Assumed",
        }
        for f in chosen
    ]
    tot_ann = round(sum(float(r.get("annualised_cost_inr") or 0.0) for r in rows), 2)
    return {"total_annualised_cost_inr": tot_ann, "items": rows, "tag": "Assumed"}


def render_work_order_html(work_order: Dict[str, Any]) -> str:
    """Render a clean printable one-page HTML work order."""
    loc = work_order["location"]
    rs = work_order["risk_summary"]
    rows_html = "".join(
        f"<tr><td>{escape(it['item'])}</td><td>{escape(it['quantity'])}</td>"
        f"<td style='text-align:right'>₹{it['total_cost_inr']:,}</td>"
        f"<td style='text-align:right'>-{it['expected_fs_avoided_yr']:.2f}/yr</td>"
        f"<td>{escape(it['tag'])}</td></tr>"
        for it in work_order["line_items"]
    )
    adv_items = work_order.get("advisories") or []
    adv_html = (
        "<h3>Rule-Based Engineering Advisories</h3><ul>"
        + "".join(f"<li><strong>{escape(a['feature'])}:</strong> {escape(a['text'])} ({escape(a['tag'])})</li>" for a in adv_items)
        + "</ul>"
        if adv_items
        else ""
    )
    vs_items = work_order.get("vehicle_side_items") or []
    vs_html = (
        "<h3>Vehicle-Side Conspicuity Items (not road asphalt)</h3><ul>"
        + "".join(
            f"<li><strong>{escape(v['item'])}</strong> [{escape(v['label'])}] — "
            + (f"₹{int(v['total_cost_inr']):,}" if v.get("total_cost_inr") is not None else "Needs input: village count")
            + f" ({escape(v['tag'])})</li>"
            for v in vs_items
        )
        + "</ul>"
        if vs_items
        else ""
    )
    lc = work_order.get("lifecycle_summary") or {}
    lc_html = (
        f"<p class='foot'><strong>Life-Cycle Cost (Assumed):</strong> ₹{lc.get('total_annualised_cost_inr', 0):,.0f}/yr annualised across selected road fixes.</p>"
        if lc.get("items")
        else ""
    )
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Work Order — {escape(work_order['stretch_id'])}</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; color: #111; margin: 28px; max-width: 820px; }}
    h1 {{ margin: 0 0 4px; font-size: 20px; }}
    .banner {{ background: #fef3c7; border: 1px solid #d97706; padding: 8px 12px; font-size: 12px; margin-bottom: 16px; }}
    .grid {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 16px; }}
    .card {{ border: 1px solid #d1d5db; padding: 10px; border-radius: 6px; }}
    .card small {{ color: #6b7280; display: block; }}
    table {{ width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px; }}
    th, td {{ border: 1px solid #d1d5db; padding: 8px; text-align: left; }}
    th {{ background: #f3f4f6; }}
    .foot {{ margin-top: 18px; font-size: 11px; color: #4b5563; }}
  </style>
</head>
<body>
  <div class="banner"><strong>SIMULATED DATA NOTICE:</strong> {escape(work_order['disclaimer'])}</div>
  <h1>Road Safety Work Order: {escape(work_order['display_name'])}</h1>
  <p>Stretch ID: <strong>{escape(work_order['stretch_id'])}</strong> &middot; State: {escape(loc['state'])} &middot; Class: {escape(loc['road_class'])} &middot; Terrain: {escape(loc['terrain'])}</p>
  <div class="grid">
    <div class="card"><small>Risk Score (Calculated)</small><strong>{rs['risk_score']}/100 ({rs['risk_prob']*100:.1f}% prob)</strong></div>
    <div class="card"><small>Confidence</small><strong>{escape(rs['confidence']['label'])}</strong></div>
    <div class="card"><small>Total Estimated Cost (Assumed)</small><strong>₹{work_order['total_cost_inr']:,}</strong></div>
  </div>
  <p><strong>Identified Problem:</strong> {escape(rs['reason_text'])}</p>
  <table>
    <thead><tr><th>Treatment Item</th><th>Quantity</th><th>Cost (₹)</th><th>Est. FS Crashes Avoided</th><th>Tag</th></tr></thead>
    <tbody>{rows_html}</tbody>
    <tfoot><tr><th colspan="2">Total Recommended Package</th><th style="text-align:right">₹{work_order['total_cost_inr']:,}</th><th style="text-align:right">-{work_order['expected_fs_avoided_yr']:.2f}/yr</th><th>Assumed</th></tr></tfoot>
  </table>
  {adv_html}{vs_html}{lc_html}
  <p class="foot">Surface Engineering Note: {escape(work_order['surface_advice'])} (decision support only, not pavement design).</p>
</body>
</html>"""
