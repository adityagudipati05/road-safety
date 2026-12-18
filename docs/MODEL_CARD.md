# Model Card — Road Safety Digital Twin (`v2.0-3variants-seed2026`)

## 1. Overview & Variant Architecture
Every user case is routed dynamically to one of three temporally split model variants trained on `2016–2021`, validated/calibrated on `2022`, and benchmarked on `2023–2024` (`18,000` stretch-year test rows, positive rate `21.62%`):

| Variant | Inputs Allowed | Serving Champion (by Val AP) | Runner-Up |
|---|---|---|---|
| **M-struct** (77 features) | Structural, geometry, exposure, roadside & existing treatments ONLY (**zero crash counts or history**) | **XGBoost** | Hybrid NN+L2 (`0.5109` AP) |
| **M-counts** (90 features) | M-struct + aggregate crash/fatal/serious counts & 3-yr totals | **Hybrid NN+L2 + Skip** | XGBoost / L2-LR |
| **M-full** (105 features) | Full structural + crash counts + night/wet/fog/vehicle shares | **Hybrid NN+L2** (3-seed MLP ensemble) | XGBoost / Hybrid+Skip |

## 2. Temporal Test Metrics & Ablation (`2023–2024`, 1,000-Stretch Cluster Bootstrap 95% CIs)
Naive history baseline (`fatal_serious_prev_3y`): Test AP = `0.4705`, ROC-AUC = `0.7339`, Recall@Top-10% = `0.2986`, Precision@10% = `0.6456`, Brier = `0.1393`, Log-Loss = `0.4444`.

| Variant | Champion | Test AP (95% CI) | ROC-AUC | Recall@10% (95% CI) | Precision@10% | Brier | Log-Loss |
|---|---|---:|---:|---:|---:|---:|---:|
| **M-struct** | XGBoost | **0.5383** [0.5205, 0.5563] | 0.7995 | 0.3037 [0.2931, 0.3152] | 0.6567 | 0.1319 | 0.4189 |
| **M-counts** | Hybrid NN+L2 + Skip | **0.5745** [0.5557, 0.5921] | 0.8110 | 0.3225 [0.3115, 0.3330] | 0.6972 | **0.1277** | **0.4081** |
| **M-full** | Hybrid NN+L2 | **0.5694** [0.5505, 0.5869] | 0.8109 | 0.3178 [0.3087, 0.3297] | 0.6872 | **0.1277** | 0.4090 |

## 3. Subgroup & Temporal Stability (Test `2023–2024` Champion AP)

| Breakdown | Segment | M-struct AP | M-counts AP | M-full AP | Sample n |
|---|---|---:|---:|---:|---:|
| **Road Class** | NH | 0.6395 | 0.6827 | 0.6772 | 5,548 |
| **Road Class** | SH | 0.3913 | 0.4286 | 0.4224 | 5,332 |
| **Road Class** | DR | 0.1161 | 0.1233 | 0.1203 | 7,120 |
| **Terrain** | Plain | 0.5498 | 0.5877 | 0.5824 | 12,386 |
| **Terrain** | Rolling | 0.5452 | 0.5781 | 0.5752 | 3,610 |
| **Terrain** | Hilly | 0.4425 | 0.4717 | 0.4666 | 2,004 |
| **Year** | 2023 | 0.5429 | 0.5743 | 0.5695 | 9,000 |
| **Year** | 2024 | 0.5337 | 0.5754 | 0.5706 | 9,000 |

- **Multi-seed MLP + Skip Improvement:** With 3-seed ensembling, label smoothing, and skip concatenation, **Hybrid NN+L2 + Skip** (`M-counts`, AP `0.5745`, Brier `0.1277`) and **Hybrid NN+L2** (`M-full`, AP `0.5694`, Brier `0.1277`) earned champion validation AP, while **XGBoost** led structural cold-start (`M-struct`, AP `0.5383` vs Hybrid `0.5109`).

## 4. Second & Third Models (`ml/severity_model.py` & `ml/season_model.py`)
- **Severity Model:** Trained on `54,014` crashes (`61.76%` fatal/serious); L2-LR test AP = **0.6732** (`ROC-AUC=0.5589`, `Brier=0.2329`). Unstated weather/light/vehicle parameters are marginalised across matching training crash records (`matched_n` reported).
- **Season / Monsoon Model:** Poisson regression on `wet_crashes` plus empirical 75th-percentile rainfall & wet-share shift per `road_class` (`tags: Model`), eliminating hand-tuned monsoon constants.

## 5. OOD Policy, Limitations & Intended Use
- **Intended Use:** Decision support for highway safety engineers prioritizing low-cost black-spot & corridor interventions; **not** a structural pavement design tool.
- **OOD Policy (`ml/thresholds.py`, `ml/imputer.py`):** Cases outside 1st/99th training percentiles or exceeding the 95th-percentile validation kNN distance (`k=10` in scaled space) receive explicit OOD flags and a mandatory **Low** confidence downgrade.
- **Transfer Warning:** Synthetic or UK STATS19 models cannot represent Indian mixed rural traffic (two-wheelers, tractors, unprotected village crossings) without retraining on real local iRAD/eDAR data.
