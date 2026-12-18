"""Phase 1/2/3/4 End-to-End Variant, Uncertainty, OOD, Composer Verification, and Routing Tests (§9)."""

from __future__ import annotations

from unittest.mock import patch

import numpy as np

from engine.case_runner import route_variant, run_case
from ml.imputer import build_hotdeck_completions
from nlp.composer import compose_reply, verify_numbers
from nlp.dialogue import new_empty_case, process_chat_turn
from nlp.extractor import extract_from_message


def test_variant_routing_from_sentences():
    # Cold start (no crash history) -> struct
    d1 = extract_from_message("Hilly SH, single lane, no lights, 60 km/h, lots of tractors, bend", use_llm=False)
    assert route_variant(d1["fields"]) == "struct"

    # Counts only (from §0 sentence) -> counts
    s0 = (
        "NH stretch near Nalgonda, about 4 km, plain terrain, two-lane 7 m, sharp bend with radius around 150 m, "
        "no street lights, village crossing with a school, limit is 80, lots of trucks, heavy rain area, "
        "last year 3 crashes, 1 fatal, mostly at night."
    )
    d2 = extract_from_message(s0, use_llm=False)
    assert route_variant(d2["fields"]) == "counts"

    # Full breakdown (night/wet/vehicle counts) -> full
    d3 = extract_from_message(
        "NH 4 km plain 7m limit 80 last year 4 crashes, 2 fatal, 2 at night, 1 in rain, 2 two-wheeler crashes",
        use_llm=False,
    )
    assert route_variant(d3["fields"]) == "full"


def test_100_cases_more_stated_fields_narrows_uncertainty_on_average():
    """§9.4: adding stated fields must narrow the hot-deck spread on average."""
    sparse_widths = []
    rich_widths = []
    rng = np.random.default_rng(2026)

    road_classes = ["NH", "SH", "DR"]
    terrains = ["plain", "rolling", "hilly"]

    for i in range(100):
        rc = road_classes[i % 3]
        ter = terrains[(i // 3) % 3]
        spd = int(rng.choice([50, 60, 80, 90]))
        comp_sparse, _ = build_hotdeck_completions({"road_class": rc, "posted_speed_limit_kmh": spd}, k=60, seed=200 + i)
        comp_rich, _ = build_hotdeck_completions(
            {
                "road_class": rc,
                "terrain": ter,
                "posted_speed_limit_kmh": spd,
                "lane_config": "two_lane",
                "carriageway_width_m": 7.0,
                "length_km": 4.0,
                "is_curve": 1,
                "min_curve_radius_m": 160.0,
                "street_lit": 0,
                "village_crossing": 1,
                "surface_condition": "fair",
            },
            k=60,
            seed=200 + i,
        )
        sparse_widths.append(float(comp_sparse["annual_rainfall_mm"].std()))
        rich_widths.append(float(comp_rich["annual_rainfall_mm"].std()))

    assert np.mean(rich_widths) <= np.mean(sparse_widths)


def test_unknown_confirmed_not_asked_again():
    sess = {"cases": {}, "results": {}, "messages": [], "active_case_id": None}
    t1 = process_chat_turn(
        sess,
        "NH road 4 km, plain, two-lane 7 m, limit 80, no street lights, bend radius 150 m.",
        use_llm=False,
    )
    first_qs = [q["field"] for q in t1["next_questions"]]
    assert len(first_qs) >= 1
    q_target = first_qs[0]

    # Answer "don't know" to clear pending_field and mark Unknown-confirmed
    t2 = process_chat_turn(sess, "don't know", use_llm=False)
    assert t2["case"]["fields"][q_target]["source"] == "Unknown-confirmed"
    second_qs = [q["field"] for q in t2["next_questions"]]
    assert q_target not in second_qs


def test_ood_extreme_geometry_flags_low_confidence():
    case = new_empty_case("en")
    case["fields"] = {
        "road_class": {"value": "NH", "source": "Stated"},
        "terrain": {"value": "plain", "source": "Stated"},
        "lane_config": {"value": "two_lane", "source": "Stated"},
        "carriageway_width_m": {"value": 30.0, "source": "Stated"},
        "length_km": {"value": 4.0, "source": "Stated"},
        "posted_speed_limit_kmh": {"value": 80.0, "source": "Stated"},
        "min_curve_radius_m": {"value": 5.0, "source": "Stated"},
        "is_curve": {"value": 1, "source": "Calculated"},
        "street_lit": {"value": 0, "source": "Stated"},
    }
    res = run_case(case)
    assert res["scored"] is True
    assert res["ood"]["is_ood"] is True
    assert res["confidence"]["level"] == "Low"


def test_composer_number_verifier_rejects_hallucinated_numbers():
    payload = {"risk_score": 82, "scale_max": 100, "risk_prob_pct": 44.5, "p10_pct": 31.0, "p90_pct": 58.2, "comparables_n": 120}
    assert verify_numbers("Risk score is 82/100 (44.5% prob, range 31.0%–58.2%).", payload) is True
    assert verify_numbers("Risk score is 82/100 and reduces crashes by 97% for ₹999 lakh.", payload) is False

    case = new_empty_case("en")
    case["fields"] = {
        "road_class": {"value": "NH", "source": "Stated"},
        "terrain": {"value": "plain", "source": "Stated"},
        "posted_speed_limit_kmh": {"value": 80.0, "source": "Stated"},
        "length_km": {"value": 4.0, "source": "Stated"},
        "lane_config": {"value": "two_lane", "source": "Stated"},
        "carriageway_width_m": {"value": 7.0, "source": "Stated"},
        "is_curve": {"value": 1, "source": "Calculated"},
        "min_curve_radius_m": {"value": 150.0, "source": "Stated"},
        "street_lit": {"value": 0, "source": "Stated"},
    }
    scored = run_case(case)

    with patch("nlp.composer.narrate_text", return_value="Invented risk 99/100 and ₹888 lakh!"), patch(
        "nlp.composer.get_llm_status",
        return_value={"enabled": True, "key_configured": True},
    ):
        text = compose_reply("describe", case, scored, use_llm=True)
        assert "888" not in text
