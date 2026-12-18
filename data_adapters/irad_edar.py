"""YAML-driven iRAD / eDAR export column mapper (§3.2).

Maps an Indian iRAD or eDAR stretch/crash CSV export into canonical feature_registry names
without inventing unmapped fields.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
import yaml


def load_mapping_yaml(mapping_path: Path) -> Dict[str, Any]:
    with open(mapping_path, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f) or {}
    if "column_map" not in cfg or not isinstance(cfg["column_map"], dict):
        raise ValueError(f"{mapping_path} must declare a 'column_map' dictionary.")
    return cfg


def map_irad_edar_dataframe(df_raw: pd.DataFrame, mapping_cfg: Dict[str, Any]) -> pd.DataFrame:
    """Rename declared columns from iRAD/eDAR schema -> canonical schema and apply value maps.

    Unknown or missing declared source columns fail loudly; optional canonical fields absent
    from the source are preserved as NaN rather than fabricated.
    """
    col_map: Dict[str, str] = mapping_cfg["column_map"]
    value_maps: Dict[str, Dict[Any, Any]] = mapping_cfg.get("value_maps", {})
    required_sources: List[str] = mapping_cfg.get("required_source_columns", [])

    missing_req = [c for c in required_sources if c not in df_raw.columns]
    if missing_req:
        raise ValueError(f"iRAD/eDAR input CSV missing declared required columns: {missing_req}")

    out = pd.DataFrame(index=df_raw.index)
    for src_col, canon_col in col_map.items():
        if src_col not in df_raw.columns:
            out[canon_col] = np.nan
            continue
        series = df_raw[src_col].copy()
        if canon_col in value_maps:
            vmap = value_maps[canon_col]
            norm_vmap = {}
            for k, v in vmap.items():
                if k is True:
                    norm_vmap.update({"yes": v, "true": v, "1": v, True: v})
                elif k is False:
                    norm_vmap.update({"no": v, "false": v, "0": v, False: v})
                else:
                    norm_vmap[k] = v
                    norm_vmap[str(k).strip().lower()] = v
            series = series.map(lambda x: norm_vmap.get(x, norm_vmap.get(str(x).strip().lower(), x)))
        out[canon_col] = series

    return out
