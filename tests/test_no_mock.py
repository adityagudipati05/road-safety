"""Step 1 Gate: Zero-mock / zero-default scan across the product path."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Product-path directories/files scanned strictly for mock/demo/fallback patterns.
# Allow-listed: tools/, tests/, Training Data Explorer tabs & explorer router.
SCAN_DIRS = ["api", "engine", "nlp", "ml", "web/src"]
ALLOWLIST_FILES = {
    "api/routers/analytics.py",  # will be relocated into api/routers/explorer.py
    "api/routers/explorer.py",
    "web/src/tabs/OverviewTab.jsx",
    "web/src/tabs/PriorityListTab.jsx",
    "web/src/tabs/AnalyticsTab.jsx",
    "web/src/tabs/ExplorerTab.jsx",
}

FORBIDDEN_LITERALS = [
    "SYN-",
    "Demo values",
    "Synthetic rural-road data (seed 2026)",
]

FORBIDDEN_REGEXES = [
    (re.compile(r"\b(mock|dummy)\b", re.IGNORECASE), "mock/dummy identifier"),
    (
        re.compile(r"(radius|postedLimit|widthM|carriageway_width_m|posted_speed_limit_kmh|effective_radius_m)[^\n]{0,30}(\|\||\?\?|or)\s*(120|180|250|1500|7\.0|80|60)\b"),
        "hard-coded numeric fallback for radius/speed/width",
    ),
]


def test_no_mock_or_silent_fallbacks_in_product_path():
    violations = []
    for d in SCAN_DIRS:
        base = ROOT / d
        if not base.exists():
            continue
        for path in base.rglob("*"):
            if not path.is_file() or path.suffix not in {".py", ".js", ".jsx"}:
                continue
            rel = path.relative_to(ROOT).as_posix()
            if rel in ALLOWLIST_FILES or "/test/" in rel:
                continue
            text = path.read_text(encoding="utf-8", errors="ignore")

            for lit in FORBIDDEN_LITERALS:
                if lit in text:
                    violations.append(f"{rel}: forbidden literal '{lit}'")

            for pat, desc in FORBIDDEN_REGEXES:
                for m in pat.finditer(text):
                    violations.append(f"{rel}: {desc} -> '{m.group(0)}'")

            if "Math.random" in text and rel != "web/src/sim/DriveSimulation.jsx":
                violations.append(f"{rel}: Math.random forbidden outside simulation animation jitter")

    assert not violations, "Mock/fallback scan failed:\n" + "\n".join(violations)
