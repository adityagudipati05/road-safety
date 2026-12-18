"""NaN-safe numeric and boolean coercion helpers for raw stretch dicts."""

from __future__ import annotations

import math
from typing import Any


def is_missing(val: Any) -> bool:
    return val is None or (isinstance(val, float) and math.isnan(val))


def as_float(val: Any, default: float = 0.0) -> float:
    if is_missing(val):
        return default
    try:
        f = float(val)
        return default if math.isnan(f) else f
    except (TypeError, ValueError):
        return default


def as_int(val: Any, default: int = 0) -> int:
    return int(round(as_float(val, float(default))))


def as_bool(val: Any, default: bool = False) -> bool:
    if is_missing(val):
        return default
    if isinstance(val, bool):
        return val
    return as_float(val, 1.0 if default else 0.0) >= 0.5
