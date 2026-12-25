"""Immutable baseline guardrails: data_raw/, ml/, feature counts (77/90/105), and Nalgonda README baseline."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from engine.case_runner import run_case
from nlp.dialogue import _apply_extracted_to_case, new_empty_case
from nlp.rule_parser import parse_road_text

ROOT = Path(__file__).resolve().parent.parent

BASELINE_HASHES = {
    "data_raw/crash_records.csv": "82d9a1da7746ebe04b385902aee668f95fb10c95d37ab1d118c48a8b80d52c92",
    "data_raw/data_dictionary.md": "e9e26ad47b74f7b6323fcfb12b4bface749db861f8999c7eed48f4d3971421ad",
    "data_raw/Road_Safety_Hackathon_-4.pdf": "e921555214317620caaad589082c9db8079fb12b208d2541f5ddda31fa6526a2",
    "data_raw/stretch_year_dataset.csv": "4241f202ef82712c6efb0ebf46d8b4a31c543fa30648506fac441d3a3062ed23",
    "ml/__init__.py": "f1ab48a6226e9911b6ccfee4d4ba100513fc03d614dcbbd087e5ec28d5f5e85e",
    "ml/baseline_logreg.py": "134b84b2db2d8e9bd58f355f3a13630eecf71f9906d898001233655dfa04bf33",
    "ml/calibrate.py": "67eb532e0adc7fb56c476fb03880040c10cec18ecbc68a93267fbbede5cefd29",
    "ml/data_prep.py": "6a245a0458b02baa51e8d467175abd5261866d152d8cfc20d1d36a88ce758567",
    "ml/evaluate.py": "58ea1aafdb2685894faf10c7671100a9a5014951a2a67d0f14cbe5a52696fe90",
    "ml/explain.py": "6e3b4ea5cedf91e5ee20c2280a2c409bc186996b8c29658e2563e7a5126c959f",
    "ml/features.py": "e3049832b7adca05fad7b8ccd20546a2a0067f775e7879d41693ad66b2915be1",
    "ml/hybrid_nn_lr.py": "e266e4b73e9f7583055df725233bd0ed302833414e456ce24cfcada495f36e33",
    "ml/imputer.py": "babe53622fbb69c871ad2c97357786b0fbf111d7a480ef064daef7c29583a5c4",
    "ml/provenance.py": "ce1c441da1185311ac04dc58801b6c412fdb3fb11404888d9bb570758df08fbb",
    "ml/retrain.py": "9deb383ffb2d3d6d37db655798bd06bbb3f1b637c3dad1ac6299e10cb63aaced",
    "ml/season_model.py": "d1787cf2c28cdbb01ab4f1bef6cc13263dcd5869954357541ee073ffb6cfd148",
    "ml/severity_model.py": "e84d8da59e7e3709cc887a69c765abc999501297ffe9a7f14ff44a6a2489b016",
    "ml/split.py": "23231a8cc0c52cdbe76b36858f92af7496d7b5513179168f9b950e7e470f3b99",
    "ml/thresholds.py": "4a3fa715037519773143ec364cd11437d0ed950d1e0c28a68a76d1ce6accb7fa",
    "ml/train_all.py": "745bf4ee55e1eff011d65fdc8feef98256735fdc50c2b5e0136b8402fe228a29",
    "ml/wrappers.py": "73c12aadd7484958ee7e41dfd395943fbad138eebe8cd3a63b1ddeeb13f65d09",
    "ml/xgb_model.py": "8b3a8b4be1162d4fe5135870f47fb5cfec79e4d9bed3dcb24f10943ec3d32c8d",
}

EXPECTED_FEATURE_COUNTS = {
    "struct": 77,
    "counts": 90,
    "full": 105,
}


def test_data_raw_and_ml_unchanged():
    for rel, expected_sha in BASELINE_HASHES.items():
        p = ROOT / rel
        assert p.exists(), f"Missing baseline file: {rel}"
        actual = hashlib.sha256(p.read_bytes()).hexdigest()
        assert actual == expected_sha, f"Modified immutable file: {rel}"


def test_model_feature_counts_unchanged():
    for variant, expected_n in EXPECTED_FEATURE_COUNTS.items():
        meta_path = ROOT / "artifacts" / "variants" / variant / "feature_metadata.json"
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        assert len(meta["feature_names"]) == expected_n


def test_readme_nalgonda_prompt_regression():
    txt = (
        "NH stretch near Nalgonda, about 4 km, plain terrain, two-lane 7 m, sharp bend with radius around 150 m, "
        "no street lights, village crossing with a school, limit is 80, lots of trucks, heavy rain area, "
        "last year 3 crashes, 1 fatal, mostly at night."
    )
    parsed = parse_road_text(txt)
    case = _apply_extracted_to_case(new_empty_case("en"), parsed)
    res = run_case(case)
    twin = res["twin"]

    assert twin["risk"]["risk_score"] == 98
    assert twin["fixes"]["default_bundle"]["total_cost_inr"] == 162500
    assert twin["stud_plan"]["stud_count"] == 2001
    assert twin["decel_ladder"]["safe_transition_zone_m"] == 145.6
