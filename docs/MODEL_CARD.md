# Model Card — Road Safety Digital Twin

## 1. Model Details
- **Primary Model:** Hybrid PyTorch MLP + Stage-B L2 Logistic Regression + Validation-Year Isotonic Calibrator (`HybridPipeline`).
- **Comparators:** Naive History Baseline (`fatal_serious_prev_3y`), Baseline L2 Logistic Regression, XGBoost (`tree_method="hist"`, `aucpr`), and Hybrid NN+L2 + Skip Connection.
- **Second Model (`ml/severity_model.py`):** Crash-level severity classifier predicting $P(\text{Fatal or Serious} \mid \text{Crash Conditions})$ using L2 Logistic Regression + HistGradientBoosting comparator on 54,014 crash records.
- **Seed & Split:** Seed `2026`. Train `2016–2021` (54,000 rows), Val `2022` (9,000 rows), Test `2023–2024` (18,000 rows).

## 2. Quantitative Results (Measured on Synthetic Test Split 2023–2024)
Test positive rate: **21.62%** (`3,892 / 18,000`). 95% confidence intervals computed via 1,000 stretch-cluster bootstrap resamples.

| Model | Val AP | Test AP (95% CI) | ROC-AUC | Recall@Top-10% (95% CI) | Precision@10% | Brier | Log-Loss |
|---|---:|---:|---:|---:|---:|---:|---:|
| **XGBoost** | 0.5959 | **0.5879** [0.5698, 0.6057] | **0.8126** | **0.3245** [0.3130, 0.3352] | **0.7017** | 0.1790 | 0.5354 |
| **Baseline L2-LR** | 0.5906 | 0.5839 [0.5657, 0.6013] | 0.8108 | 0.3214 [0.3104, 0.3321] | 0.6950 | 0.1804 | 0.5432 |
| **Hybrid NN+L2 (Isotonic Cal.)** | 0.5796 | 0.5645 [0.5464, 0.5821] | 0.8092 | 0.3150 [0.3052, 0.3274] | 0.6811 | **0.1283** | **0.4097** |
| **Hybrid NN+L2 + Skip** | 0.5742 | 0.5563 [0.5385, 0.5747] | 0.8039 | 0.3119 [0.3012, 0.3234] | 0.6744 | 0.1301 | 0.4144 |
| **History Baseline (`prev_3y`)** | 0.4573 | 0.4705 [0.4526, 0.4879] | 0.7339 | 0.2986 [0.2880, 0.3091] | 0.6456 | 0.1393 | 0.4444 |

- **MLP Training:** Winning architecture `(64, 32)`, `dropout=0.3`, `lr=0.001`, early stopping at **epoch 14** (`val_loss = 0.8805`, Stage-A `val_AP = 0.5936`).
- **Calibration Impact:** Validation-year isotonic calibration reduced Hybrid NN+L2 validation Brier score from `0.1729` to `0.1194` (and test Brier to `0.1283`, lowest of all models).
- **Severity Model (54,014 crashes, 61.76% fatal/serious):** L2-LR test AP = **0.6732** (AUC `0.5589`, Brier `0.2329`); HGB comparator test AP = `0.6660`.

## 3. Honest Assessment & Where It Fails
1. **XGBoost & Baseline LR edge out Hybrid NN+L2 on ranking AP:** On this synthetic tabular dataset, XGBoost (`0.5879`) and Baseline L2-LR (`0.5839`) outperform Hybrid NN+L2 (`0.5645`) by ~0.02 AP, while calibrated Hybrid achieves the best probability calibration (Brier `0.1283`).
2. **All ML models substantially beat naive crash history:** +0.094 to +0.117 AP over ranking by `fatal_serious_prev_3y` (`0.4705`), proving geometric and exposure features add value beyond simple black-spot counts.
3. **Synthetic data caveats:** Treatment effects in the data generator (chevrons -25% curve night crashes, studs -12% night, signs -5%, rumble -8%) cannot be validated as real causal effects from this dataset. All treatment reductions in `config/fixes.yaml` remain tagged `Assumed`.
4. **Overdispersion & Follow-up noise:** Persistent stretch-level risk (`u` in `generate_dataset.py`) dominates multi-year risk; single-stretch DiD follow-up checks have small-sample noise and regression-to-the-mean risk.
