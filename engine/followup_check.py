"""Follow-up difference-in-differences check against matched untreated control stretches."""

from __future__ import annotations

from typing import Any, Dict, List
import numpy as np
import pandas as pd


def run_followup_check(stretch_id: str, df_all: pd.DataFrame) -> Dict[str, Any]:
    """Compare crash change after treatment flag vs matched untreated control stretches."""
    s_rows = df_all[df_all["stretch_id"] == stretch_id].sort_values("year")
    if s_rows.empty:
        return {"stretch_id": stretch_id, "available": False, "message": "Stretch not found."}

    treat_cols = ["has_chevrons", "has_solar_studs", "has_rumble_strips", "has_speed_signs"]
    any_treat = (s_rows[treat_cols].sum(axis=1) > 0).to_numpy()

    # Find first transition year from 0 -> >0 treatments inside 2017-2023
    treat_year = None
    for idx in range(1, len(s_rows)):
        if not any_treat[idx - 1] and any_treat[idx]:
            treat_year = int(s_rows.iloc[idx]["year"])
            break

    if treat_year is None:
        return {
            "stretch_id": stretch_id,
            "available": False,
            "has_any_treatment": bool(any_treat.any()),
            "message": "No mid-series treatment installation transition (pre -> post) observed in 2016-2024.",
            "caveat": "Small samples and regression-to-the-mean can bias before/after comparisons.",
        }

    pre_treated = s_rows[s_rows["year"] < treat_year]
    post_treated = s_rows[s_rows["year"] >= treat_year]
    t_pre_fs = float(pre_treated["fatal_serious_crashes"].mean())
    t_post_fs = float(post_treated["fatal_serious_crashes"].mean())
    t_delta = t_post_fs - t_pre_fs

    # Match untreated control stretches on road_class, terrain, lane_config, and AADT band
    ref_row = s_rows.iloc[0]
    aadt_val = float(ref_row["aadt"]) if pd.notna(ref_row["aadt"]) else 3000.0
    untreated_ids = (
        df_all.groupby("stretch_id")[treat_cols]
        .sum()
        .sum(axis=1)
        .loc[lambda s: s == 0]
        .index
    )
    cand = df_all[
        df_all["stretch_id"].isin(untreated_ids)
        & (df_all["road_class"] == ref_row["road_class"])
        & (df_all["terrain"] == ref_row["terrain"])
        & (df_all["lane_config"] == ref_row["lane_config"])
    ]
    if cand.empty:
        cand = df_all[df_all["stretch_id"].isin(untreated_ids) & (df_all["road_class"] == ref_row["road_class"])]

    # Filter by similar prior crash level & AADT band
    cand_pre = cand[cand["year"] < treat_year].groupby("stretch_id").agg(
        pre_fs=("fatal_serious_crashes", "mean"),
        aadt_m=("aadt", "mean"),
    )
    cand_post = cand[cand["year"] >= treat_year].groupby("stretch_id").agg(
        post_fs=("fatal_serious_crashes", "mean"),
    )
    matched = cand_pre.join(cand_post, how="inner")
    matched["dist"] = (
        (matched["pre_fs"] - t_pre_fs).abs() * 2.0
        + (matched["aadt_m"].fillna(aadt_val) - aadt_val).abs() / max(aadt_val, 500.0)
    )
    top_controls = matched.nsmallest(min(30, len(matched)), "dist")

    c_pre_fs = float(top_controls["pre_fs"].mean()) if not top_controls.empty else t_pre_fs
    c_post_fs = float(top_controls["post_fs"].mean()) if not top_controls.empty else t_post_fs
    c_delta = c_post_fs - c_pre_fs
    did = round(t_delta - c_delta, 3)

    return {
        "stretch_id": stretch_id,
        "available": True,
        "treatment_year": treat_year,
        "matched_controls_count": int(len(top_controls)),
        "treated": {
            "pre_fs_per_yr": round(t_pre_fs, 3),
            "post_fs_per_yr": round(t_post_fs, 3),
            "change": round(t_delta, 3),
        },
        "control": {
            "pre_fs_per_yr": round(c_pre_fs, 3),
            "post_fs_per_yr": round(c_post_fs, 3),
            "change": round(c_delta, 3),
        },
        "difference_in_differences": did,
        "interpretation": (
            f"Relative to {len(top_controls)} matched untreated stretches, fatal/serious crashes changed by {did:+.3f}/yr after {treat_year}."
        ),
        "caveat": (
            "Warning: Single-stretch follow-up has small sample noise and is subject to regression-to-the-mean if stretches were treated after a spike year."
        ),
        "tag": "Calculated",
    }
