# Synthetic rural road dataset: data dictionary

**All data is simulated** (seed 2026, `generate_dataset.py`). Patterns follow broad Indian rural-road
relationships, but every number is an assumption. Do not quote results from this data as real findings.
Replace with iRAD / eDAR records for a real deployment.

## Files
| File | Rows | Grain |
|---|---|---|
| `stretch_year_dataset.csv` | 81,000 | one road stretch (9,000) x one year (2016-2024) |
| `crash_records.csv` | 54,014 | one crash, 2013-2025 (2025 is the label year for 2024 rows) |

Suggested split: train 2016-2021, validate 2022, test 2023-2024. History columns use only earlier years.

## Label
- `label_next_year_fatal_or_serious`: 1 if the stretch has at least one fatal or serious crash in the following year (about 19% positive).

## stretch_year_dataset.csv
| Group | Columns |
|---|---|
| Identity | stretch_id, state, year, road_class (NH / SH / DR), terrain, length_km |
| Cross-section | lane_config (IRC:64-style tiers), carriageway_width_m, shoulder_width_m, shoulder_paved |
| Speed | posted_speed_limit_kmh, v85_speed_kmh (observed speed, 25% missing) |
| Roadside | junction_count, village_crossing, school_or_market_nearby, street_lit |
| Surface | surface_type, surface_age_years, surface_condition, drainage_poor |
| Geometry | min_curve_radius_m, is_curve (radius < 500 m), superelevation_pct, safe_speed_dry_kmh (curves only; sqrt(127 R (e+0.15))), max_gradient_pct, blind_crest |
| Environment | fog_dust_corridor, annual_rainfall_mm |
| Traffic | aadt, heavy_vehicle_share, two_wheeler_share, slow_vehicle_share |
| Treatments (active that year) | has_chevrons, has_solar_studs, has_rumble_strips, has_speed_signs |
| This year's crashes | crashes_total, fatal_crashes, serious_crashes, minor_crashes, deaths, injured, night_crashes, wet_crashes, fog_dust_crashes, two_wheeler_crashes, pedestrian_crashes, truck_bus_crashes, overspeed_crashes, fatal_serious_crashes |
| History | crashes_prev_3y, fatal_serious_prev_3y (earlier years only) |
| Targets | next_year_fatal_serious_crashes, label_next_year_fatal_or_serious |

Blank cells are deliberate missing data: curve fields about 7.7%, shoulder 8%, traffic shares 7%, gradient 10.6%, AADT 4%, v85 25%. `safe_speed_dry_kmh` is blank on straights.

## crash_records.csv
crash_id, stretch_id, year, month, day_of_week (0 = Monday), hour, light (day / dawn_dusk / night), weather (clear / rain / fog / dust), road_surface, severity (fatal / serious / minor / no_injury), deaths, injured, primary_vehicle, cause.

## Built-in assumptions (so you can explain them)
- Crash counts: overdispersed (some stretches stay dangerous year after year), scaled by traffic, length, curve sharpness, speed, junctions, villages, width, shoulders and slow-vehicle mix.
- Calibration targets: about 0.46 crashes per stretch-year, about 37 deaths per 100 crashes, about 67% over-speeding, night about 38% of crashes, rain about 12%, fog about 3%.
- 2020 dip (lockdown) and 2021 partial recovery.
- **Treatment effects are injected assumptions** (chevrons 25% fewer night crashes on curves, studs 12% fewer night crashes, signs 5% and rumble strips 8% fewer crashes). A model "finding" them proves nothing. Take real effect sizes from published studies, as your document says.
- Not included: coordinates, elevation profile, cost columns, live sensor data.
