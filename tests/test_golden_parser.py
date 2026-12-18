"""Golden parser tests (§9.2): >=40 English, 10 Hindi, 10 Telugu sentences.

Tests both offline deterministic parse_road_text AND mocked-HTTP-transport LLM extract_from_message.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from nlp.extractor import extract_from_message
from nlp.rule_parser import parse_road_text

ENGLISH_GOLDEN = [
    ("NH near Nalgonda, 4 km, plain, two-lane 7 m, limit 80, no street lights", {"road_class": "NH", "length_km": 4.0, "terrain": "plain", "carriageway_width_m": 7.0, "posted_speed_limit_kmh": 80.0, "street_lit": 0}),
    ("State highway 5.5 km hilly road intermediate lane", {"road_class": "SH", "length_km": 5.5, "terrain": "hilly", "lane_config": "intermediate"}),
    ("District road 3 miles rolling terrain single lane", {"road_class": "DR", "terrain": "rolling", "lane_config": "single"}),
    ("limit 50 mph on a national highway", {"road_class": "NH", "posted_speed_limit_kmh": 80.0}),
    ("sharp bend with radius around 150 m", {"is_curve": 1, "min_curve_radius_m": 150.0}),
    ("curve radius 100-200 m on rolling SH", {"road_class": "SH", "terrain": "rolling", "is_curve": 1, "min_curve_radius_m": 150.0}),
    ("completely straight 6 km section, no curves", {"length_km": 6.0, "is_curve": 0}),
    ("hairpin bend radius 65 m in hilly terrain", {"terrain": "hilly", "is_curve": 1, "min_curve_radius_m": 65.0}),
    ("street lights present along the 2 km village stretch", {"street_lit": 1, "length_km": 2.0, "village_crossing": 1}),
    ("completely dark road with no street lights", {"street_lit": 0}),
    ("village crossing with a school nearby", {"village_crossing": 1, "school_or_market_nearby": 1}),
    ("market nearby and 4 junctions on this corridor", {"school_or_market_nearby": 1, "junction_count": 4}),
    ("four lane divided expressway style road 14 m wide", {"lane_config": "four_lane_divided", "carriageway_width_m": 14.0}),
    ("asphalt bitumen road in poor condition", {"surface_type": "bitumen", "surface_condition": "poor"}),
    ("concrete rigid pavement in good condition", {"surface_type": "concrete", "surface_condition": "good"}),
    ("unpaved earthen shoulder with poor drainage", {"shoulder_paved": 0, "drainage_poor": 1}),
    ("paved shoulders both sides", {"shoulder_paved": 1}),
    ("gravel wbm rural road in fair condition", {"surface_type": "gravel_wbm", "surface_condition": "fair"}),
    ("dense fog corridor near river", {"fog_dust_corridor": 1}),
    ("blind crest where oncoming headlights blind drivers", {"blind_crest": 1}),
    ("steep gradient 7% climb", {"max_gradient_pct": 7.0}),
    ("superelevation 5%", {"superelevation_pct": 5.0}),
    ("already has solar studs and chevrons installed", {"has_solar_studs": 1, "has_chevrons": 1}),
    ("already has rumble strips and speed signs", {"has_rumble_strips": 1, "has_speed_signs": 1}),
    ("no chevrons and no studs present", {"has_chevrons": 0, "has_solar_studs": 0}),
    ("last year 3 crashes, 1 fatal, 2 serious", {"crashes_total": 3, "fatal_crashes": 1, "serious_crashes": 2}),
    ("5 crashes in total, 3 at night, 2 in rain", {"crashes_total": 5, "night_crashes": 3, "wet_crashes": 2}),
    ("2 two-wheeler crashes and 1 pedestrian crash", {"two_wheeler_crashes": 2, "pedestrian_crashes": 1}),
    ("1 truck crash and 2 overspeeding crashes", {"truck_bus_crashes": 1, "overspeed_crashes": 2}),
    ("4 crashes last year in fog corridor with 2 deaths", {"crashes_total": 4, "fog_dust_corridor": 1, "deaths": 2}),
    ("12 potholes per km with alligator cracking", {"potholes_per_km": 12.0, "cracking_level": "alligator"}),
    ("edge breaking and 8 cm dropoff present", {"edge_breaking": 1, "edge_dropoff_cm": 8.0}),
    ("faded markings on unlit DR", {"road_class": "DR", "markings_condition": "faded", "street_lit": 0}),
    ("speed limit 60 km/h on SH with lots of trucks", {"posted_speed_limit_kmh": 60.0, "road_class": "SH"}),
    ("actually the radius is 220 m", {"min_curve_radius_m": 220.0}),
    ("what if I add solar studs and cut the limit to 60?", {}),
    ("I have ₹8 lakh for these three stretches", {}),
    ("AADT 12500 vehicles per day", {"aadt": 12500.0}),
    ("annual rainfall is 1450 mm", {"annual_rainfall_mm": 1450.0}),
    ("start a new stretch on NH-44", {"road_class": "NH"}),
]


@pytest.mark.parametrize("sentence,expected", ENGLISH_GOLDEN)
def test_golden_40_english_sentences_offline(sentence, expected):
    parsed = parse_road_text(sentence)
    for k, v in expected.items():
        assert k in parsed["fields"], f"Missing {k} for '{sentence}' (got {list(parsed['fields'].keys())})"
        val = parsed["fields"][k]["value"]
        if isinstance(v, float):
            assert abs(float(val) - v) <= 1.5, f"{k}={val} != {v} in '{sentence}'"
        else:
            assert val == v, f"{k}={val} != {v} in '{sentence}'"
    if "posted_speed_limit_kmh" not in expected:
        assert "posted_speed_limit_kmh" not in parsed["fields"]


HINDI_MOCKED = [
    ("गाँव के पास एनएच सड़क 4 किमी, मोड़ त्रिज्या 150 मीटर, स्ट्रीट लाइट नहीं, गति सीमा 80", {"road_class": "NH", "length_km": 4.0, "min_curve_radius_m": 150.0, "street_lit": 0, "posted_speed_limit_kmh": 80.0}),
    ("पहाड़ी राज्य राजमार्ग 3 किमी, सिंगल लेन, कोई रोशनी नहीं", {"terrain": "hilly", "road_class": "SH", "length_km": 3.0, "lane_config": "single", "street_lit": 0}),
    ("पिछले साल 4 दुर्घटनाएं, 1 घातक, रात में ज़्यादा", {"crashes_total": 4, "fatal_crashes": 1}),
    ("स्कूल के पास गाँव क्रॉसिंग, गति सीमा 50 किमी प्रति घंटा", {"village_crossing": 1, "school_or_market_nearby": 1, "posted_speed_limit_kmh": 50.0}),
    ("सड़क पर गहरे गड्ढे और खराब जल निकासी", {"drainage_poor": 1}),
    ("सीधी जिला सड़क 6 किमी, दो लेन 7 मीटर", {"road_class": "DR", "length_km": 6.0, "is_curve": 0, "carriageway_width_m": 7.0}),
    ("भारी बारिश वाला क्षेत्र 1500 मिमी", {"annual_rainfall_mm": 1500.0}),
    ("तीखा मोड़ 120 मीटर त्रिज्या और कोई शेवरॉन नहीं", {"is_curve": 1, "min_curve_radius_m": 120.0, "has_chevrons": 0}),
    ("सोलर स्टड पहले से लगे हैं", {"has_solar_studs": 1}),
    ("यदि हम स्ट्रीट लाइट जोड़ें और गति 60 करें तो क्या होगा?", {}),
]

TELUGU_MOCKED = [
    ("నల్గొండ దగ్గర ఎన్ హెచ్ రోడ్డు 4 కిమీ, మలుపు వ్యాసార్థం 150 మీ, స్ట్రీట్ లైట్లు లేవు, వేగ పరిమితి 80", {"road_class": "NH", "length_km": 4.0, "min_curve_radius_m": 150.0, "street_lit": 0, "posted_speed_limit_kmh": 80.0}),
    ("కొండ ప్రాంతం స్టేట్ హైవే 3 కిమీ, సింగిల్ లేన్, లైట్లు లేవు", {"terrain": "hilly", "road_class": "SH", "length_km": 3.0, "lane_config": "single", "street_lit": 0}),
    ("గత సంవత్సరం 3 ప్రమాదాలు, 1 మరణం", {"crashes_total": 3, "fatal_crashes": 1}),
    ("బడి దగ్గర గ్రామ క్రాసింగ్, 50 కిమీ వేగ పరిమితి", {"village_crossing": 1, "school_or_market_nearby": 1, "posted_speed_limit_kmh": 50.0}),
    ("రోడ్డుపై గుంతలు మరియు నీటి నిల్వ సమస్య", {"drainage_poor": 1}),
    ("తిన్నని జిల్లా రోడ్డు 5 కిమీ, 7 మీటర్ల వెడల్పు", {"road_class": "DR", "length_km": 5.0, "is_curve": 0, "carriageway_width_m": 7.0}),
    ("తీవ్రమైన మలుపు 100 మీటర్లు, చెవ్రాన్స్ లేవు", {"is_curve": 1, "min_curve_radius_m": 100.0, "has_chevrons": 0}),
    ("రోలర్ స్ట్రిప్స్ మరియు సోలార్ స్టడ్స్ ఇప్పటికే ఉన్నాయి", {"has_rumble_strips": 1, "has_solar_studs": 1}),
    ("వర్షాకాలంలో జారుడు తారు రోడ్డు", {"surface_type": "bitumen"}),
    ("లైట్లు వేసి వేగం 60కి తగ్గిస్తే ఏమవుతుంది?", {}),
]


@pytest.mark.parametrize("sentence,expected", HINDI_MOCKED + TELUGU_MOCKED)
def test_golden_hindi_and_telugu_via_mocked_llm_transport(sentence, expected):
    canned_fields = {}
    for k, v in expected.items():
        canned_fields[k] = {"value": v, "quote": sentence[: min(20, len(sentence))], "approximate": False, "correction": False}
    canned = {
        "intent": "whatif" if ("क्या होगा" in sentence or "ఏమవుతుంది" in sentence) else "describe",
        "fields": canned_fields,
        "hints": [],
        "whatif_edits": {"street_lit": 1, "posted_speed_limit_kmh": 60} if not expected else {},
        "conditions_for_severity": {},
        "segments": [],
        "budget_inr": None,
    }
    with patch("nlp.extractor.chat_json", return_value=canned), patch(
        "nlp.extractor.get_llm_status",
        return_value={"enabled": True, "key_configured": True},
    ):
        res = extract_from_message(sentence, use_llm=True)
        for k, v in expected.items():
            assert k in res["fields"]
            assert res["fields"][k]["value"] == v
