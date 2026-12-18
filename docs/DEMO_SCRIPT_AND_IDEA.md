# 3-Minute Demo Script & Solution Architecture (`Intake-First Chatbot Workflow`)

## Part A: 3-Minute Live Product Demo (150–180 seconds)
- **0:00 – 0:30 (Empty Start, Honest Provenance):**
  Open `http://127.0.0.1:5173`. Emphasize that the app loads **empty** ("No Active Road Case Yet") — no fake stretches, no pre-loaded dashboard rows, and every dependent engineering tab (`Case Twin`, `Night Visibility`, `Safe Speed`, `Surface`, `What-If`, `Budget`, `Simulation`) stays cleanly **Locked** until real road facts are provided.
- **0:30 – 1:15 (Describe a Road -> M-counts + Uncertainty + Comparables):**
  Enter in Assess chat: *"NH stretch near Nalgonda, about 4 km, plain terrain, two-lane 7 m, sharp bend with radius around 150 m, no street lights, village crossing with a school, limit is 80, lots of trucks, heavy rain area, last year 3 crashes, 1 fatal, mostly at night."*
  Highlight:
  1. Provenance chips (`Stated` quotes, `Inferred` two-lane, `Calculated` curve, `Unknown` hints).
  2. Automatic routing to `Variant: M-counts` with `p10–p90` hot-deck uncertainty interval and **Training Comparables** (`n=99` matched stretches).
  3. Tabs automatically unlock according to what you stated (`Safe Speed & Trap`, `Night Visibility`, `Case Twin & Fixes`, `What-If & Severity`, `Simulation`).
- **1:15 – 2:10 (Conversational Correction, What-If & Multi-Stretch Budget):**
  - Correct geometry (`"Actually the radius is 220 m"`) and trigger What-If (`"What if I add solar studs and chevrons and reduce the limit to 60?"`) to compare Assumed Config Effect vs Model Re-Score.
  - Switch to **Night Visibility** (6 m stud spacing, stopping distance vs headlights), **Safe Speed & Curve Trap** (80→60/70 km/h decel ladder), **Surface & Defects** (pothole rule bridge), and **Budget Planner** over all session stretches with one-click HTML work order export.
- **2:10 – 3:00 (Model Lab, 3-Variant Ablation, & Accessibility):**
  - Open **Model Lab & Explorer** to inspect the 3-variant temporal ablation table (`M-struct` XGBoost AP `0.5383` → `M-counts` Hybrid+Skip `0.5745` → `M-full` Hybrid `0.5694`), global SHAP, and the clearly labelled **Training Data Explorer**.
  - Toggle the **High-Contrast** accessibility button and **Colour Guide** popover showing Part 3 meaning-coded tokens (red reserved strictly for danger, gold for selection/cost/Assumed).
