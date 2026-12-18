# 3-Minute Hackathon Demo Script & Card-01 Idea Outline

## Part A: 3-Minute Demo Video Script (130–180 seconds)
- **0:00 – 0:30 (The Problem, 30 s):**
  "Rural roads account for 70.8% of road deaths, driven heavily by over-speeding, unlit curves, and narrow mixed traffic. Existing dashboards like black-spot maps only answer *where* crashes happened. District engineers still face the real operational question: *Given ₹10 lakh, which stretches should I fix first, with what low-cost treatments, and how many crashes will that avoid?*"
- **0:30 – 1:40 (The Working Solution, 70 s):**
  1. Show **Overview** tab: persistent *"Simulated data"* banner, 9,000 stretches scanned, interactive risk road strip, and Top-10 bar chart.
  2. Open **Budget Planner**: slide budget to **₹10 lakh** — show the 0/1 knapsack selecting high-efficiency stretches, the budget split donut, Quick-Wins scatter plot, and one-click printable **Work Order**.
  3. Click into **Stretch Detail / Digital Twin**: show Before/After road ribbon, calibrated Risk Gauge, SHAP diverging bar explaining *why*, tappable fix tiles, and the 3 synchronized SVG views (Plan View, Longitudinal Profile, Cross-Section) with every number tagged `Measured`, `Calculated`, `Assumed`, or `Suggested`.
  4. Flash **Safe Speed & Curve Trap** (80→50 km/h deceleration ladder) and **Simulation** tab (live top-down drive canvas reacting to Night, Rain, Studs, Chevrons, and Signs).
- **1:40 – 2:10 (Impact, Honesty & Next Steps, 30 s):**
  "In **Model Lab**, we compare honestly against XGBoost, Baseline L2-LR, and a naive 3-year history baseline using temporal splits (2016–2021 train, 2022 val, 2023–2024 test), with 1,000-stretch bootstrap CIs and calibration curves. For real deployment, district teams simply swap in iRAD/eDAR exports and local PWD Schedule of Rates in `config/fixes.yaml`."

---

## Part B: Card-01 Idea Submission Outline (8 Required Points)
1. **Theme:** Safer Speeds on Rural Roads and Highways.
2. **Problem Definition:** Existing road-safety dashboards stop at identifying past black spots. Rural highway engineers lack an explainable, budget-constrained decision tool that translates crash patterns, road geometry, and limited funds (e.g., ₹10 lakh) into actionable, priced work orders.
3. **Road Users & Place:** Two-wheeler riders, pedestrians, tractor/slow-vehicle operators, and heavy-truck drivers on unlit curves, village crossings, and intermediate-lane NH/SH/District rural corridors—especially at night and during monsoon.
4. **Proposed Solution:** Road Safety Digital Twin combines a temporally validated, calibrated risk & severity ML pipeline with SHAP explanations, physics-based safe-speed / deceleration-ladder / stud-planning rule engines, and a knapsack budget optimizer that outputs Before/After twins and printable work orders.
5. **Novelty:** Shifts from passive black-spot reporting to **Budget-to-Action planning**, **cause-matched low-cost-first fix chains**, **Curve-Trap speed-step deceleration ladders**, **VRU + Monsoon seasonal lenses**, and strict **data-provenance tagging** (`Measured` / `Calculated` / `Assumed` / `Suggested`).
6. **Road Safety Impact & Measurement:** Prioritizes highest estimated fatal/serious crashes avoided per rupee spent; measured post-deployment via matched untreated-control Difference-in-Differences follow-up checks (`followup_check.py`) and expanding-window retraining (`retrain.py`).
7. **Evidence:** Calibrated on 81,000 synthetic stretch-year rows and 54,014 crash records (seed 2026) following Indian rural-road patterns (37 deaths/100 crashes, ~67% over-speeding, ~38% night crashes), ready for iRAD/eDAR replacement.
8. **Feasibility:** 100% open-source Python (FastAPI, PyTorch, XGBoost, SHAP) + React stack running on a single VM at minimal software cost; pilotable at one district PWD cell and scalable state-wide via Parquet twin stores and `config/fixes.yaml` SOR overrides.
