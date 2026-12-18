# Colour Accessibility & Browser Verification Report

- **WCAG Contrast Gate (`web/scripts/check-contrast.mjs`):** All text tokens and accent ink pairs pass **>= 4.5:1**.
- **Zero runtime browser errors:** Verified with Playwright headless Chromium across all 10 ready-made prompts and desktop/mobile viewports.

## 10-Prompt Browser Acceptance Table
| # | FS Risk Next Year | Band | Route | Top Ranked Fix |
|---|---|---|---|---|
| 1 | 27.3% | HIGH | M-counts | Speed Limit & Curve Warning Signage |
| 2 | 54.2% | CRITICAL | M-counts | Speed Limit & Curve Warning Signage |
| 3 | 38.7% | CRITICAL | M-counts | Speed Limit & Curve Warning Signage |
| 4 | 53.8% | CRITICAL | M-counts | Speed Limit & Curve Warning Signage |
| 5 | 17.2% | HIGH | M-counts | Speed Limit & Curve Warning Signage |
| 6 | 43.5% | CRITICAL | M-struct | Speed-Step Transition Zone (Signs + Rumble + 6m Studs) |
| 7 | 27.3% | HIGH | M-counts | Speed Limit & Curve Warning Signage |
| 8 | 11.3% | MODERATE | M-counts | Speed Limit & Curve Warning Signage |
| 9 | 38.7% | CRITICAL | M-counts | Speed Limit & Curve Warning Signage |
| 10 | 51.1% | CRITICAL | M-counts | Speed Limit & Curve Warning Signage |

## CVD Simulations
### Assess Active
- **Protanopia:** `docs/screenshots/cvd/03_assess_active_protanopia.png` (mean luminance=0.0966)
- **Deuteranopia:** `docs/screenshots/cvd/03_assess_active_deuteranopia.png` (mean luminance=0.0965)
- **Tritanopia:** `docs/screenshots/cvd/03_assess_active_tritanopia.png` (mean luminance=0.0959)
### Fixes Ranked
- **Protanopia:** `docs/screenshots/cvd/04_fixes_ranked_protanopia.png` (mean luminance=0.0929)
- **Deuteranopia:** `docs/screenshots/cvd/04_fixes_ranked_deuteranopia.png` (mean luminance=0.0935)
- **Tritanopia:** `docs/screenshots/cvd/04_fixes_ranked_tritanopia.png` (mean luminance=0.0945)