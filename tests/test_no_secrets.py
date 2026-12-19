"""Zero-secret scan across all non-.env repository files."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

SECRET_PATTERNS = [
    (re.compile(r"gsk_[A-Za-z0-9]{20,}"), "Groq API key"),
    (re.compile(r"sk-[A-Za-z0-9]{20,}"), "OpenAI-style API key"),
    (re.compile(r"ghp_[A-Za-z0-9]{20,}"), "GitHub personal access token"),
    (re.compile(r"AIza[A-Za-z0-9_-]{30,}"), "Google API key"),
]

SKIP_DIRS = {".git", "node_modules", "dist", ".pytest_cache", "artifacts", "__pycache__", ".venv"}


def test_no_secret_keys_in_repo():
    violations = []
    for path in ROOT.rglob("*"):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.parts):
            continue
        if path.name.startswith(".env"):
            continue
        if path.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp", ".pdf", ".parquet", ".joblib", ".pt"}:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        rel = path.relative_to(ROOT).as_posix()
        for pat, desc in SECRET_PATTERNS:
            if pat.search(text):
                violations.append(f"{rel}: matched {desc}")
    assert not violations, "Secret scan failed:\n" + "\n".join(violations)
