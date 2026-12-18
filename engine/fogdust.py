"""Micro-climate Fog/Dust Corridor alert engine."""

from __future__ import annotations

from typing import Any, Dict


def evaluate_fog_dust_corridor(stretch: Dict[str, Any]) -> Dict[str, Any]:
    """Flag fog/dust corridors and prescribe active solar LED studs + close chevrons."""
    fog_corridor = bool(int(stretch.get("fog_dust_corridor") or 0))
    fog_crashes = int(stretch.get("fog_dust_crashes") or 0)
    flagged = fog_corridor or fog_crashes >= 1

    action = (
        "Upgrade reflective studs to active solar LED studs + closer-spaced fog-zone chevrons"
        if flagged
        else "Standard spacing and delineation"
    )
    return {
        "flagged": flagged,
        "fog_dust_corridor": fog_corridor,
        "fog_dust_crashes": fog_crashes,
        "recommended_upgrade": action,
        "tag": "Suggested" if flagged else "Measured",
    }
