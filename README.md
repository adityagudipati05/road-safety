# Road Safety Digital Twin — Intake-First Chatbot & Budget-to-Action Planner

> **Simulated data notice:** By default (`config/data_source.yaml`), models train on a synthetic corpus (`seed=2026`, `81,000` stretch-year rows and `54,014` crashes). **No mock data or default stretches are ever rendered in product screens**: the app opens empty and evaluates only the exact road you describe. Replace with iRAD/eDAR exports or UK STATS19 (`data_adapters/`) and district PWD Schedule of Rates (`config/sor_costs.csv`) before deployment.

---

## 1. Theme and Problem
**Theme:** *Safer Speeds on Rural Roads and Highways* (over-speeding, road design, low-cost enforcement, signage, surface defects, and night visibility).

Instead of browsing pre-loaded black-spot tables, an engineer describes a road corridor in plain language (English, Hindi, or Telugu) or via guided intake sections (`A–M`). The platform scores **that exact corridor**, quantifies imputation uncertainty (`p10–p90`), diagnoses surface defects/potholes via deterministic engineering rules, unlocks dependent engineering tabs cleanly from stated inputs, and produces priced work orders under any rupee budget.

## 2. Architecture Overview
```mermaid
flowchart LR
    U["User Chat (EN/HI/TE) or Guided Form (A-M)"] --> EXT["nlp/rule_parser.py + Quote-Verified LLM Extractor"]
    EXT --> VAL["engine/validator.py (Physical Bounds)"]
    VAL --> IMP["ml/imputer.py (k=200 Gower Hot-Deck + Info Value Questions)"]
    IMP --> RTR["Variant Router: M-struct | M-counts | M-full"]
    RTR --> MOD["Trained Champions (XGBoost / 3-Seed MLP+L2) + OOD + Comparables"]
    MOD --> ENG["Deterministic Engines (Safe Speed, Decel Ladder, Studs, Surface, Potholes, Knapsack DP)"]
    ENG --> CMP["nlp/composer.py (Number-Verified Narrator + Template Fallback)"]
    CMP --> UI["React 18 UI (.jsx, Part 3 Colour Tokens, Readiness Gates)"]
```

- **Strict separation of concerns:**
  - **ML predicts:** Crash risk across 3 routed input variants (`M-struct`, `M-counts`, `M-full`), crash severity marginalised over unstated conditions, and data-derived Monsoon shifts.
  - **Rules calculate:** Safe speed, approach deceleration ladder, IRC:35 stud spacing, surface shortlist, pothole/defect advisory bridge, and knapsack budget allocation (`config/*.yaml`).
  - **LLM assists NLP only:** Translates user prose into quote-verified JSON and narrates computed numbers with strict numerical verification (`composer.verify_numbers`). Full offline deterministic fallback works with zero LLM key.

## 3. Setup and Run
- **Tested Environment:** Python `3.13`, Node.js `v22`, npm `10` (Windows PowerShell / Linux Make).
- **Setup:** `make setup` (or `.\setup.ps1`)
- **Train 3 Variants, Severity & Season Models:**
  - Synthetic PoC: `make train-simulated` (or `.\train.ps1 -AllowSimulated`)
  - Real data (`config/data_source.yaml` set to `real`): `make train` (or `.\train.ps1`)
- **Run API + Frontend:**
  - Backend: `uvicorn api.main:app --host 127.0.0.1 --port 8000`
  - Frontend: `cd web && npm run dev` (open `http://127.0.0.1:5173`)
- **Verify Everything:** `make test` runs `pytest -q` (97 tests), `node web/scripts/check-contrast.mjs`, `vitest --run`, and `vite build`.

## 4. Enable LLM & Swap in Real Data
- **LLM Extractor/Narrator (`config/app.yaml`):** Set `GROQ_API_KEY` in gitignored `.env` (`provider: groq`, `model_name: openai/gpt-oss-20b`). Unset the key anytime to verify full offline functionality.
- **Real Data Adapters (`data_adapters/`, `docs/COLUMN_MAPPING.md`):**
  - `data_adapters/stats19.py`: UK DfT STATS19 ingestion (rural ≥ 50 mph, mph→km/h, 2 km OSGR stretch grouping, blank unavailable columns).
  - `data_adapters/irad_edar.py`: YAML-driven mapper for Indian iRAD/eDAR CSV exports.
  - `data_adapters/openstreetmap.py`: Menger curvature radius estimation from polyline coordinates.
- **PWD Schedule of Rates (`config/sor_costs.csv`, `tools/attach_sources.md`):** Drop in real SOR costs to override `Assumed placeholder` rates in `config/fixes.yaml`.

## 5. Trained 3-Variant Results & Ablation (`2023–2024` Temporal Test, 1,000-Stretch Bootstrap 95% CIs)
Naive history baseline (`fatal_serious_prev_3y`) test AP = **0.4705**, ROC-AUC = **0.7339**, Recall@Top-10% = **0.2986**, Brier = **0.1393**.

| Variant Route | When Selected | Features | Champion (by Val AP) | Test AP (95% CI) | ROC-AUC | Recall@10% | Brier |
|---|---|---:|---|---:|---:|---:|---:|
| **`M-struct`** | Cold start (no crash history) | 77 | **XGBoost** | **0.5383** [0.5205, 0.5563] | 0.7995 | 0.3037 | 0.1319 |
| **`M-counts`** | Total / fatal / serious counts stated | 90 | **Hybrid NN+L2 + Skip** | **0.5745** [0.5557, 0.5921] | 0.8110 | 0.3225 | **0.1277** |
| **`M-full`** | Counts + night / wet / vehicle breakdown | 105 | **Hybrid NN+L2** | **0.5694** [0.5505, 0.5869] | 0.8109 | 0.3178 | **0.1277** |

- **Severity Model (`ml/severity_model.py`):** L2-LR test AP = **0.6732** (AUC `0.5589`, Brier `0.2329`); unstated conditions are marginalised empirically over matching training crashes.

## 6. Known Limitations & Honest Gaps
1. **Synthetic training data:** Current artifacts encode `generate_dataset.py` relationships and cannot be cited as empirical crash causality (`source_type: assumed`).
2. **Transfer warning:** Models trained on synthetic data or UK STATS19 must be re-trained on Indian iRAD/eDAR exports before real deployment due to rural two-wheeler/slow-vehicle traffic mix.
3. **Cold-start vs history gap:** Removing crash history (`M-struct`) drops test AP from `0.5745` (`M-counts`) to `0.5383`, though cold-start still beats the naive 3-year history baseline (`0.4705`).
4. **Placeholder costs:** Unless `config/sor_costs.csv` is supplied, treatment estimates remain labelled `Assumed placeholder`.

## 7. Verification Reports & Screenshots
- Acceptance scenario transcripts: [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)
- Model card & subgroup/temporal tables: [docs/MODEL_CARD.md](docs/MODEL_CARD.md)
- Colour accessibility & CVD verification: [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md) and `docs/screenshots/`
