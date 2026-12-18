"""Tests for Groq LLM hierarchy: .env loading, key sanitization, number gating, and validator fallback."""

from unittest.mock import patch

from engine.llm_client import get_llm_status
from engine.surface_rules import recommend_surfaces
from engine.validator import validate_llm_proposal


def test_llm_status_never_exposes_raw_key():
    status = get_llm_status()
    assert status["provider"] == "groq"
    assert status["key_configured"] is True
    serialized = str(status)
    assert "gsk_" not in serialized


def test_surface_rules_accepts_verified_groq_text_and_rejects_hallucinated_numbers():
    sample = {
        "road_class": "NH",
        "posted_speed_limit_kmh": 80,
        "heavy_vehicle_share": 0.40,
        "annual_rainfall_mm": 1400,
        "drainage_poor": 1,
        "aadt": 12000,
        "is_curve": 0,
        "village_crossing": 1,
    }

    # Valid Groq phrasing quoting only numbers from inputs/rules/shortlist
    valid_text = (
        "Cement Concrete (PQC / White-Topping) (IRC:58) is ranked #1 because heavy vehicle share is 40%, "
        "AADT is 12,000, and annual rainfall of 1400 mm with poor drainage creates waterlogging risk."
    )
    with patch("engine.surface_rules.generate_surface_explanation_groq", return_value=valid_text):
        res_ok = recommend_surfaces(sample, use_llm=True)
        assert res_ok["explanation_source"] == "groq-llm-verified"
        assert res_ok["explanation"] == valid_text

    # Hallucinated number (e.g. invented 99% reduction or ₹500 lakh) must be rejected -> fallback
    bad_text = "Cement Concrete reduces crashes by 99% and costs ₹500 lakh."
    with patch("engine.surface_rules.generate_surface_explanation_groq", return_value=bad_text):
        res_bad = recommend_surfaces(sample, use_llm=True)
        assert "rejected by number check" in res_bad["explanation_source"]
        assert "99%" not in res_bad["explanation"]


def test_llm_proposal_validator_blocks_out_of_bounds():
    ok, err = validate_llm_proposal({"posted_speed_limit_kmh": 50, "has_solar_studs": 1})
    assert err is None and ok == {"posted_speed_limit_kmh": 50.0, "has_solar_studs": 1}

    bad, err2 = validate_llm_proposal({"posted_speed_limit_kmh": 300})
    assert bad is None and "Rejected by validator" in err2
