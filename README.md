# Road Safety Digital Twin: from "where is it dangerous" to "what do we fix with this budget"

An intake-first chatbot and budget-to-action planner for rural roads and highways. An engineer describes one road in plain language (English, Hindi or Telugu). The tool scores that exact corridor, explains the risk, suggests the cheapest cause-matched fixes, checks the safe speed, and splits a rupee budget across stretches.

> **Simulated data notice.** By default the models train on a synthetic corpus (`seed=2026`, 81,000 stretch-year rows, 54,014 crashes). Scores show that the pipeline works, not real-world accuracy. Retrain on iRAD/eDAR or UK STATS19 exports before any real use. The app opens empty and never shows pre-loaded stretches.

---

## 1. Theme and problem

**Theme:** Safer Speeds on Rural Roads and Highways (speed management, road design, low-cost enforcement, signage and night visibility).

**Problem:** In 2024, rural areas had 70.8% of road deaths and over-speeding was linked to about 70% of crashes. National Highways carried 36.6% of deaths on about 31% of accidents. Existing dashboards show where crashes happen, but officials still need to decide what to fix, where, and with what budget.

**Who gets hurt, where and when:** drivers, two-wheeler riders and pedestrians on high-speed rural roads, most often at night, on bends, and at unlit village crossings.

## 2. Solution overview

The user describes a road corridor in the Assess chat. The platform then produces, for that corridor only:

| Output | What the user gets |
|---|---|
| Risk score | 0 to 100, with a p10 to p90 uncertainty range and a confidence label |
| Reasons | The top factors pushing the score up, from SHAP values |
| Safe-speed check | Flags bends where the posted limit exceeds the safe speed, plus a deceleration ladder |
| Night visibility | Stud spacing, stud count and cost; stopping distance against headlight range |
| Surface and defects | A ranked surface shortlist and pothole or edge-defect advisory |
| What-if | New score and cost after changing the limit, lighting or treatments |
| Severity | Chance that a crash in given conditions is fatal or serious |
| Budget planner | Which stretches to treat within a rupee amount, with a one-click work order |
| Drive simulation | A live corridor simulation (up to 5 km) through straights, bends, junctions and village crossings with multi-vehicle physics, night/weather/glare/fog layers, and seeded defects |

**Users:** road safety engineers in PWD and NHAI divisions, and district road safety committees.

**Novelty:** cost-aware planning (risk reduced per rupee), cause-matched low-cost fixes, and a strict split between what machine learning predicts, what rules calculate, and what the LLM may touch.

### Rule-based overlays, not ML
- Rural safety engineering overlays — habit-proof progressive staggering, weekday/haat village crossing schedules, off-grid no-power/no-network filtering, stray cattle/wildlife night caps, curve/crest bus-stop audits, loose-gravel two-wheeler skid warnings, slow-vehicle conspicuity drives (`"vehicle-side fix, not road asphalt"`), and life-cycle cost annualisation — use deterministic rules from `config/*.yaml` and user-stated context inputs only, with all effect sizes and costs tagged **Assumed**. They are never imputed or passed into the ML models.

## 3. How it works

```mermaid
flowchart LR
    U["Chat (EN/HI/TE)"] --> EXT["Rule parser + quote-verified LLM extractor"]
    EXT --> VAL["Validator (physical bounds)"]
    VAL --> IMP["Imputer (hot-deck, uncertainty, next questions)"]
    IMP --> RTR["Variant router: M-struct / M-counts / M-full"]
    RTR --> MOD["Trained champions + OOD check + comparables"]
    MOD --> ENG["Deterministic engines: safe speed, decel ladder, studs, surface, defects, budget, sim spec"]
    ENG --> CMP["Number-verified narrator (template fallback)"]
    CMP --> UI["React UI with readiness gates and Simulation v2"]
```

- **ML predicts:** next-year fatal or serious crash risk across three input variants, crash severity, and monsoon shifts.
- **Rules calculate:** safe speed from radius, banking and friction; IRC:35 stud spacing; surface shortlist; defect advisory; knapsack budget allocation; single-source simulation physics. All rules live in `config/*.yaml`.
- **LLM assists language only:** it turns prose into quote-verified JSON and narrates numbers the engines already computed. Every number is verified, and the app works fully offline with no LLM key.
- **Honest tags:** every value is tagged Stated, Calculated, Inferred, Assumed or Suggested.
- **Out-of-distribution policy:** roads outside the training 1st to 99th percentiles, or far from training data in kNN distance, get an explicit flag and a Low confidence label.

## 4. Setup and run

**Tested on:** Python 3.13, Node.js 22, npm 10 (Windows PowerShell or Linux with Make).

```bash
# 1. Install
make setup                 # or .\setup.ps1

# 2. Train the three variants, severity and season models (synthetic corpus)
make train-simulated       # or .\train.ps1 -AllowSimulated

# 3. Run the backend
uvicorn api.main:app --host 127.0.0.1 --port 8000

# 4. Run the frontend (new terminal)
cd web && npm run dev      # open http://127.0.0.1:5173

# 5. Verify everything
make test                  # pytest (115 tests), contrast check, vitest, vite build
```

**Optional LLM:** put `GROQ_API_KEY` in a gitignored `.env` (see `config/app.yaml`). Never commit a key. Unset it to confirm the offline mode.

**Try it:** paste this into the Assess chat.

```
NH stretch near Nalgonda, about 4 km, plain terrain, two-lane 7 m, sharp bend with radius around 150 m, no street lights, village crossing with a school, limit is 80, lots of trucks, heavy rain area, last year 3 crashes, 1 fatal, mostly at night.
```

More sample prompts are in `web/src/data/examplePrompts.js`. The Simulation tab needs a posted speed limit and either a bend radius or a straight alignment.

## 5. Data and components

**Data**
- Default: synthetic corpus from `tools/generate_dataset.py` (81,000 stretch-year rows, 54,014 crashes), split by time: train 2016 to 2021, validate 2022, test 2023 to 2024.
- Real-data adapters: `data_adapters/stats19.py` (UK STATS19, mph to km/h), `data_adapters/irad_edar.py` (Indian iRAD/eDAR exports, YAML column mapping), `data_adapters/openstreetmap.py` (bend radius from coordinates). See `docs/COLUMN_MAPPING.md`.
- Costs: assumed placeholders in `config/fixes.yaml` until real rates are added to `config/sor_costs.csv`.

**Components**

| Folder | Role |
|---|---|
| `nlp/` | Rule parser, LLM extractor, dialogue, number-verified composer |
| `ml/` | Imputer, features, baseline, XGBoost, hybrid NN + L2, SHAP, severity and season models |
| `engine/` | Safe speed, deceleration ladder, stud planner, surfaces, defects, what-if, budget, work order, simulation spec & reference integrator |
| `api/` | FastAPI backend and session store |
| `web/` | React dashboard (`Assess & Plan` workspace and `Simulation` v2 tab) |
| `config/` | Fix catalogue, costs, surfaces, safe-speed and simulation settings (`sim.yaml`, `sim_feature_matrix.yaml`) |
| `tests/` | 115 pytest tests (parser, adapters, consistency, simulation coverage, zero-secret & zero-mock checks) |

**Stack:** Python, scikit-learn, XGBoost, PyTorch, SHAP, FastAPI, React 18, Vite, Tailwind.

## 6. Results

Temporal test on 2023 to 2024 (18,000 stretch-year rows), 1,000-stretch bootstrap 95% intervals.

| Model route | When used | Champion | Test AP | ROC-AUC | Recall at top 10% |
|---|---|---|---:|---:|---:|
| History baseline (3-year crashes) | n/a | n/a | 0.4705 | 0.7339 | 0.2986 |
| `M-struct` | No crash history | XGBoost | 0.5383 | 0.7995 | 0.3037 |
| `M-counts` | Crash counts stated | Hybrid NN + L2 + skip | 0.5745 | 0.8110 | 0.3225 |
| `M-full` | Counts plus night, wet and vehicle detail | Hybrid NN + L2 | 0.5694 | 0.8109 | 0.3178 |

The severity model (logistic regression) reaches test AP 0.6732 on 54,014 crashes. The recorded acceptance run for the Nalgonda prompt gives 98/100 risk, a safe-speed alert (posted 80 km/h against 60 km/h on the bend) and a bundle of signs, rumble strips and chevrons for about ₹1.62 lakh. Full transcripts are in `docs/ACCEPTANCE.md` and Simulation v2 verification is in `docs/ACCEPTANCE_SIM.md`.

**Where it fails**
1. **Synthetic data.** The models learn the generator's rules, so results are not evidence of real-world causality.
2. **Transfer.** Models trained on synthetic or UK data must be retrained on Indian iRAD/eDAR records because of two-wheelers, tractors and unprotected village crossings.
3. **Cold start.** Without crash history, test AP falls from 0.5745 to 0.5383, though it still beats the history baseline.
4. **Weak segments.** Skill is lower on district roads (AP about 0.12) and hilly terrain than on National Highways (AP about 0.68).
5. **Unusual roads.** Very long stretches or extreme values trigger the out-of-distribution flag and Low confidence.
6. **Placeholder costs and effects.** Fix effects and prices are labelled Assumed until published studies and PWD rates are attached.
7. **Languages.** Hindi and Telugu intake needs the LLM option; offline mode uses deterministic English parsing.

Further evidence: `docs/MODEL_CARD.md`, `docs/ACCESSIBILITY.md`, `docs/ACCEPTANCE_SIM.md`, `docs/screenshots/`.

## 7. Team

- Vanguri Karthik Srinivas
- Gudipati Venkata Sai Aditya

**Hackathon:** Road Safety Hackathon, theme "Safer Speeds on Rural Roads and Highways".
