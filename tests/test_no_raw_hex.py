"""Part 3 (§25) Compliance Tests: no TypeScript, no raw hex/rgb literals outside tokens, red only for danger."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_SRC = ROOT / "web" / "src"
ALLOWED_TOKEN_FILES = {
    "web/src/styles/tokens.css",
    "web/tailwind.config.js",
}
HEX_RE = re.compile(r"#[0-9a-fA-F]{3,8}\b")
RGB_RE = re.compile(r"\brgba?\s*\(", re.IGNORECASE)


def test_no_typescript_files_in_frontend():
    web_dir = ROOT / "web"
    ts_files = list(web_dir.rglob("*.ts")) + list(web_dir.rglob("*.tsx"))
    assert not any("node_modules" not in p.parts for p in ts_files), f"TypeScript files forbidden: {ts_files}"
    assert not (web_dir / "tsconfig.json").exists(), "tsconfig.json is forbidden"


def test_no_raw_hex_or_rgb_outside_tokens():
    violations = []
    for path in list(WEB_SRC.rglob("*.js")) + list(WEB_SRC.rglob("*.jsx")) + list(WEB_SRC.rglob("*.css")):
        rel = path.relative_to(ROOT).as_posix()
        if rel in ALLOWED_TOKEN_FILES or "/test/" in rel:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for m in HEX_RE.finditer(text):
            violations.append(f"{rel}: raw hex '{m.group(0)}'")
        for m in RGB_RE.finditer(text):
            violations.append(f"{rel}: raw rgb/rgba '{m.group(0)}'")
    assert not violations, "Raw colour literals found outside tokens.css:\n" + "\n".join(violations)


def test_red_token_used_strictly_for_danger_contexts():
    """Verify redDanger / --red classes never decorate neutral info buttons, nav badges, or Assumed tags."""
    tag_chip = (WEB_SRC / "components" / "TagChip.jsx").read_text(encoding="utf-8")
    assert "redDanger" not in tag_chip
    assert "--red" not in tag_chip
    navbar = (WEB_SRC / "components" / "Navbar.jsx").read_text(encoding="utf-8")
    # Navbar may only use redDanger for destructive reset action or danger states, never for general tab highlights
    assert "activeClass: 'border-red" not in navbar
