# Methodology — Road Safety Digital Twin

> **Simulated data notice:** All datasets in `data_raw/` are synthetic (seed 2026). This PoC demonstrates end-to-end engineering, ML, and budget-planning mechanics. Replace with real iRAD/eDAR records and PWD SOR rates before field use.

## 1. Architecture Overview
1. **Temporal Data Split (`ml/split.py`, `ml/data_prep.py`):**
   - Train: 2016–2021 (54,000 rows, 18.31% positive)
   - Validation: 2022 (9,000 rows, 20.57% positive)
   - Test: 2023–2024 (18,000 rows, 21.62% positive; 2024 targets represent simulated 2025 outcomes)
   - Missing numeric inputs are median-imputed on the training split only with explicit `*_missing` binary flags (`safe_speed_dry_kmh` is blank on straights by design and filled with `0` without a missing flag).
   - Banned columns (`label_next_year_fatal_or_serious`, `next_year_fatal_serious_crashes`, `stretch_id`, `year`) are stripped before preprocessing and verified by unit tests.

2. **Hybrid NN + L2 Logistic Regression & Probability Calibration (`ml/hybrid_nn_lr.py`, `ml/calibrate.py`):**
   - **Stage A:** Two-hidden-layer PyTorch MLP (`Linear -> BatchNorm -> ReLU -> Dropout`) trained with `BCEWithLogitsLoss(pos_weight=neg/pos)`, `AdamW`, `ReduceLROnPlateau`, and early stopping on validation loss (`patience=15`, seed `2026`).
   - **Stage B:** Extracts the Stage-A post-ReLU hidden embedding (`32-d` winning search config `(64, 32)`) and fits an L2-regularized Logistic Regression (`C` tuned on validation AP).
   - **Calibration:** Isotonic regression (or Platt scaling if lower Brier) is fit strictly on the **2022 validation year** to convert raw scores into calibrated next-year fatal/serious crash probabilities.
   - **Risk Score (0–100):** `round(100 * percentile_rank(calibrated_prob))` relative to the scored reference year (`2024`). Both `0–100` rank score and `%` calibrated probability are displayed together.

3. **Explainability (`ml/explain.py`, `engine/explain_text.py`):**
   - `shap.KernelExplainer` wraps the full end-to-end `HybridPipeline.predict_proba_from_preprocessed` so explanations map back to physical road/traffic features, not neural embedding units.
   - Probability-space SHAP values are scaled proportionally to approximate 0–100 risk points (`Calculated` / approximate) and converted into plain-English reason strings via deterministic templates.

4. **Deterministic Engineering & Budget Engines (`engine/`):**
   - **Safe Speed (`safe_speed.py`):** $V_{\text{safe}} = \sqrt{127 \cdot R \cdot (e + f)}$ rounded down to 5 km/h ($f = 0.15$ dry, $0.10$ wet `Assumed`, $-5$ km/h night `Assumed`).
   - **Deceleration Ladder (`decel_ladder.py`):** $d_{\text{decel}} = \frac{v_1^2 - v_2^2}{2a} + v_1 t_r$ ($a = 1.2\text{ m/s}^2$ dry, $0.8\text{ m/s}^2$ wet; $t_r = 2.0\text{ s}$ day / $2.5\text{ s}$ night), splitting drops $>20\text{ km/h}$ into $\le 15\text{–}20\text{ km/h}$ stepped warnings.
   - **Night Stud Planner (`stud_planner.py`):** $18\text{ m}$ straight / $6\text{ m}$ curve spacing (`Assumed`), 3 lines on two-lane/intermediate roads, ₹250 reflective / ₹500 solar + 10% installation.
   - **Fix Recommender & Budget Optimizer (`fix_recommender.py`, `budget_planner.py`):** Uses **assumed** effect sizes and unit costs in `config/fixes.yaml`, solving 0/1 discretized knapsack DP over top efficiency-ranked bundles so spend never exceeds the budget cap.
   - **Surface Rules (`surface_rules.py`):** Rules from `config/surfaces.yaml` choose the shortlist; optional LLM output is disabled by default and number-checked if enabled.

5. **Scalability & Feasibility for PWD / NHAI:**
   - **Deployers:** State PWD road safety cells, NHAI regional offices, district traffic safety committees using eDAR/iRAD exports.
   - **Cost & Stack:** 100% open-source Python + React stack; runs on a single modest VM. Treatment unit rates are swapped per state PWD Schedule of Rates (SOR).
   - **Pilot Path:** Start with one high-fatality district (100–300 stretches), verify unit rates & CMFs, and scale state-wide with a stateless FastAPI + Parquet twin store.
