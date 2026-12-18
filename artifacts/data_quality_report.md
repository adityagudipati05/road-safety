# Data Quality & Split Report

> **Simulated data notice:** All rows are synthetic (seed 2026). Do not report as real-world findings.

## 1. Dataset Integrity Checks
- `stretch_year_dataset.csv`: **81,000** rows × **54** columns (unique `(stretch_id, year)` verified).
- `crash_records.csv`: **54,014** rows × **14** columns (unique `crash_id` verified).
- Unique stretches: **9,000**; years covered: **2016–2024**.
- Curve safe-speed cross-check (`sqrt(127*R*(e+0.15))`): max rounding diff = **1.00 km/h** (<= 1.0 km/h).

## 2. Missingness Summary
| Column | Missing % | Handling Policy |
|---|---:|---|
| `shoulder_width_m` | 8.06% | Train-median imputation + explicit `*_missing` indicator |
| `v85_speed_kmh` | 25.13% | Train-median imputation + explicit `*_missing` indicator |
| `min_curve_radius_m` | 8.62% | Train-median imputation + explicit `*_missing` indicator |
| `is_curve` | 8.62% | Train-median imputation + explicit `*_missing` indicator |
| `superelevation_pct` | 8.62% | Train-median imputation + explicit `*_missing` indicator |
| `safe_speed_dry_kmh` | 75.21% | Blank on straights by design -> fill 0, NO missing indicator |
| `max_gradient_pct` | 10.00% | Train-median imputation + explicit `*_missing` indicator |
| `aadt` | 3.90% | Train-median imputation + explicit `*_missing` indicator |
| `heavy_vehicle_share` | 7.19% | Train-median imputation + explicit `*_missing` indicator |
| `two_wheeler_share` | 7.19% | Train-median imputation + explicit `*_missing` indicator |
| `slow_vehicle_share` | 7.19% | Train-median imputation + explicit `*_missing` indicator |

## 3. Temporal Split (Zero Future Leakage)
- **Train (2016–2021)**: 54,000 rows, positive rate = **0.1831** (9,885 positives)
- **Validation (2022)**: 9,000 rows, positive rate = **0.2057** (1,851 positives)
- **Test (2023–2024)**: 18,000 rows, positive rate = **0.2162** (3,892 positives)
- Engineered + scaled feature matrix width: **105** features.

### Positive Rate by Year
| Year | Positive Rate |
|---:|---:|
| 2016 | 0.1822 |
| 2017 | 0.1941 |
| 2018 | 0.1961 |
| 2019 | 0.1369 |
| 2020 | 0.1844 |
| 2021 | 0.2046 |
| 2022 | 0.2057 |
| 2023 | 0.2154 |
| 2024 | 0.2170 |

## 4. Grouped Stretch-Split Sanity Check (Temporal vs Random 70% Stretches)
- **Temporal split L2-LR (C=0.1)**: AP = **0.5834**, ROC-AUC = **0.8104**
- **Grouped 70/30 stretch split L2-LR (C=0.1)**: AP = **0.5619**, ROC-AUC = **0.8139**
- Interpretation: Similar AP/AUC across temporal and stretch-grouped splits indicates the model learns persistent stretch-level risk patterns rather than memorizing stretch IDs or year artifacts, while confirming that overdispersed stretches stay dangerous across years.
