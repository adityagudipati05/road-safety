# Road Safety Digital Twin — Budget-to-Action Planner for Rural Roads

> **Simulated data notice:** All datasets in `data_raw/` are synthetic (`seed=2026`, `generate_dataset.py`). Never present outputs from this PoC as real-world findings. Replace with iRAD/eDAR records and PWD Schedule of Rates for deployment.

---

## 1. Theme and Problem
**Theme:** *Safer Speeds on Rural Roads and Highways* (over-speeding, road design, low-cost enforcement, signage, and night visibility).

Existing accident portals (including black-spot maps) stop at *"where is it dangerous?"* District road-safety engineers still have to answer *"what should I fix with ₹10 lakh, in what order, and why?"* Rural corridors suffer from sharp unlit curves, abrupt speed drops into village crossings, mixed slow/heavy traffic on narrow carriageways, and wet-weather skidding—often with missing speed or geometry measurements.

## 2. Solution Overview
**One-line pitch:** *Enter ₹10 lakh and get which rural stretches to treat, with what low-cost interventions, at what cost, and the estimated fatal/serious crashes avoided—with every number tagged `Measured`, `Calculated`, `Assumed`, or `Suggested`.*

**Who uses it:** State PWD divisions, NHAI regional offices, and district road-safety cells.
- **Budget-to-Action Planner:** 0/1 discretized knapsack optimization over cause-matched fix bundles (`config/fixes.yaml`).
- **Digital Twin Views:** Before/After road ribbon + three synchronized SVG engineering views (Plan View, Synthetic Longitudinal Profile, Cross-Section) derived from one canonical JSON twin record per stretch.
- **Physics & IRC Rule Engines:** Curve safe-speed check, Curve-Trap speed-step deceleration ladder, IRC:35 night stud planner + headlight stopping bar, deterministic pavement surface shortlist, VRU/Monsoon/Glare/Fog lenses, and printable one-page work orders.

## 3. How It Works
```mermaid
flowchart LR
    A["data_raw CSVs (81k stretch-yr, 54k crashes)"] --> B["ml/data_prep.py (Temporal Split 2016-21 / 22 / 23-24)"]
    B --> C["Hybrid PyTorch MLP + Stage-B L2-LR + Isotonic Calibrator"]
    B --> D["Comparators: XGBoost, Baseline LR, History, Severity Model"]
    C --> E["ml/explain.py (SHAP KernelExplainer + Templates)"]
    C --> F["engine/* (Safe Speed, Decel Ladder, Studs, Surface, Budget DP)"]
    E --> G["engine/twin_builder.py -> twin_records.parquet"]
    F --> G
    G --> H["FastAPI (/api/*) -> React 18 Night-Highway Dashboard + Live Drive Sim"]
```

- **No Leakage:** Models are trained strictly on `2016–2021`, validated/calibrated on `2022`, and evaluated on `2023–2024`.
- **Rules Decide, Not LLMs:** Engineering formulas and `config/*.yaml` tables drive all recommendations and treatment effect estimates. Optional LLM phrasing is disabled by default (`config/app.yaml`) and strictly number-checked.

## 4. Setup and Run
- **Tested Environment:** Python `3.13.5`, Node.js `v22.18.0`, npm `10.9.3` (Windows PowerShell / Linux Make).
- **Three-command offline setup, training, and launch:**
  - **Windows PowerShell:**
    ```powershell
    .\setup.ps1
    .\train.ps1
    .\run.ps1
    ```
  - **Make (Linux/macOS or Git Bash):**
    ```bash
    make setup
    make train
    make run
    ```
  - Then open `http://127.0.0.1:5173` (API docs at `http://127.0.0.1:8000/docs`).
  - **Run all tests:** `python -m pytest -q` and `cd web && npm test -- --run`.

## 5. Data & Cost Assumptions
- **Datasets (`data_raw/`):**
  - `stretch_year_dataset.csv`: `81,000` rows (`9,000` stretches × years `2016–2024`), ~`19.3%` positive next-year fatal/serious rate, deliberate missingness (25% `v85_speed_kmh`, ~8.6% curve fields, 8% shoulder, 7.2% traffic mix, 10% gradient, 3.9% AADT).
  - `crash_records.csv`: `54,014` crash rows (`2013–2025`), `61.76%` fatal/serious.
- **Assumed Unit Costs & Effect Sizes (`config/fixes.yaml`, `config/safespeed.yaml`):**

| Item | Unit Cost (₹) | Assumed Crash Reduction | Tag |
|---|---:|---|---|
| Curve Chevron Markers | ₹45,000 / curve | -25% night crashes on curves | `Assumed` |
| Solar LED Road Studs (6 m curve / 18 m straight) | ₹500 / stud (+10% install) | -12% night crashes | `Assumed` |
| Reflective Road Studs | ₹250 / stud (+10% install) | -8% night crashes | `Assumed` |
| Rumble Strips | ₹35,000 / approach set | -8% all crashes | `Assumed` |
| Speed & Curve Warning Signs | ₹25,000 / stretch | -5% all crashes | `Assumed` |
| High-Friction Surfacing (HFST) | ₹3,20,000 / km (capped) | -28% wet curve crashes | `Assumed` |

## 6. Results & Where It Fails
### Temporal Test Results (`2023–2024`, 18,000 rows, 21.62% positive, 1,000-stretch bootstrap 95% CIs)
| Model | Val AP | Test AP (95% CI) | ROC-AUC | Recall@Top-10% (95% CI) | Brier |
|---|---:|---:|---:|---:|---:|
| **XGBoost** | 0.5959 | **0.5879** [0.5698, 0.6057] | **0.8126** | **0.3245** [0.3130, 0.3352] | 0.1790 |
| **Baseline L2-LR** | 0.5906 | 0.5839 [0.5657, 0.6013] | 0.8108 | 0.3214 [0.3104, 0.3321] | 0.1804 |
| **Hybrid NN+L2 (Isotonic Cal.)** | 0.5796 | 0.5645 [0.5464, 0.5821] | 0.8092 | 0.3150 [0.3052, 0.3274] | **0.1283** |
| **Hybrid NN+L2 + Skip** | 0.5742 | 0.5563 [0.5385, 0.5747] | 0.8039 | 0.3119 [0.3012, 0.3234] | 0.1301 |
| **History Baseline (`prev_3y`)** | 0.4573 | 0.4705 [0.4526, 0.4879] | 0.7339 | 0.2986 [0.2880, 0.3091] | 0.1393 |

- **Severity Model (`crash_records.csv`):** L2-LR test AP = `0.6732` (ROC-AUC `0.5589`, Brier `0.2329`).
- **Screenshots:** Saved under `docs/screenshots/` for all 12 tabs.
- **Where It Fails:**
  1. Synthetic dataset (`seed 2026`); no coordinates, elevation DEM, or live sensors.
  2. XGBoost (`0.5879`) and Baseline L2-LR (`0.5839`) outperform Hybrid NN+L2 (`0.5645`) on raw test AP, though calibrated Hybrid achieves the lowest Brier score (`0.1283`).
  3. Treatment effect sizes are `Assumed` placeholders, not empirical causal estimates.
  4. Real-world deployment with STATS19 or iRAD/eDAR requires re-running `ml/data_prep.py` via `docs/COLUMN_MAPPING.md`.

## 7. Demo and Pitch Links
- **Demo Video:** `TODO: demo video link` (3-minute script ready in [docs/DEMO_SCRIPT_AND_IDEA.md](docs/DEMO_SCRIPT_AND_IDEA.md))
- **Pitch Deck:** `TODO: pitch deck link`

## 8. Team
| Member | Role / Contributions |
|---|---|
| `TODO: Name 1` | ML Pipeline, Calibration, SHAP & Model Evaluation |
| `TODO: Name 2` | Road Safety Physics Engines, Budget DP & FastAPI |
| `TODO: Name 3` | Night-Highway React UI, SVG Twin Views & Drive Simulation |
