"""OpenStreetMap road geometry adapter (§3.2): compute minimum curve radius from coordinates."""

from __future__ import annotations

import math
from typing import List, Optional, Tuple


def _latlon_to_local_m(lat: float, lon: float, ref_lat: float, ref_lon: float) -> Tuple[float, float]:
    earth_r = 6371000.0
    x = math.radians(lon - ref_lon) * earth_r * math.cos(math.radians(ref_lat))
    y = math.radians(lat - ref_lat) * earth_r
    return x, y


def menger_radius_m(p1: Tuple[float, float], p2: Tuple[float, float], p3: Tuple[float, float]) -> Optional[float]:
    """Return circumradius R (m) through 3 local XY points; None if collinear."""
    x1, y1 = p1
    x2, y2 = p2
    x3, y3 = p3
    a = math.hypot(x2 - x1, y2 - y1)
    b = math.hypot(x3 - x2, y3 - y2)
    c = math.hypot(x3 - x1, y3 - y1)
    if min(a, b, c) < 1.0:
        return None
    twice_area = abs((x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1))
    if twice_area < 1e-3:
        return None
    return (a * b * c) / (2.0 * twice_area)


def estimate_curve_from_polyline(
    coords_latlon: List[Tuple[float, float]],
    curve_threshold_m: float = 500.0,
) -> dict:
    """Compute min_curve_radius_m, length_km, and is_curve from an ordered list of (lat, lon) points."""
    if len(coords_latlon) < 3:
        return {"min_curve_radius_m": None, "is_curve": 0, "length_km": 0.0}

    ref_lat, ref_lon = coords_latlon[0]
    xy = [_latlon_to_local_m(lat, lon, ref_lat, ref_lon) for lat, lon in coords_latlon]

    total_m = 0.0
    for i in range(1, len(xy)):
        total_m += math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1])

    radii: List[float] = []
    for i in range(1, len(xy) - 1):
        r = menger_radius_m(xy[i - 1], xy[i], xy[i + 1])
        if r is not None:
            radii.append(r)

    min_r = round(min(radii), 1) if radii else None
    is_curve = 1 if (min_r is not None and min_r < curve_threshold_m) else 0
    return {
        "min_curve_radius_m": min_r,
        "is_curve": is_curve,
        "length_km": round(total_m / 1000.0, 3),
    }
