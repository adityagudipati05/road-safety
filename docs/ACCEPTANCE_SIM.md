# Simulation v2 Acceptance Report (10 Scenarios, F1–F30)

- Verified live in headless Chromium (`1440x900` & `390x844` mobile) with zero console or uncaught page errors.
- Every scenario loads `GET /api/case/{id}/simulation` (zero client physics duplication, zero hardcoded constants).
- Every canvas height `>= 480 px` and drawn road/scene area `>= 35%`.

## Scenario Results
| # | Scenario | Canvas H | Painted Area | Screenshot |
|---|---|---|---|---|
| 1 | Ghat SH single-lane 3.75m radius 70m steep unlit trucks | 703px | 44.8% | `docs/screenshots/sim/sim_01.png` |
| 2 | NH two-lane 7m village crossing school v85 90 two-wheelers | 703px | 44.8% | `docs/screenshots/sim/sim_02.png` |
| 3 | SH rolling monsoon rainfall 2000mm poor drainage 6 potholes/km | 703px | 44.8% | `docs/screenshots/sim/sim_03.png` |
| 4 | NH four-lane divided fog/dust corridor AADT 25000 | 703px | 44.8% | `docs/screenshots/sim/sim_04.png` |
| 5 | DR rural intermediate 5.5m sharp bend 90m tractors zero treatments | 703px | 44.8% | `docs/screenshots/sim/sim_05.png` |
| 6 | Treated NH road chevrons rumble strips speed signs | 703px | 44.8% | `docs/screenshots/sim/sim_06.png` |
| 7 | Hill SH hairpin 60m gradient 6% rain 1500mm limit 40 trucks | 703px | 44.8% | `docs/screenshots/sim/sim_07.png` |
| 8 | Bad DR 10 potholes/km radius 80m what-if split view | 502px | 47.8% | `docs/screenshots/sim/sim_08.png` |
| 9 | SH village market 4 potholes/km budget Rs 5 lakh | 703px | 44.8% | `docs/screenshots/sim/sim_09.png` |
| 10 | NH Nagpur camera night rain truck deep link | 703px | 44.8% | `docs/screenshots/sim/sim_10.png` |