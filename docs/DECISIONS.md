# Engineering Decisions Log (Simulation v2)

- **Scope & Compatibility:** Preserve all existing UI tabs (`Assess`, `Fixes`, `Safe Speed`, `What-If & Budget`, `Simulation`, and the consolidated workspace routes) while upgrading `/simulation` and `DriveSimulation.jsx` into the full Simulation v2 modular architecture (`web/src/sim/*`).
- **World Scaling Cap (`5 km`):** Stretches up to 5.0 km render at true `1:1` metre scale; stretches exceeding 5.0 km select a 5,000 m window centred on the primary hazard (`curve` or `village`), documented via `world.layout_note`.
- **Illustrative Placement:** When crash counts or pothole density (`potholes_per_km`) are stated without GPS coordinates, hazards/defects use deterministic seeded placement (`seed = case_id`) and are explicitly tagged `Illustrative`.
- **Traffic Light Vehicles:** `tractor` (slow vehicle) is mapped to `two_wheeler` / slow-speed parameters (`speed_cap_kmh: 35`, truck-like friction multiplier `0.85`) cleanly inside `config/safespeed.yaml` / `config/sim.yaml` so physics comes from config, never JS constants.
- **No Raw Hex Anywhere:** Canvas rendering in `sim/Scene.jsx` reads all colours dynamically from `tokens.css` CSS variables via `getComputedStyle(document.documentElement)`, satisfying `tests/test_no_raw_hex.py`.
