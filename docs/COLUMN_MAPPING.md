# Real-World Column Mapping Guide (iRAD / eDAR & UK STATS19)

Using real crash databases requires re-running `python -m ml.data_prep` after mapping raw exports to the canonical schema expected by `ml/features.py`.

## 1. Indian iRAD / eDAR Mapping
| Canonical Column | iRAD / eDAR Source & Transformation |
|---|---|
| `stretch_id`, `year` | Segment road network into 0.5–3.0 km homogeneous chainage stretches (NH/SH/DR) per calendar year |
| `road_class`, `lane_config`, `carriageway_width_m` | Road asset inventory / IRC:64 tier mapping (`single` 3.75 m, `intermediate` 5.5 m, `two_lane` 7.0 m, `four_lane_divided` 14.0 m) |
| `posted_speed_limit_kmh`, `v85_speed_kmh` | Speed limit signage register + spot radar / probe-vehicle 85th percentile speed (leave `NaN` where unmeasured; `v85_speed_kmh_missing` flag handles it) |
| `min_curve_radius_m`, `superelevation_pct`, `max_gradient_pct` | Compute curvature $R$ from centerline polyline coordinates ($R = 1/\kappa$) and gradient from DEM (SRTM/Cartosat); fall back to IRC design defaults tagged `Assumed` |
| `light`, `weather`, `road_surface`, `primary_vehicle`, `cause` | Direct mapping from eDAR FIR / spot inspection fields (`night`, `rain`/`fog`, `wet`/`dry`, vehicle & primary cause codes) |
| `has_chevrons`, `has_solar_studs`, `has_rumble_strips`, `has_speed_signs` | Road safety audit / intervention tracking register (`1` active that year, `0` otherwise) |

## 2. UK STATS19 Mapping (Prototyping Path)
- **Speed units:** STATS19 `speed_limit` is in **mph** — multiply by `1.60934` to convert to `posted_speed_limit_kmh` and filter to rural high-speed roads (`urban_or_rural_area == 2`, `speed_limit >= 40 mph`).
- **Missing curve/width/traffic fields:** STATS19 does not directly provide curve radius, carriageway width, or AADT per crash row.
  - **Keyword rules:** Extract `is_curve`, `street_lit`, and `village_crossing` flags from road/location descriptions (keywords like `bend`, `curve`, `turn`, `unlit`, `junction`, `village`).
  - **Coordinates:** Where Easting/Northing or Lat/Lon are present, snap crashes to OpenStreetMap road segments and compute horizontal curve radius $R$ from sequential polyline bearings.
  - **AADT:** Join DfT traffic count points to nearest road link, leaving unjoined segments as `NaN` so `aadt_missing` tracks imputation transparently.
