# Road Safety Digital Twin

**From "where is it dangerous" to "what do we fix with this budget."**

An engineer describes one rural road in plain language. The tool scores that exact corridor, explains the risk, checks the safe speed, suggests the cheapest cause-matched fixes, and splits a rupee budget across stretches. A live drive simulation shows the road before and after the fixes.

**What you get**
- A 0 to 100 risk score with reasons, an uncertainty range and a confidence label
- A safe-speed check, a stepped slow-down plan, night-visibility costs and a work order
- A before-and-after drive simulation (up to 5 km) with night, rain, fog and village crossings

![Risk score, before-and-after road view and ranked low-cost fixes](docs/screenshots/05_case_twin_fixes.png)

> **Simulated data notice.** The models train on a synthetic corpus (seed 2026, 81,000 stretch-year rows). Scores show that the pipeline works, not real-world accuracy. Retrain on iRAD/eDAR or UK STATS19 exports before any real use.

**Team The Codeblooded** for the Road Safety Hackathon.

**Contents:** [1 Theme and problem](#1-theme-and-problem) · [2 Solution overview](#2-solution-overview) · [3 How it works](#3-how-it-works) · [4 Setup and run](#4-setup-and-run) · [5 Data and components](#5-data-and-components) · [6 Results](#6-results) · [7 Team](#7-team)

---

## 1. Theme and problem

**Theme:** Safer Speeds on Rural Roads and Highways (speed management, road design, low-cost enforcement, signage and night visibility).

**Problem:** In 2024, rural areas had 70.8% of road deaths, and over-speeding was linked to about 70% of crashes. National Highways carried 36.6% of deaths on about 31% of accidents. Black-spot dashboards show where crashes happen, but an engineer still has to decide what to fix on a stretch and how to split a limited budget.

**Who gets hurt:** car and truck drivers, two-wheeler riders, and pedestrians at village crossings, mostly at night, on bends, in rain, and at school and market hours.

## 2. Solution overview

The user describes a corridor in the Assess chat. For that corridor only, the tool returns:

| Output | What the user gets |
|---|---|
| Risk score | 0 to 100, with a p10 to p90 range and a High, Medium or Low confidence label |
| Reasons | The top factors pushing the score up (SHAP) |
| Safe-speed check | Flags bends where the posted limit exceeds the safe speed, with a stepped slow-down ladder |
| Night visibility | Stud spacing, stud count and cost; stopping distance against headlight range |
| Surface and defects | A ranked surface shortlist and pothole or edge-defect advisory |
| What-if and severity | New score and cost after a change; chance a crash is fatal or serious |
| Budget planner | Which stretches to treat within a rupee amount, with a one-page work order |
| Drive simulation | Current, Proposed or Side-By-Side runs of the corridor with car, truck, two-wheeler and tractor |

**Users:** road safety engineers in PWD and NHAI divisions, and district road safety committees.

**Novelty**
- **Budget-to-action:** a knapsack optimiser ranks fixes by risk reduced per rupee.
- **Cause-matched, low-cost fixes:** each one shows its chain (night crash on a bend, then studs and chevrons, then cost and effect).
- **Intake-first:** it scores the road you describe, and says when that road is unlike its training data.
- **Clear split of roles:** machine learning predicts, rules calculate, and the LLM only reads input and narrates.

**Rule-based rural overlays (not ML).** Village crossing schedules, stray animal corridors, bus-stop audits, loose-gravel alerts, slow-vehicle conspicuity, staggered signage, an off-grid mode and life-cycle cost use deterministic rules from `config/*.yaml` and stated inputs only. Their effect sizes and costs are tagged Assumed, and they are never fed to the ML models.

## 3. How it works

```mermaid
flowchart LR
    U["Road description (chat)"] --> EXT["Rule parser + optional LLM extractor"]
    EXT --> VAL["Validator (physical bounds)"]
    VAL --> IMP["Gap filling from similar roads"]
    IMP --> RTR["Variant router: M-struct / M-counts / M-full"]
    RTR --> MOD["Risk model + out-of-distribution check"]
    MOD --> ENG["Rule engines: safe speed, studs, surface, budget"]
    ENG --> SIM["Simulation physics (single source)"]
    ENG --> CMP["Number-verified narrator"]
    CMP --> UI["React UI"]
    SIM --> UI
```

| Part | Does | Never does |
|---|---|---|
| Machine learning | Estimates next-year fatal or serious crash risk, crash severity and monsoon shift | Set speeds, costs or fixes |
| Rules (`engine/`, `config/`) | Safe speed from radius, banking and friction; IRC:35 stud spacing; surface and defect rules; budget optimiser; simulation physics | Learn from data |
| LLM (optional) | Turns prose into quote-verified fields, and narrates numbers the engines computed | Invent a number: every stated number is verified |

Every value is tagged Stated, Calculated, Inferred, Assumed or Suggested. Roads outside the training range, or far from the training data, get an explicit flag and Low confidence.

## 4. Setup and run

### Quick start (about 5 minutes plus training)

**Needs:** Python 3.13, Node.js 22 and npm 10.

Trained models are not committed to git, so you train them once from the included synthetic data.

**Windows (PowerShell)**
```powershell
.\setup.ps1                      # install Python and npm dependencies
.\train.ps1 -AllowSimulated      # train the models (one time)
.\run.ps1                        # start the API (8000) and the UI (5173)
```

**Linux or macOS**
```bash
make setup                       # install dependencies
make train-simulated             # train the models (one time)
uvicorn api.main:app --host 127.0.0.1 --port 8000     # terminal 1
cd web && npm run dev                                 # terminal 2
```

Open **http://127.0.0.1:5173**. The app starts empty: it never shows pre-loaded stretches.

### Try it

1. In the Assess chat, paste:
   ```
   NH stretch near Nalgonda, about 4 km, plain terrain, two-lane 7 m, sharp bend with radius around 150 m, no street lights, village crossing with a school, limit is 80, lots of trucks, heavy rain area, last year 3 crashes, 1 fatal, mostly at night.
   ```
   Expect a very high risk score with Low confidence. The recorded run in `docs/ACCEPTANCE.md` scores 98/100; a fresh training run may differ slightly.
2. Open Safe Speed. The 80 km/h limit is flagged against the bend's safe speed (about 60 km/h in the recorded run).
3. Open the Simulation tab and switch between Current, Proposed and Side-By-Side. The scenario chips (for example "Night + rain + truck" and "Fog morning") change the conditions. The simulation needs a posted speed limit and either a bend radius or a straight alignment.

More sample prompts are in `web/src/data/examplePrompts.js` and `prompts.md`.

### Optional LLM

Copy `.env.example` to `.env` and set `GROQ_API_KEY`. This adds Hindi and Telugu intake. Never commit the key. Without it, the app runs fully offline with deterministic English parsing and templated narration.

### Check everything

```bash
make test        # pytest, colour-contrast check, UI tests and production build
```

### Troubleshooting

- **Scoring does not work:** the trained models are missing. Run the training step above.
- **Port 8000 or 5173 is busy:** stop the other process, or change the ports in `run.ps1` and `web/vite.config.js`.
- **Hindi or Telugu is not understood:** set the Groq key. Offline mode parses English only.
- **Simulation tab is locked:** add a posted speed limit and a bend radius (or say the road is straight) in the chat.

## 5. Data and components

**Data**
- **Default:** a synthetic corpus from `tools/generate_dataset.py` (81,000 stretch-year rows, 54,014 crashes). Split by time: train 2016 to 2021, validate 2022, test 2023 to 2024.
- **Real-data adapters:** `data_adapters/stats19.py` (UK STATS19), `data_adapters/irad_edar.py` (Indian iRAD/eDAR exports through a YAML column map) and `data_adapters/openstreetmap.py` (bend radius from coordinates). See `docs/COLUMN_MAPPING.md`.
- **Costs:** assumed placeholders in `config/fixes.yaml`. Real PWD rates override them when you add a `config/sor_costs.csv` file (see `tools/attach_sources.md`).

**Components**

| Folder | Role |
|---|---|
| `nlp/` | Rule parser, LLM extractor, dialogue, number-verified composer |
| `ml/` | Gap filling, features, baseline, XGBoost, hybrid neural net + L2 logistic regression, SHAP, severity and season models |
| `engine/` | Safe speed, deceleration ladder, studs, surfaces, defects, what-if, budget, work order, simulation reference run |
| `api/` | FastAPI backend and session store |
| `web/` | React dashboard: Assess & Plan workspace and the Simulation tab |
| `config/` | Fix catalogue, costs, surfaces, safe-speed and simulation settings |
| `tests/` | Parser, adapter, consistency and simulation tests |

**Stack:** Python, scikit-learn, XGBoost, PyTorch, SHAP, FastAPI, React 18, Vite, Tailwind.

![Budget-to-action planner and what-if simulator](docs/screenshots/06_plan_whatif_budget.png)

## 6. Results

Temporal test on 2023 to 2024 (18,000 stretch-year rows), 95% bootstrap intervals in `artifacts/metrics.json`.

| Model route | Used when | Champion | Test AP | ROC-AUC | Recall at top 10% |
|---|---|---|---:|---:|---:|
| History baseline (3-year crashes) | n/a | n/a | 0.4705 | 0.7339 | 0.2986 |
| `M-struct` | No crash history stated | XGBoost | 0.5383 | 0.7995 | 0.3037 |
| `M-counts` | Crash counts stated | Hybrid NN + L2 + skip link | 0.5745 | 0.8110 | 0.3225 |
| `M-full` | Counts plus night, wet and vehicle detail | Hybrid NN + L2 | 0.5694 | 0.8109 | 0.3178 |

In plain terms: every variant ranks risky stretches better than the simple "3-year history" rule, even when no crash history is given. The severity model (logistic regression, 54,014 crashes) reaches test AP 0.6732.

Recorded runs are in `docs/ACCEPTANCE.md` and `docs/ACCEPTANCE_SIM.md`. Model details are in `docs/MODEL_CARD.md`.

**Where it fails**
1. **Synthetic data.** The models learn the generator's rules, so results are not evidence of real-world causality.
2. **Transfer.** Retrain on iRAD/eDAR records before use: Indian mixed traffic, tractors and unprotected village crossings differ from synthetic or UK data.
3. **Cold start.** With no crash history, test AP falls from 0.5745 to 0.5383.
4. **Weak segments.** Skill is lower on district roads (AP about 0.12) and hilly terrain than on National Highways (AP about 0.68).
5. **Unusual roads.** Very long stretches or extreme values trigger the out-of-distribution flag and Low confidence.
6. **Placeholder costs and effects.** Fix effects and prices are Assumed until published studies and PWD rates are attached.
7. **Languages.** Hindi and Telugu intake needs the optional LLM.

## 7. Team

**The Codeblooded**
- Karthik Srinivasa Vanguri
- Gudipati Venkata Sai Aditya

Road Safety Hackathon, theme "Safer Speeds on Rural Roads and Highways".
