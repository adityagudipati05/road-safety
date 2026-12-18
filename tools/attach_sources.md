# Attaching Published Crash Modification Factors (CMFs) & PWD SOR Costs

By default, `config/fixes.yaml` marks every cost and crash reduction percentage with `source_type: assumed` so no placeholder rate is ever presented as a real engineering finding.

## 1. Attaching Local PWD Schedule of Rates (SOR)
Create `config/sor_costs.csv` with the exact columns below:
```csv
item,unit,rate_inr,district,sor_year,source
solar_studs,per stud,620,Nalgonda,2025-26,Telangana R&B SOR Item 14.08
chevrons,per curve stretch,52000,Nalgonda,2025-26,Telangana R&B SOR Item 14.12
pothole_patching,per m2,950,Nalgonda,2025-26,Telangana R&B SOR Item 05.03
```
When `config/sor_costs.csv` exists, `engine/fix_recommender.py` overrides `unit_cost_inr` from that CSV and tags those line items `local_SOR` instead of `Assumed placeholder`.

## 2. Attaching Published CMFs (Crash Reduction Studies)
In `config/fixes.yaml`, update an entry's metadata fields when substituting a verified study:
- `source_type: published`
- `citation`: `"Elvik et al. / IRC / iRAP CMF Clearinghouse"`
- `url`: `"https://..."`
- `year`: `2024`
