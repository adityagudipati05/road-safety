"""Deterministic rule-based road-stretch extractor (works 100% offline with zero LLM)."""

from __future__ import annotations

import re
from typing import Any, Dict, List

from nlp.field_registry import normalize_digits

STATE_ALIASES = {
    "telangana": "Telangana",
    "nalgonda": "Telangana",
    "hyderabad": "Telangana",
    "warangal": "Telangana",
    "andhra pradesh": "Andhra Pradesh",
    "vijayawada": "Andhra Pradesh",
    "visakhapatnam": "Andhra Pradesh",
    "guntur": "Andhra Pradesh",
    "tamil nadu": "Tamil Nadu",
    "chennai": "Tamil Nadu",
    "madurai": "Tamil Nadu",
    "coimbatore": "Tamil Nadu",
    "karnataka": "Karnataka",
    "bengaluru": "Karnataka",
    "mysuru": "Karnataka",
    "hubballi": "Karnataka",
    "maharashtra": "Maharashtra",
    "pune": "Maharashtra",
    "nagpur": "Maharashtra",
    "nashik": "Maharashtra",
    "madhya pradesh": "Madhya Pradesh",
    "bhopal": "Madhya Pradesh",
    "indore": "Madhya Pradesh",
    "uttar pradesh": "Uttar Pradesh",
    "lucknow": "Uttar Pradesh",
    "kanpur": "Uttar Pradesh",
    "rajasthan": "Rajasthan",
    "jaipur": "Rajasthan",
    "udaipur": "Rajasthan",
    "gujarat": "Gujarat",
    "ahmedabad": "Gujarat",
    "surat": "Gujarat",
    "odisha": "Odisha",
    "bhubaneswar": "Odisha",
    "bihar": "Bihar",
    "patna": "Bihar",
    "west bengal": "West Bengal",
    "kolkata": "West Bengal",
    "himachal pradesh": "Himachal Pradesh",
    "shimla": "Himachal Pradesh",
    "uttarakhand": "Uttarakhand",
    "dehradun": "Uttarakhand",
}

NUMBER_WORDS = {
    "zero": 0, "no": 0, "none": 0, "one": 1, "two": 2, "three": 3, "four": 4,
    "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
}


def _add_field(fields: Dict[str, Any], name: str, value: Any, source: str, quote: str, approximate: bool = False, correction: bool = False) -> None:
    fields[name] = {
        "value": value,
        "source": source,
        "quote": quote,
        "approximate": approximate,
        "correction": correction,
    }


def _detect_intent(text_norm: str, fields_found: Dict[str, Any], hints_found: Dict[str, Any], whatif_edits: Dict[str, Any]) -> str:
    low = text_norm.lower().strip()
    if any(p in low for p in ("new stretch", "another road", "start a new", "fresh road")):
        return "new_stretch"
    if low in ("reset", "clear", "start over"):
        return "reset"
    if any(p in low for p in ("show what you have", "what do you have", "summary so far")):
        return "show_state"
    if any(p in low for p in ("what's missing", "what is missing", "missing fields")):
        return "what_missing"
    if any(p in low for p in ("skip this section", "skip section")):
        return "skip_section"
    if any(p in low for p in ("compare with", "compare cases", "compare stretches")):
        return "compare_cases"
    if any(p in low for p in ("don't know", "dont know", "not sure", "no idea", "unknown")) and not fields_found:
        return "unknown_answer"
    if re.search(r"\b(what if|suppose|if i add|if we add|if i reduce|if we cut|if i put)\b", low):
        return "whatif"
    if re.search(r"\b(budget|lakh|crore|₹|rs\.?|inr)\b", low) and not fields_found.get("road_class"):
        return "budget"
    if any(p in low for p in ("actually", "correction", "instead of", "not 150", "make it", "change ")) and (fields_found or whatif_edits):
        return "correct"
    if any(p in low for p in ("export", "work order", "download")):
        return "export"
    if not fields_found and not hints_found and not whatif_edits:
        if any(p in low for p in ("why is", "explain", "shap")):
            return "explain_why"
        if any(p in low for p in ("weather", "hello", "hi", "hey", "joke", "who are you")):
            return "out_of_scope"
    return "describe"


WHATIF_SPLIT_RE = re.compile(
    r"\b(what\s+if|suppose|if\s+i\s+add|if\s+we\s+add|if\s+i\s+reduce|if\s+we\s+cut|if\s+i\s+put)\b",
    re.IGNORECASE,
)


def _parse_whatif_edits(edits_norm: str) -> Dict[str, Any]:
    """Parse ONLY the post-trigger segment of a message into whatif_edits."""
    edits: Dict[str, Any] = {}
    if not edits_norm.strip():
        return edits
    low = edits_norm.lower()

    m_lit = re.search(r"\b(?:add|install|put|turn\s+on|with)[^.;\n]{0,30}\b(?:street\s*)?lights?\b|\blighting\b", low)
    if m_lit:
        _add_field(edits, "street_lit", 1, "Stated", m_lit.group(0).strip())
    elif re.search(r"\b(remove\s+(?:street\s*)?lights?|unlit)\b", low):
        _add_field(edits, "street_lit", 0, "Stated", "remove street lights")

    for t_field, pat in [
        ("has_chevrons", r"\bchevrons?\b"),
        ("has_solar_studs", r"\b(?:solar\s+)?studs?\b"),
        ("has_rumble_strips", r"\brumble\s+strips?\b"),
        ("has_speed_signs", r"\bspeed\s+signs?\b"),
        ("shoulder_paved", r"\bpav(?:e|ed)\s+shoulders?\b"),
    ]:
        m_t = re.search(pat, low)
        if m_t:
            _add_field(edits, t_field, 1, "Stated", m_t.group(0))

    lim_matches = list(
        re.finditer(
            r"(?:(?:cut|reduce|lower|drop|set|change)(?:\s+the)?\s+(?:speed\s+)?limit\s+to|limit\s+to|speed\s+to)\s*(\d{2,3})\s*(km/?h|kmph|mph)?",
            low,
        )
    )
    if lim_matches:
        last_m = lim_matches[-1]
        spd = float(last_m.group(1))
        if last_m.group(2) and "mph" in last_m.group(2):
            spd = round(spd * 1.60934)
        _add_field(edits, "posted_speed_limit_kmh", spd, "Stated", last_m.group(0).strip())

    return edits


def parse_road_text(text: str, pending_field: str | None = None) -> Dict[str, Any]:
    """Deterministically parse a user description into structured case fields, hints, segments, and intent."""
    full_norm = normalize_digits(text)
    split_m = WHATIF_SPLIT_RE.search(full_norm)
    if split_m:
        base_norm = full_norm[: split_m.start()].strip()
        edits_norm = full_norm[split_m.start() :].strip()
    else:
        base_norm = full_norm
        edits_norm = ""

    norm = base_norm
    low = norm.lower()

    fields: Dict[str, Any] = {}
    hints: Dict[str, str] = {}
    whatif_edits: Dict[str, Any] = _parse_whatif_edits(edits_norm)
    segments: List[Dict[str, Any]] = []
    is_corr = bool(re.search(r"\b(actually|correction|instead of|make it|change to)\b", low))
    target_bucket = fields

    # 1. Road class
    m = re.search(r"\b(nh|national\s+highway)(?:[-\s]*\d+)?\b", low)
    if m:
        _add_field(fields, "road_class", "NH", "Stated", m.group(0), correction=is_corr)
    else:
        m = re.search(r"\b(sh|state\s+highway)(?:[-\s]*\d+)?\b", low)
        if m:
            _add_field(fields, "road_class", "SH", "Stated", m.group(0), correction=is_corr)
        else:
            m = re.search(r"\b(dr|mdr|odr|district\s+road|rural\s+road|village\s+road)\b", low)
            if m:
                _add_field(fields, "road_class", "DR", "Stated", m.group(0), correction=is_corr)

    # 2. State & Stretch label
    for alias, st_name in STATE_ALIASES.items():
        if re.search(rf"\b{re.escape(alias)}\b", low):
            src = "Stated" if alias == st_name.lower() else "Inferred"
            _add_field(fields, "state", st_name, src, alias)
            break

    m_loc = re.search(r"(?:near|at|in)\s+([A-Z][A-Za-z0-9\-\s]{2,25})", norm)
    if m_loc:
        _add_field(fields, "stretch_label", m_loc.group(0).strip(), "Stated", m_loc.group(0).strip())

    # 3. Length (km, metres, miles) — avoid matching km/h or km marker ranges like km 0-2
    m_len = re.search(r"(?:about|around|roughly|~)?\s*(\d+(?:\.\d+)?)\s*(?:km|kilometres?|kilometers?)\b(?!\s*/\s*h|\s*[-–]\s*\d)", low)
    if m_len:
        approx = any(w in m_len.group(0) for w in ("about", "around", "roughly", "~"))
        _add_field(fields, "length_km", float(m_len.group(1)), "Stated", m_len.group(0).strip(), approximate=approx)
    else:
        m_miles = re.search(r"(\d+(?:\.\d+)?)\s*miles?\b", low)
        if m_miles:
            _add_field(fields, "length_km", round(float(m_miles.group(1)) * 1.60934, 2), "Stated", m_miles.group(0))

    # 4. Terrain
    if re.search(r"\b(plain|flat)\b", low):
        _add_field(fields, "terrain", "plain", "Stated", re.search(r"\b(plain|flat)\b", low).group(0))
    elif re.search(r"\b(hilly|hill|ghat|mountain)\b", low):
        _add_field(fields, "terrain", "hilly", "Stated", re.search(r"\b(hilly|hill|ghat|mountain)\b", low).group(0))
    elif re.search(r"\b(rolling|undulating)\b", low):
        _add_field(fields, "terrain", "rolling", "Stated", re.search(r"\b(rolling|undulating)\b", low).group(0))

    # 5. Lane config & Carriageway width
    m_w = re.search(r"(\d+(?:\.\d+)?)\s*(?:m|metre|metres|meter|meters)\s*(?:wide|width|carriageway|road)?", low)
    # Exclude radius/pothole matches when extracting carriageway width
    if re.search(r"\b(four[- ]lane|4[- ]lane)\b", low):
        _add_field(fields, "lane_config", "four_lane_divided", "Stated", re.search(r"\b(four[- ]lane|4[- ]lane)[^\.,;]*", low).group(0))
        if not fields.get("carriageway_width_m"):
            _add_field(fields, "carriageway_width_m", 14.0, "Inferred", "four-lane")
    elif re.search(r"\b(two[- ]lane|2[- ]lane)\b", low):
        _add_field(fields, "lane_config", "two_lane", "Stated", re.search(r"\b(two[- ]lane|2[- ]lane)\b", low).group(0))
        if re.search(r"(\d+(?:\.\d+)?)\s*(?:m|metre|meter)", low):
            pass
    elif re.search(r"\b(intermediate[- ]lane|1\.5[- ]lane)\b", low):
        _add_field(fields, "lane_config", "intermediate", "Stated", re.search(r"\b(intermediate[- ]lane|1\.5[- ]lane)\b", low).group(0))
    elif re.search(r"\b(single[- ]lane|1[- ]lane|one[- ]lane)\b", low):
        _add_field(fields, "lane_config", "single", "Stated", re.search(r"\b(single[- ]lane|1[- ]lane|one[- ]lane)\b", low).group(0))
        _add_field(fields, "carriageway_width_m", 3.75, "Inferred", "single lane")

    # Explicit width like "two-lane 7 m", "intermediate lane 5.5 m", "width 5.5 m" or "24 ft"
    m_w2 = re.search(
        r"(?:width\s*(?:is|of)?\s*|(?:four[- ]lane(?:\s+divided)?|two[- ]lane|intermediate(?:[- ]lane)?|single[- ]lane)\s+)(\d+(?:\.\d+)?)\s*(m|metre|metres|meter|meters|ft|feet)\b",
        low,
    )
    if m_w2:
        val_w = float(m_w2.group(1))
        if m_w2.group(2) in ("ft", "feet"):
            val_w = round(val_w * 0.3048, 2)
        if 2.5 <= val_w <= 15.0:
            _add_field(fields, "carriageway_width_m", val_w, "Stated", m_w2.group(0).strip())
            if "lane_config" not in fields:
                lc = "single" if val_w < 4.5 else ("intermediate" if val_w < 6.2 else ("two_lane" if val_w < 10.0 else "four_lane_divided"))
                _add_field(fields, "lane_config", lc, "Inferred", m_w2.group(0).strip())

    # Shoulders
    if re.search(r"\b(unpaved\s+shoulders?|earthen\s+shoulders?|kachha\s+shoulders?|mud\s+shoulders?|no\s+paved\s+shoulders?)\b", low):
        _add_field(target_bucket, "shoulder_paved", 0, "Stated", re.search(r"\b(unpaved|earthen|kachha|mud|no paved)\s+shoulders?\b", low).group(0))
    elif re.search(r"\b(paved\s+shoulders?|pave\s+shoulders?|shoulders?\s+paved)\b", low):
        _add_field(target_bucket, "shoulder_paved", 1, "Stated", re.search(r"\b(paved\s+shoulders?|pave\s+shoulders?|shoulders?\s+paved)\b", low).group(0))

    # 6. Curve & radius (ranges, approximate, or straight)
    m_rrange = re.search(r"radius[^0-9]{0,16}(\d+)\s*(?:-|to|–)\s*(\d+)\s*(m|metre|meter)?", low)
    m_rad = re.search(r"(?:radius(?:\s*(?:is|of|around|about))?\s*|r\s*=\s*)(\d+(?:\.\d+)?)\s*(m|metre|metres|meter|meters)?\b", low)
    m_corr_rad = re.search(r"(?:actually|make\s+it|not\s+\d+[, ]+)\s*(\d+)\s*(m\b)?", low) if "radius" in low else None
    if m_rrange:
        lo_r, hi_r = float(m_rrange.group(1)), float(m_rrange.group(2))
        mid_r = round((lo_r + hi_r) / 2.0, 1)
        _add_field(target_bucket, "min_curve_radius_m", mid_r, "Stated", m_rrange.group(0), approximate=True, correction=is_corr)
        _add_field(target_bucket, "is_curve", 1 if mid_r < 500 else 0, "Calculated", m_rrange.group(0))
    elif m_rad:
        rv = float(m_rad.group(1))
        approx = any(w in m_rad.group(0) for w in ("around", "about", "roughly", "~"))
        _add_field(target_bucket, "min_curve_radius_m", rv, "Stated", m_rad.group(0).strip(), approximate=approx, correction=is_corr)
        _add_field(target_bucket, "is_curve", 1 if rv < 500 else 0, "Calculated", m_rad.group(0).strip())
    elif m_corr_rad:
        rv = float(m_corr_rad.group(1))
        _add_field(target_bucket, "min_curve_radius_m", rv, "Stated", m_corr_rad.group(0).strip(), correction=True)
        _add_field(target_bucket, "is_curve", 1 if rv < 500 else 0, "Calculated", m_corr_rad.group(0).strip())
    elif re.search(r"\b(all\s+straight|straight\s+road|straight\s+stretch|no\s+curves?)\b", low):
        _add_field(fields, "is_curve", 0, "Stated", re.search(r"\b(all\s+straight|straight\s+road|straight\s+stretch|no\s+curves?)\b", low).group(0))
    elif re.search(r"\b(sharp\s+bend|sharp\s+curve|hairpin|s-curve|bend|curve)\b", low):
        q_curve = re.search(r"\b(sharp\s+bend|sharp\s+curve|hairpin|s-curve|bend|curve)\b", low).group(0)
        _add_field(fields, "is_curve", 1, "Stated", q_curve)
        if "sharp" in q_curve or "hairpin" in q_curve:
            hints["min_curve_radius_m"] = q_curve

    # Gradient, superelevation & blind crest
    m_grad = re.search(r"(\d+(?:\.\d+)?)\s*%\s*(?:grade|gradient|slope)|(?:grade|gradient|slope)\s*(?:of|is)?\s*(\d+(?:\.\d+)?)\s*%", low)
    if m_grad:
        _add_field(fields, "max_gradient_pct", float(m_grad.group(1) or m_grad.group(2)), "Stated", m_grad.group(0))
    elif re.search(r"\b(steep\s+downhill|steep\s+slope|steep\s+gradient|steep)\b", low):
        hints["max_gradient_pct"] = re.search(r"\b(steep\s+downhill|steep\s+slope|steep\s+gradient|steep)\b", low).group(0)

    m_super = re.search(r"(\d+(?:\.\d+)?)\s*%\s*superelevation|superelevation\s*(?:of|is)?\s*(\d+(?:\.\d+)?)\s*%", low)
    if m_super:
        _add_field(fields, "superelevation_pct", float(m_super.group(1) or m_super.group(2)), "Stated", m_super.group(0))

    if re.search(r"\b(blind\s+crest|crest\s+glare)\b", low):
        _add_field(fields, "blind_crest", 1, "Stated", re.search(r"\b(blind\s+crest|crest\s+glare)\b", low).group(0))

    # 7. Lighting
    if re.search(r"\b(no\s+street\s*lights?|unlit|no\s+lights?|without\s+lights?|dark\s+at\s+night)\b", low):
        _add_field(fields, "street_lit", 0, "Stated", re.search(r"\b(no\s+street\s*lights?|unlit|no\s+lights?|without\s+lights?|dark\s+at\s+night)\b", low).group(0))
    elif re.search(r"\b(add\s+(?:street\s*)?lights?|street\s*lights?|street\s*lighting|lit\b)\b", low):
        _add_field(target_bucket, "street_lit", 1, "Stated", re.search(r"\b(add\s+(?:street\s*)?lights?|street\s*lights?|street\s*lighting|lit\b)\b", low).group(0))

    # 8. Village, school/market, junctions
    if re.search(r"\b(village\s+crossing|village|habitation|settlement)\b", low):
        _add_field(fields, "village_crossing", 1, "Stated", re.search(r"\b(village\s+crossing|village|habitation|settlement)\b", low).group(0))
    if re.search(r"\b(school|market|haat|bus\s+stop)\b", low):
        _add_field(fields, "school_or_market_nearby", 1, "Stated", re.search(r"\b(school|market|haat|bus\s+stop)\b", low).group(0))

    m_jct = re.search(r"(\d+|one|two|three|four|five)\s+(?:junctions?|intersections?)", low)
    if m_jct:
        tok = m_jct.group(1)
        jval = int(NUMBER_WORDS.get(tok, tok))
        _add_field(fields, "junction_count", jval, "Stated", m_jct.group(0))
    elif re.search(r"\bt-junction\b", low):
        _add_field(fields, "junction_count", 1, "Stated", "T-junction")

    # 9. v85 / 85th-percentile operating speed & posted speed limit (km/h or mph)
    v85_pat = r"(?:v85|85th\s+percentile)(?:\s+speed)?\s*(?:is|of|=|:)?\s*(\d{2,3})\s*(km/?h|kmph|mph)?"
    m_v85 = re.search(v85_pat, low)
    if m_v85:
        v85 = float(m_v85.group(1))
        if m_v85.group(2) and "mph" in m_v85.group(2).lower():
            v85 = round(v85 * 1.60934)
        _add_field(fields, "v85_speed_kmh", v85, "Stated", m_v85.group(0).strip(), correction=is_corr)

    # Strip v85 phrase before running generic "NN km/h" fallback so v85 is never mistaken for posted limit
    low_no_v85 = re.sub(v85_pat, " ", low)
    m_lim = re.search(
        r"(?:speed\s+limit(?:\s+is|\s+to)?|limit(?:\s+is|\s+to)?|reduce(?:\s+the)?\s+limit\s+to|cut(?:\s+the)?\s+limit\s+to)\s*(\d+)\s*(km/?h|kmph|mph)?",
        low_no_v85,
    )
    if not m_lim:
        m_lim = re.search(r"\b(\d{2,3})\s*(km/?h|kmph|mph)\b", low_no_v85)
    if m_lim:
        spd = float(m_lim.group(1))
        unit = (m_lim.group(2) or "km/h").lower()
        if "mph" in unit:
            spd = round(spd * 1.60934)
        _add_field(target_bucket, "posted_speed_limit_kmh", spd, "Stated", m_lim.group(0).strip(), correction=is_corr)

    # 9b. Enforcement type
    if re.search(r"\b(camera\s+enforcement|speed\s+cameras?|cctv\s+enforcement)\b", low):
        _add_field(fields, "enforcement_type", "camera", "Stated", re.search(r"\b(camera\s+enforcement|speed\s+cameras?|cctv\s+enforcement)\b", low).group(0))
    elif re.search(r"\b(police\s+patrol|highway\s+patrol|patrol)\b", low):
        _add_field(fields, "enforcement_type", "patrol", "Stated", re.search(r"\b(police\s+patrol|highway\s+patrol|patrol)\b", low).group(0))
    elif re.search(r"\b(no\s+enforcement|unenforced)\b", low):
        _add_field(fields, "enforcement_type", "none", "Stated", re.search(r"\b(no\s+enforcement|unenforced)\b", low).group(0))

    # 9c. Context overlays (F3–F7: off-grid, animal crossings, bus stops, loose gravel, villages)
    m_off = re.search(r"\b(off[- ]?grid|no\s+power\s+and\s+no\s+network|no\s+grid\s+power|zero\s+grid)\b", low)
    if m_off:
        _add_field(fields, "off_grid_mode", True, "Stated", m_off.group(0))

    m_ani = re.search(
        r"\b(?:stray\s+(?:cattle|cows?|livestock|animals?|dogs?|nilgai)|"
        r"(?:cattle|cows?|nilgai|wildlife|animals?|livestock|stray\s+animals?)\s+crossing|"
        r"animal\s+crossing\s+corridor)\b",
        low,
    )
    if m_ani:
        _add_field(fields, "animal_crossing_corridor", True, "Stated", m_ani.group(0))
        if re.search(r"\b(cattle|cows?|bulls?|buffalo(?:es)?|livestock)\b", low):
            _add_field(fields, "animal_type", "cattle", "Stated", re.search(r"\b(cattle|cows?|bulls?|buffalo(?:es)?|livestock)\b", low).group(0))
        elif re.search(r"\bnilgai\b", low):
            _add_field(fields, "animal_type", "nilgai", "Stated", "nilgai")
        elif re.search(r"\bdogs?\b", low):
            _add_field(fields, "animal_type", "dog", "Stated", re.search(r"\bdogs?\b", low).group(0))
        else:
            _add_field(fields, "animal_type", "other", "Inferred", m_ani.group(0))

    m_bus_lane = re.search(
        r"\b(?:informal\s+bus\s+stops?|unmarked\s+bus\s+stops?|bus\s+stops?\s+in\s+(?:the\s+)?(?:travel\s+)?lane|"
        r"bus\s+stops?\s+on\s+(?:a\s+|the\s+)?(?:curve|bend|crest|blind\s+crest))\b",
        low,
    )
    if m_bus_lane:
        _add_field(fields, "informal_bus_stop_in_lane", True, "Stated", m_bus_lane.group(0))
    m_bus_curve = re.search(
        r"\b(?:bus\s+stops?\s+(?:right\s+|directly\s+)?on\s+(?:a\s+|the\s+)?(?:curve|bend|crest|blind\s+crest)|"
        r"(?:curve|bend|crest)\s+bus\s+stops?)\b",
        low,
    )
    if m_bus_curve:
        _add_field(fields, "bus_stop_on_curve_or_crest", True, "Stated", m_bus_curve.group(0))
    m_bus_cnt = re.search(
        r"\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:informal\s+|unmarked\s+)?bus\s+stops?\b",
        low,
    )
    if m_bus_cnt:
        raw_cnt = m_bus_cnt.group(1)
        cnt_val = int(raw_cnt) if raw_cnt.isdigit() else NUMBER_WORDS.get(raw_cnt, 1)
        if cnt_val >= 1:
            _add_field(fields, "bus_stop_count", cnt_val, "Stated", m_bus_cnt.group(0))

    m_gravel = re.search(
        r"\b(?:loose\s+gravel(?:\s+or\s+mud)?(?:\s+near\s+junctions?)?|"
        r"gravel\s+(?:spill|on\s+(?:the\s+)?(?:curve|bend|road)|near\s+junctions?)|"
        r"mud\s+(?:on\s+road|near\s+junctions?))\b",
        low,
    )
    if m_gravel:
        _add_field(fields, "loose_gravel_or_mud_near_junction", True, "Stated", m_gravel.group(0))
    m_agri = re.search(
        r"\b(?:agricultural\s+turn[- ]?offs?|farm\s+turn[- ]?offs?|tractor\s+turn[- ]?offs?)\b",
        low,
    )
    if m_agri:
        _add_field(fields, "agricultural_turnoffs", True, "Stated", m_agri.group(0))

    m_vcount = re.search(
        r"\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+villages?\b",
        low,
    )
    if m_vcount:
        raw_vc = m_vcount.group(1)
        vc_val = int(raw_vc) if raw_vc.isdigit() else NUMBER_WORDS.get(raw_vc, 1)
        if vc_val >= 1:
            _add_field(fields, "village_count", vc_val, "Stated", m_vcount.group(0))

    # 10. Traffic shares, AADT & vague hints ("lots of trucks", "tractors")
    m_hv = re.search(r"(\d+)\s*%\s*(?:trucks?|heavy\s+vehicles?|buses)", low)
    if m_hv:
        _add_field(fields, "heavy_vehicle_share", round(float(m_hv.group(1)) / 100.0, 3), "Stated", m_hv.group(0))
    elif re.search(r"\b(lots\s+of\s+trucks|many\s+trucks|heavy\s+trucks|truck\s+corridor)\b", low):
        hints["heavy_vehicle_share"] = re.search(r"\b(lots\s+of\s+trucks|many\s+trucks|heavy\s+trucks|truck\s+corridor)\b", low).group(0)

    m_tw_share = re.search(r"(\d{1,3})\s*%\s*(?:two[- ]?wheelers?|2[- ]?wheelers?|bikes?|motorcycles?)", low)
    if not m_tw_share:
        m_tw_share = re.search(r"(?:two[- ]?wheelers?|2[- ]?wheelers?|bikes?|motorcycles?)\s*(?:are|is|share|of|:)?\s*(\d{1,3})\s*%", low)
    if m_tw_share:
        tw_pct = float(m_tw_share.group(1))
        if 0 <= tw_pct <= 95:
            _add_field(fields, "two_wheeler_share", round(tw_pct / 100.0, 3), "Stated", m_tw_share.group(0).strip())

    m_sv = re.search(r"(\d+)\s*%\s*(?:slow\s+vehicles?|tractors?|bullock\s+carts?)", low)
    if m_sv:
        _add_field(fields, "slow_vehicle_share", round(float(m_sv.group(1)) / 100.0, 3), "Stated", m_sv.group(0))
    elif re.search(r"\b(tractors?|bullock\s+carts?|slow\s+vehicles?)\b", low):
        hints["slow_vehicle_share"] = re.search(r"\b(tractors?|bullock\s+carts?|slow\s+vehicles?)\b", low).group(0)

    m_aadt = re.search(r"(\d[\d,]{2,7})\s*(?:vehicles?\s*(?:/|per)\s*day|aadt|vpd)\b", low)
    if not m_aadt:
        m_aadt = re.search(r"\baadt\s*(?:of|is|=|:)?\s*(\d[\d,]{2,7})\b", low)
    if m_aadt:
        _add_field(fields, "aadt", float(m_aadt.group(1).replace(",", "")), "Stated", m_aadt.group(0))
    elif re.search(r"\b(heavy\s+traffic|busy\s+highway|high\s+traffic)\b", low):
        hints["aadt"] = re.search(r"\b(heavy\s+traffic|busy\s+highway|high\s+traffic)\b", low).group(0)

    # 11. Environment & rain
    m_rain = re.search(r"(\d{3,4})\s*mm\s*(?:rain|rainfall)?", low)
    if m_rain:
        _add_field(fields, "annual_rainfall_mm", float(m_rain.group(1)), "Stated", m_rain.group(0))
    elif re.search(r"\b(heavy\s+rain(?:\s+area)?|monsoon\s+rain|heavy\s+rainfall)\b", low):
        hints["annual_rainfall_mm"] = re.search(r"\b(heavy\s+rain(?:\s+area)?|monsoon\s+rain|heavy\s+rainfall)\b", low).group(0)

    if re.search(r"\b(water\s+stands|waterlog(?:ging)?|poor\s+drainage|flood(?:ing|ed)?|blocked\s+drain)\b", low):
        _add_field(fields, "drainage_poor", 1, "Stated", re.search(r"\b(water\s+stands|waterlog(?:ging)?|poor\s+drainage|flood(?:ing|ed)?|blocked\s+drain)\b", low).group(0))
    if re.search(r"\b(fog|dust\s+clouds?|foggy)\b", low):
        _add_field(fields, "fog_dust_corridor", 1, "Stated", re.search(r"\b(fog|dust\s+clouds?|foggy)\b", low).group(0))

    # 12. Surface & Potholes (§15)
    if re.search(r"\b(concrete|cc\s+road|pqc)\b", low):
        _add_field(fields, "surface_type", "concrete", "Stated", re.search(r"\b(concrete|cc\s+road|pqc)\b", low).group(0))
    elif re.search(r"\b(gravel|wbm|katcha|unpaved\s+road)\b", low):
        _add_field(fields, "surface_type", "gravel_wbm", "Stated", re.search(r"\b(gravel|wbm|katcha|unpaved\s+road)\b", low).group(0))
    elif re.search(r"\b(bitumen|asphalt|tarmac|tar\s+road)\b", low):
        _add_field(fields, "surface_type", "bitumen", "Stated", re.search(r"\b(bitumen|asphalt|tarmac|tar\s+road)\b", low).group(0))

    m_sc = re.search(r"\b(good|fair|poor)\s+(?:surface|pavement|road|condition)\b|\bin\s+(good|fair|poor)\b", low)
    if m_sc:
        _add_field(fields, "surface_condition", m_sc.group(1) or m_sc.group(2), "Stated", m_sc.group(0))

    m_pot = re.search(r"(?:about|around|roughly|~)?\s*(\d+|no|zero|few|many)\s*potholes?(?:\s*(?:per|/)\s*km)?", low)
    if m_pot:
        tok = m_pot.group(1)
        if tok in ("no", "zero"):
            _add_field(fields, "potholes_per_km", 0.0, "Stated", m_pot.group(0).strip())
        elif tok == "few":
            _add_field(fields, "potholes_per_km", 2.0, "Inferred", m_pot.group(0).strip(), approximate=True)
        elif tok == "many":
            _add_field(fields, "potholes_per_km", 6.0, "Inferred", m_pot.group(0).strip(), approximate=True)
        else:
            _add_field(fields, "potholes_per_km", float(tok), "Stated", m_pot.group(0).strip(), approximate="about" in m_pot.group(0))

    m_psize = re.search(r"(\d+)\s*cm\s*(?:deep|wide)?\s*pothole", low)
    if m_psize:
        _add_field(fields, "max_pothole_cm", float(m_psize.group(1)), "Stated", m_psize.group(0))

    if re.search(r"potholes?[^\n.;]{0,30}(?:bend|curve|wheel)", low) or re.search(r"(?:bigger\s+ones|some)\s+on\s+the\s+(?:bend|curve)", low):
        _add_field(fields, "potholes_on_curve_or_wheelpath", 1, "Stated", "potholes on bend/wheel-path")

    if re.search(r"\balligator\s+crack", low):
        _add_field(fields, "cracking_level", "alligator", "Stated", "alligator cracking")
    elif re.search(r"\bcracking|cracks\b", low):
        _add_field(fields, "cracking_level", "some", "Stated", "cracking")

    if re.search(r"\b(edge\s+broken|edge\s+breaking|broken\s+edge|crumbling\s+edge)\b", low):
        _add_field(fields, "edge_breaking", 1, "Stated", re.search(r"\b(edge\s+broken|edge\s+breaking|broken\s+edge|crumbling\s+edge)\b", low).group(0))

    m_drop = re.search(r"(\d+(?:\.\d+)?)\s*cm\s*drop-?off", low)
    if m_drop:
        _add_field(fields, "edge_dropoff_cm", float(m_drop.group(1)), "Stated", m_drop.group(0))

    if re.search(r"\b(faded\s+markings?|markings?\s+faded|no\s+lane\s+lines?)\b", low):
        _add_field(fields, "markings_condition", "faded", "Stated", "faded markings")

    # 13. Treatments (active or missing)
    for t_field, pos_pat, neg_pat in [
        ("has_solar_studs", r"\b(?:add\s+|install\s+|has\s+|with\s+)?(?:solar\s+)?studs\b", r"\b(?:no\s+(?:solar\s+)?studs|studs\s+missing)\b"),
        ("has_chevrons", r"\b(?:add\s+|install\s+|has\s+|with\s+)?chevrons?\b", r"\b(?:no\s+chevrons?|chevrons?\s+missing)\b"),
        ("has_rumble_strips", r"\b(?:add\s+|install\s+|has\s+|with\s+)?rumble\s+strips?\b", r"\b(?:no\s+rumble\s+strips?)\b"),
        ("has_speed_signs", r"\b(?:add\s+|install\s+|has\s+|with\s+)?speed\s+signs?\b", r"\b(?:no\s+speed\s+signs?|signs?\s+missing)\b"),
    ]:
        if re.search(neg_pat, low):
            _add_field(fields, t_field, 0, "Stated", re.search(neg_pat, low).group(0))
        elif re.search(pos_pat, low):
            _add_field(target_bucket, t_field, 1, "Stated", re.search(pos_pat, low).group(0))

    # 14. Crash history (strictly distinguishing total vs 3y vs breakdowns)
    m_3y = re.search(r"(\d+|one|two|three|four|five|six|ten)\s+(?:(fatal)\s+)?(?:crash(?:es)?|accidents?)\s+in\s+(?:the\s+)?(?:last|past|prev(?:ious)?)\s+3\s+years", low)
    if m_3y:
        cnt = int(NUMBER_WORDS.get(m_3y.group(1), m_3y.group(1)))
        if m_3y.group(2):
            _add_field(fields, "fatal_serious_prev_3y", cnt, "Stated", m_3y.group(0))
        else:
            _add_field(fields, "crashes_prev_3y", cnt, "Stated", m_3y.group(0))

    m_tot = re.search(r"\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:total\s+)?(?:crash(?:es)?|accidents?)\b(?!\s+in\s+(?:the\s+)?(?:last|past|prev(?:ious)?)\s+3)", low)
    if m_tot:
        cnt = int(NUMBER_WORDS.get(m_tot.group(1), m_tot.group(1)))
        _add_field(fields, "crashes_total", cnt, "Stated", m_tot.group(0))

    m_fat = re.search(r"\b(\d+|one|two|three|four|five)\s+fatal(?:\s+(?:crash(?:es)?|accidents?))?\b(?!\s+in\s+(?:the\s+)?(?:last|past|prev(?:ious)?)\s+3)", low)
    if m_fat:
        _add_field(fields, "fatal_crashes", int(NUMBER_WORDS.get(m_fat.group(1), m_fat.group(1))), "Stated", m_fat.group(0))

    m_ser = re.search(r"\b(\d+|one|two|three|four|five)\s+serious(?:\s+(?:crash(?:es)?|accidents?))?\b", low)
    if m_ser:
        _add_field(fields, "serious_crashes", int(NUMBER_WORDS.get(m_ser.group(1), m_ser.group(1))), "Stated", m_ser.group(0))

    m_nc = re.search(r"(\d+)\s+(?:of\s+(?:the\s+)?\d+\s+)?(?:crashes?\s+)?at\s+night", low)
    if m_nc:
        _add_field(fields, "night_crashes", int(m_nc.group(1)), "Stated", m_nc.group(0))
    elif re.search(r"\bmostly\s+at\s+night\b", low):
        hints["night_crashes"] = "mostly at night"

    m_wc = re.search(r"(\d+)\s+(?:in\s+rain|wet\s+crashes?)", low)
    if m_wc:
        _add_field(fields, "wet_crashes", int(m_wc.group(1)), "Stated", m_wc.group(0))

    m_tc = re.search(r"(\d+)\s+trucks?", low)
    if m_tc and ("crash" in low or "accident" in low):
        _add_field(fields, "truck_bus_crashes", int(m_tc.group(1)), "Stated", m_tc.group(0))

    m_tw = re.search(r"(\d+)\s+(?:two[- ]?wheeler|bike|motorcycle)s?\s+crash", low)
    if m_tw:
        _add_field(fields, "two_wheeler_crashes", int(m_tw.group(1)), "Stated", m_tw.group(0))

    m_ped = re.search(r"(\d+)\s+pedestrians?\s+crash", low)
    if m_ped:
        _add_field(fields, "pedestrian_crashes", int(m_ped.group(1)), "Stated", m_ped.group(0))

    m_ovr = re.search(r"(\d+)\s+(?:over[- ]?speed(?:ing)?)\s+crash", low)
    if m_ovr:
        _add_field(fields, "overspeed_crashes", int(m_ovr.group(1)), "Stated", m_ovr.group(0))

    m_dth = re.search(r"(\d+)\s+(?:deaths?|killed|fatalities)", low)
    if m_dth:
        _add_field(fields, "deaths", int(m_dth.group(1)), "Stated", m_dth.group(0))

    # 14b. Evaluation context (strictly gated on evaluation verb or "for a <vehicle>")
    has_eval_trigger = bool(
        re.search(r"\b(?:evaluate|assess|check|test)\b", low)
        or re.search(r"\bfor\s+(?:a|an)\s+(?:two[- ]?wheeler|2[- ]?wheeler|car|truck|bus|tractor(?:\s+or\s+slow)?|pedestrian)\b", low)
    )
    if has_eval_trigger:
        m_ec = re.search(
            r"\b(?:evaluate|assess|check|test|for\s+(?:a|an)\s+(?:two[- ]?wheeler|2[- ]?wheeler|car|truck|bus|tractor(?:\s+or\s+slow)?|pedestrian))\b.*",
            low,
        )
        eval_clause = m_ec.group(0) if m_ec else low
        m_el = re.search(r"\b(?:at\s+(night)|during\s+(?:the\s+)?(day|night)|(dawn|dusk)|in\s+(?:the\s+)?(daytime))\b", eval_clause)
        if m_el:
            if m_el.group(1) or m_el.group(2) == "night":
                _add_field(fields, "eval_light", "night", "Stated", m_el.group(0))
            elif m_el.group(3):
                _add_field(fields, "eval_light", "dawn_dusk", "Stated", m_el.group(0))
            else:
                _add_field(fields, "eval_light", "day", "Stated", m_el.group(0))
        m_ew = re.search(r"\bin\s+(rain|fog|dust|clear\s+weather)\b|\b(rainy|foggy|dusty)\b", eval_clause)
        if m_ew:
            tok = (m_ew.group(1) or m_ew.group(2) or "").split()[0]
            w_map = {"rain": "rain", "rainy": "rain", "fog": "fog", "foggy": "fog", "dust": "dust", "dusty": "dust", "clear": "clear"}
            if tok in w_map:
                _add_field(fields, "eval_weather", w_map[tok], "Stated", m_ew.group(0))
        m_ev = re.search(r"\bfor\s+(?:a|an)\s+(two[- ]?wheeler|2[- ]?wheeler|car|truck|bus|tractor(?:\s+or\s+slow)?|pedestrian)\b", eval_clause)
        if m_ev:
            raw_v = m_ev.group(1)
            v_norm = "two_wheeler" if "wheeler" in raw_v else ("tractor_or_slow" if "tractor" in raw_v else raw_v)
            _add_field(fields, "eval_primary_vehicle", v_norm, "Stated", m_ev.group(0))

    # 15. Budget extraction
    m_b = re.search(r"(?:₹|rs\.?|inr|budget(?:\s+is|\s+of)?|have)?\s*(\d+(?:\.\d+)?)\s*(lakh|lakhs|crore|crores)\b", low)
    if m_b:
        num = float(m_b.group(1))
        mult = 100000.0 if "lakh" in m_b.group(2) else 10000000.0
        _add_field(fields, "budget_inr", int(round(num * mult)), "Stated", m_b.group(0).strip())

    # 16. Multi-segment detection ("km 0-2 straight, km 2-2.4 sharp curve")
    seg_matches = re.findall(r"km\s*(\d+(?:\.\d+)?)\s*[-–to]+\s*(\d+(?:\.\d+)?)\s*([^,;]+)", low)
    for idx, (s0, s1, desc) in enumerate(seg_matches):
        seg_len = max(0.1, round(float(s1) - float(s0), 2))
        seg_curve = 1 if any(w in desc for w in ("curve", "bend", "hairpin")) else (0 if "straight" in desc else None)
        seg_village = 1 if any(w in desc for w in ("village", "school", "market")) else None
        seg_obj: Dict[str, Any] = {
            "segment_id": f"seg_{idx+1}",
            "label": f"km {s0}–{s1} ({desc.strip()})",
            "length_km": seg_len,
        }
        if seg_curve is not None:
            seg_obj["is_curve"] = seg_curve
            if seg_curve == 1:
                m_sr = re.search(r"r\s*=?\s*(\d+)|radius\s*(\d+)", desc)
                if m_sr:
                    seg_obj["min_curve_radius_m"] = float(m_sr.group(1) or m_sr.group(2))
        if seg_village is not None:
            seg_obj["village_crossing"] = seg_village
        segments.append(seg_obj)

    # 17. Direct answer to a pending follow-up question (e.g. user replies just "180" or "yes" or "no")
    if pending_field and pending_field not in fields and not whatif_edits:
        stripped = low.strip()
        if re.fullmatch(r"\d+(?:\.\d+)?", stripped):
            _add_field(fields, pending_field, float(stripped), "Stated", norm.strip())
        elif stripped in ("yes", "y", "true", "haan", "ha"):
            _add_field(fields, pending_field, 1, "Stated", norm.strip())
        elif stripped in ("no", "n", "false", "nahi"):
            _add_field(fields, pending_field, 0, "Stated", norm.strip())

    intent = _detect_intent(full_norm, fields, hints, whatif_edits)
    return {
        "intent": intent,
        "fields": fields,
        "hints": hints,
        "whatif_edits": whatif_edits,
        "segments": segments,
    }
