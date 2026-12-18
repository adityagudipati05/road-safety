# Colour Accessibility & CVD Verification Report (Part 3 §25 & §29)

- **WCAG Contrast Gate (`web/scripts/check-contrast.mjs`):** All neutral text tokens (`--text`, `--text-secondary`, `--text-muted`) and all 10 semantic `-ink` accent tokens pass **>= 4.5:1** over `--panel-raised` and their composited `-soft` surfaces in both **Night** and **High-Contrast** themes.
- **Non-colour redundancy:** Every risk band (`Low`, `Moderate`, `High`, `Very High`), provenance tag (`Stated`, `Inferred`, `Imputed`, `Calculated`, `Model`, `Assumed`, `Suggested`, `Unknown`), and tab readiness indicator (`Ready`, `Partial`, `Locked`) pairs colour tokens with icons and explicit text labels.
- **Zero runtime browser errors:** Verified with Playwright headless Chromium across desktop (1440x900) and mobile (390x844) viewports.

## Colour-Vision Deficiency (Viénot 1999) Checks

### Active Assess Screen (`03_assess_active_night.png`)
- **Protanopia:** `docs/screenshots/cvd/03_assess_active_night_protanopia.png` (mean luminance=0.1215, std=0.1491)
- **Deuteranopia:** `docs/screenshots/cvd/03_assess_active_night_deuteranopia.png` (mean luminance=0.1217, std=0.149)
- **Tritanopia:** `docs/screenshots/cvd/03_assess_active_night_tritanopia.png` (mean luminance=0.1217, std=0.152)

### Case Twin & Fixes (`05_case_twin_fixes.png`)
- **Protanopia:** `docs/screenshots/cvd/05_case_twin_fixes_protanopia.png` (mean luminance=0.1041, std=0.1294)
- **Deuteranopia:** `docs/screenshots/cvd/05_case_twin_fixes_deuteranopia.png` (mean luminance=0.1057, std=0.1334)
- **Tritanopia:** `docs/screenshots/cvd/05_case_twin_fixes_tritanopia.png` (mean luminance=0.1082, std=0.1395)