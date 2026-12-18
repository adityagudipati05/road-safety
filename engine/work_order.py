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
        "disclaimer": (
            "Simulated data (seed 2026) and Assumed unit rates/effect sizes (config/fixes.yaml). "
            "Verify against state PWD Schedule of Rates, supplier quotes, and IRC codes before execution."
        ),
    }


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
  <p class="foot">Surface Engineering Note: {escape(work_order['surface_advice'])} (decision support only, not pavement design).</p>
</body>
</html>"""
