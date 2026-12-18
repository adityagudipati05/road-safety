# Real-Data Column Mapping & Ingestion Guide (`iRAD / eDAR`, `UK STATS19`, `OSM`)

This project never fabricates unmapped columns. Any field absent from a real export is marked `available_in.<source>: false` in `config/feature_registry.yaml` and stays unstated (`NaN`) rather than being silently invented.

## 1. India iRAD / eDAR YAML Mapper (`data_adapters/irad_edar.py`)

Create a YAML file declaring exact CSV header names from your state/MoRTH export:

```yaml
required_source_columns:
  - StretchCode
  - CrashYear
  - RoadCategory
  - SpeedLimitKmh

column_map:
  StretchCode: stretch_id
  CrashYear: year
  StateName: state
  RoadCategory: road_class
  TerrainType: terrain
  SegmentLengthKm: length_km
  SpeedLimitKmh: posted_speed_limit_kmh
  CurveRadiusM: min_curve_radius_m
  StreetLighting: street_lit
  TotalCrashes: crashes_total
  FatalCrashes: fatal_crashes
  SeriousCrashes: serious_crashes
  Fatalities: deaths
  Injuries: injured

value_maps:
  road_class:
    National Highway: NH
    State Highway: SH
    Major District Road: DR
    ODR: DR
  street_lit:
    Yes: 1
    No: 0
```

Load via:

```python
from pathlib import Path
import pandas as pd
from data_adapters.irad_edar import load_mapping_yaml, map_irad_edar_dataframe

cfg = load_mapping_yaml(Path("my_irad_mapping.yaml"))
df_canon = map_irad_edar_dataframe(pd.read_csv("irad_export.csv"), cfg)
```

## 2. UK DfT STATS19 Adapter (`data_adapters/stats19.py`)

- Queries data.gov.uk CKAN API dynamically (`discover_stats19_urls()`) or reads downloaded CSVs placed in `data_raw/real/`.
- Filters to `urban_or_rural_area == 2` and `speed_limit >= 50` mph (`mph -> km/h` via `1.60934`).
- Aggregates crashes into `(first_road_class, first_road_number, 2 km OSGR grid)` stretches.
- **Transfer limitation:** Do not deploy a UK-trained model onto Indian rural mixed-traffic roads without re-training on local iRAD/eDAR data.

## 3. OpenStreetMap Polyline Curvature (`data_adapters/openstreetmap.py`)

Computes `min_curve_radius_m` and `is_curve` using 3-point Menger circumradius along ordered `(lat, lon)` coordinates when coordinates exist in an external GIS table.
