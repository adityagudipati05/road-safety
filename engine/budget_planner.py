"""Cost-aware budget optimizer: greedy efficiency + 0/1 discretized DP knapsack."""

from __future__ import annotations

from typing import Any, Dict, List


def optimize_budget(
    twins: List[Dict[str, Any]],
    budget_inr: float,
    state: str | None = None,
    road_class: str | None = None,
    focus: str = "overall",
    mode: str = "dry",
    max_candidates: int = 300,
    rank_by_lifecycle: bool = False,
) -> Dict[str, Any]:
    """Select one treatment bundle per stretch within budget_inr maximizing crashes avoided."""
    budget = max(0, int(round(float(budget_inr))))

    # Filter stretches
    filtered = []
    for t in twins:
        road = t["road"]
        if state and state != "ALL" and road["state"] != state:
            continue
        if road_class and road_class != "ALL" and road["road_class"] != road_class:
            continue
        filtered.append(t)

    candidates = []
    for t in filtered:
        bundle = t["fixes"]["default_bundle"]
        cost = int(bundle["total_cost_inr"])
        avoided = float(bundle["expected_fs_avoided_yr"])
        if cost <= 0 or avoided <= 0 or cost > budget:
            continue

        # Optional focus weighting for ranking/tie-breaking (avoided_yr remains physical estimate)
        focus_mult = 1.0
        if focus == "vru":
            focus_mult = 0.7 + 0.6 * (t["vru"]["vru_score"] / 100.0)
        elif focus == "night":
            ns = float(t["conditions"]["night_share"])
            focus_mult = 0.7 + 0.8 * ns
        elif focus == "monsoon":
            focus_mult = 0.8 + 0.5 * (t["monsoon"]["monsoon_risk_score"] / 100.0)

        selected_details = [
            f for f in t["fixes"]["recommended_fixes"] if f["id"] in bundle["fix_ids"]
        ]
        annualised_cost = round(sum(float(f.get("annualised_cost_inr") or 0.0) for f in selected_details), 2)
        avoided_per_lakh_yr = round(avoided / (annualised_cost / 100000.0), 3) if annualised_cost > 0 else 0.0

        if rank_by_lifecycle:
            eff = (avoided * focus_mult) / max(annualised_cost / 100000.0, 1e-6)
        else:
            eff = (avoided * focus_mult) / (cost / 100000.0)
        candidates.append(
            {
                "stretch_id": t["stretch_id"],
                "display_name": t["display_name"],
                "state": t["road"]["state"],
                "road_class": t["road"]["road_class"],
                "length_km": t["road"]["length_km"],
                "risk_score": t["risk"]["monsoon_risk_score"] if mode == "monsoon" else t["risk"]["risk_score"],
                "vru_score": t["vru"]["vru_score"],
                "confidence": t["risk"]["confidence"]["label"],
                "fix_ids": bundle["fix_ids"],
                "fix_names": bundle["fix_names"],
                "fixes_detail": selected_details,
                "cost_inr": cost,
                "cost_lakh": round(cost / 100000.0, 2),
                "expected_fs_avoided_yr": round(avoided, 3),
                "objective_val": round(avoided * focus_mult, 4),
                "efficiency": round(eff, 4),
                "annualised_cost_inr": annualised_cost,
                "avoided_fs_per_lakh_per_year": avoided_per_lakh_yr,
            }
        )

    # Sort descending by efficiency and keep top ~300 for knapsack DP
    candidates.sort(key=lambda c: (-c["efficiency"], c["cost_inr"]))
    pool = candidates[:max_candidates]

    # 1. Greedy selection
    greedy_selected = []
    rem = budget
    for c in pool:
        if c["cost_inr"] <= rem:
            greedy_selected.append(c)
            rem -= c["cost_inr"]
    greedy_obj = sum(c["objective_val"] for c in greedy_selected)

    # 2. Discretized 0/1 Knapsack DP (unit = ₹5,000 -> ₹10L = 200 steps, ₹1Cr = 2000 steps)
    step = 5000 if budget <= 10000000 else max(5000, budget // 2000)
    cap_units = budget // step
    if cap_units > 0 and pool:
        # Round costs UP to nearest `step` unit so exact cost NEVER exceeds budget!
        weights = [max(1, (c["cost_inr"] + step - 1) // step) for c in pool]
        values = [c["objective_val"] for c in pool]
        n = len(pool)
        dp = [0.0] * (cap_units + 1)
        keep = [[False] * (cap_units + 1) for _ in range(n)]

        for i in range(n):
            w = weights[i]
            v = values[i]
            if w > cap_units:
                continue
            for cap in range(cap_units, w - 1, -1):
                cand_v = dp[cap - w] + v
                if cand_v > dp[cap] + 1e-9:
                    dp[cap] = cand_v
                    keep[i][cap] = True

        dp_selected = []
        c_rem = cap_units
        for i in range(n - 1, -1, -1):
            if keep[i][c_rem]:
                dp_selected.append(pool[i])
                c_rem -= weights[i]
        dp_selected.reverse()

        # Verify exact unrounded cost <= budget (guaranteed because weights rounded UP)
        dp_exact_cost = sum(x["cost_inr"] for x in dp_selected)
        dp_obj = sum(x["objective_val"] for x in dp_selected)

        # Ensure DP >= greedy; if rounding caused a tiny gap and greedy fits, keep greedy
        if dp_exact_cost <= budget and dp_obj >= greedy_obj - 1e-9:
            selected = dp_selected
        else:
            selected = greedy_selected
    else:
        selected = greedy_selected

    # Top up remaining small budget greedily with any unchosen pool items that fit
    chosen_ids = {s["stretch_id"] for s in selected}
    used_cost = sum(s["cost_inr"] for s in selected)
    for c in pool:
        if c["stretch_id"] not in chosen_ids and used_cost + c["cost_inr"] <= budget:
            selected.append(c)
            chosen_ids.add(c["stretch_id"])
            used_cost += c["cost_inr"]

    selected.sort(key=lambda c: -c["efficiency"])
    total_cost = sum(s["cost_inr"] for s in selected)
    total_avoided = round(sum(s["expected_fs_avoided_yr"] for s in selected), 2)
    remaining = budget - total_cost

    # Split by fix type (proportional to fix costs inside each selected bundle)
    split_map: Dict[str, int] = {}
    for s in selected:
        for fd in s["fixes_detail"]:
            name = fd["short_name"]
            split_map[name] = split_map.get(name, 0) + int(fd["cost_inr"])

    budget_split = [
        {
            "fix_type": k,
            "cost_inr": v,
            "cost_lakh": round(v / 100000.0, 2),
            "share_pct": round(100.0 * v / max(total_cost, 1), 1),
        }
        for k, v in sorted(split_map.items(), key=lambda kv: -kv[1])
    ]

    # Scatter data (top 80 candidates + all selected) with "Quick Wins" quadrant
    scatter_pool = {c["stretch_id"]: c for c in pool[:80]}
    for s in selected:
        scatter_pool[s["stretch_id"]] = s
    scatter_list = list(scatter_pool.values())
    med_cost = (
        sorted(x["cost_lakh"] for x in scatter_list)[len(scatter_list) // 2]
        if scatter_list
        else 1.0
    )
    med_avoided = (
        sorted(x["expected_fs_avoided_yr"] for x in scatter_list)[len(scatter_list) // 2]
        if scatter_list
        else 0.1
    )

    scatter_points = []
    qw_avoided = 0.0
    qw_cost = 0.0
    for x in scatter_list:
        is_sel = x["stretch_id"] in chosen_ids
        is_qw = x["cost_lakh"] <= med_cost and x["expected_fs_avoided_yr"] >= med_avoided
        if is_sel and is_qw:
            qw_avoided += x["expected_fs_avoided_yr"]
            qw_cost += x["cost_inr"]
        scatter_points.append(
            {
                "stretch_id": x["stretch_id"],
                "display_name": x["display_name"],
                "cost_lakh": x["cost_lakh"],
                "expected_fs_avoided_yr": x["expected_fs_avoided_yr"],
                "length_m": int(round(x["length_km"] * 1000)),
                "selected": is_sel,
                "quick_win": is_qw,
                "risk_score": x["risk_score"],
            }
        )

    budget_lakh = round(budget / 100000.0, 1)
    top2_split = ", ".join(
        f"₹{b['cost_lakh']:.2f}L on {b['fix_type']}" for b in budget_split[:2]
    )
    caption = (
        f"Within ₹{budget_lakh:g} lakh, {len(selected)} stretches can be treated"
        + (f" ({top2_split})" if top2_split else "")
        + f"; estimated -{total_avoided:.2f} fatal/serious crashes/yr (Assumed effects)."
    )

    vehicle_side_items: List[Dict[str, Any]] = []
    for t in filtered:
        for vf in t["fixes"].get("vehicle_side_fixes") or []:
            vehicle_side_items.append(
                {
                    "stretch_id": t["stretch_id"],
                    "display_name": t["display_name"],
                    "fix_id": vf["id"],
                    "name": vf["name"],
                    "label": vf.get("vehicle_side_label", "vehicle-side fix, not road asphalt"),
                    "cost_inr": vf.get("cost_inr"),
                    "cost_status": vf.get("cost_status", "ok"),
                    "needs_input_field": vf.get("needs_input_field"),
                    "village_count": vf.get("village_count"),
                    "expected_fs_avoided_yr": vf.get("expected_fs_avoided_yr"),
                    "annualised_cost_inr": vf.get("annualised_cost_inr"),
                    "tag": vf.get("tag", "Assumed"),
                    "reason": vf.get("reason", ""),
                }
            )

    lifecycle_total_ann = round(sum(float(s.get("annualised_cost_inr") or 0.0) for s in selected), 2)

    return {
        "budget_inr": budget,
        "budget_lakh": budget_lakh,
        "total_cost_inr": total_cost,
        "total_cost_lakh": round(total_cost / 100000.0, 2),
        "remaining_budget_inr": remaining,
        "stretches_treated": len(selected),
        "estimated_crashes_avoided_yr": total_avoided,
        "selected_stretches": selected,
        "budget_split": budget_split,
        "vehicle_side_items": vehicle_side_items,
        "lifecycle_total_annualised_cost_inr": lifecycle_total_ann,
        "rank_by_lifecycle": rank_by_lifecycle,
        "scatter": {
            "points": scatter_points,
            "median_cost_lakh": round(med_cost, 2),
            "median_avoided_yr": round(med_avoided, 3),
            "quick_win_avoided_share_pct": round(100.0 * qw_avoided / max(total_avoided, 1e-6), 1) if selected else 0.0,
            "quick_win_budget_share_pct": round(100.0 * qw_cost / max(total_cost, 1), 1) if selected else 0.0,
        },
        "caption": caption,
        "tag": "Suggested",
    }
