# Methodology — Intake-First Road Safety Digital Twin

> **Simulated data notice:** Default training files in `data_raw/` are synthetic (`seed 2026`). Every UI screen and API response reads `artifacts/data_provenance.json` dynamically so real-data swaps (`STATS19` or `iRAD/eDAR`) update provenance notices automatically.

## 1. Intake-First Provenance & Readiness Gating (`nlp/`, `engine/readiness.py`)
1. Every extracted field carries an explicit tag: `Stated` (user quote attached), `Inferred` (derived from stated phrasing, e.g. 7 m → `two_lane`), `Calculated` (`is_curve = radius < 500`), `Imputed` (hot-deck sampled), `Model`, `Assumed`, `Suggested`, or `Unknown` / `Unknown-confirmed`.
2. **Hard vs. Soft Gating (`config/tab_requirements.yaml`):** An engineering tab stays `locked` (HTTP `423 Locked` + `LockedTabGate`) until all its `hard` requirements are satisfied by non-imputed fields. Missing `soft` fields put the tab in `partial` mode with an explicit amber notice.
3. **Rule Bridge for Potholes (`config/defect_rules.yaml`, `engine/defect_advisory.py`):** Surface defect inputs (potholes/km, alligator cracking, rutting depth, edge breaking) never mutate trained ML schemas silently; they produce immediate maintenance advisories and bridge `surface_condition` cleanly when unstated.

## 2. Conditional Imputation & Information-Value Questioning (`ml/imputer.py`)
- For any scored case with unknown model inputs $U$, `build_hotdeck_completions` finds the $k = 200$ nearest training stretch-years via Gower distance over known fields (filtered by `road_class`, `terrain`, and vague-word quantile buckets stored in `artifacts/derived_thresholds.json`) and draws $200$ completions.
- All $200$ completions are scored as a vectorised batch to emit `p10`, `p50` (median), and `p90` risk intervals plus comparable historical crash rates with $95\%$ Wilson score intervals.
- **Question Ranking (`rank_questions_by_info_value`):** Unknown candidate fields are ranked by variance of the $200$ predicted probabilities explained by that field so the assistant asks at most 3 questions that narrow uncertainty most. Confirmed `"don't know"` fields are marked `Unknown-confirmed` and skipped cleanly.

## 3. Physics & IRC Engineering Engines (`engine/`)
- **Safe Speed (`safe_speed.py`):** $V_{\text{safe}} = \sqrt{127 \cdot R \cdot (e + f)}$ rounded down to $5\text{ km/h}$ ($f = 0.15$ dry, $0.10$ wet `Assumed`, $-5\text{ km/h}$ night `Assumed`).
- **Deceleration Ladder (`decel_ladder.py`):** $d_{\text{decel}} = \frac{v_1^2 - v_2^2}{2a} + v_1 t_r$ ($a = 1.2\text{ m/s}^2$ dry, $0.8\text{ m/s}^2$ wet; $t_r = 2.0\text{ s}$ day / $2.5\text{ s}$ night).
- **Night Stud Planner (`stud_planner.py`):** Supports multi-segment corridors (`segments[]`), summing $18\text{ m}$ straight / $6\text{ m}$ curve stud counts across sub-segments cleanly alongside low-beam headlight stopping-distance comparisons.
- **Budget Optimization (`budget_planner.py`):** 0/1 discretized knapsack DP over the user's scored session cases (each assigned its cause-matched fix bundle priced via `config/sor_costs.csv` if present, else `config/fixes.yaml` placeholders).

## 4. Rule-based overlays, not ML

- Additional rural road safety engineering layers — anti-complacency progressive strip staggering (`decel_ladder.py`), village weekday/time-of-day haat speed schedules (`vru_score.py` + `config/local_overrides.json`), off-grid maintenance/network filtering (`fix_recommender.py`), stray cattle/wildlife night speed advisories, informal curve/crest bus-stop pull-off audits, loose-gravel/agricultural turn-off two-wheeler skid advisories, slow-vehicle reflective conspicuity drives (`"vehicle-side fix, not road asphalt"`), and Assumed life-cycle cost annualisation — operate strictly as deterministic rules driven by user-stated `role: context` inputs and `config/*.yaml` constants.
- Every unit cost, friction factor, service life, maintenance/loss rate, and effect size in these overlays is tagged `Assumed` (never inferred or fed into the trained XGBoost/PyTorch models, preserving `M-struct`/`M-counts`/`M-full` feature schemas).
