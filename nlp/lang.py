"""Language detection for English (en), Hindi (hi), and Telugu (te)."""

from __future__ import annotations

import re

HI_ROMAN_WORDS = {"sadak", "gaav", "mod", "gaddhe", "raat", "barish", "kitne", "chauraha", "lakh"}
TE_ROMAN_WORDS = {"rodd", "malupu", "guntalu", "raatri", "varsham", "gramam", "enno"}


def detect_language(text: str) -> str:
    if not text:
        return "en"
    if re.search(r"[\u0900-\u097F]", text):
        return "hi"
    if re.search(r"[\u0C00-\u0C7F]", text):
        return "te"
    low_words = set(re.findall(r"[a-z]+", text.lower()))
    if low_words & HI_ROMAN_WORDS:
        return "hi"
    if low_words & TE_ROMAN_WORDS:
        return "te"
    return "en"
