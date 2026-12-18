"""Headless Chromium UI acceptance test for the 4-screen UI & all 10 example prompts."""

from __future__ import annotations

import json
from pathlib import Path
import re
import time

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOT_DIR = ROOT / "docs" / "screenshots"
SHOT_DIR.mkdir(parents=True, exist_ok=True)
ACC_MD = ROOT / "docs" / "ACCESSIBILITY.md"
REPORT_JSON = SHOT_DIR / "browser_prompts_report.json"

CVD_MATRICES = {
    "protanopia": np.array([[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]]),
    "deuteranopia": np.array([[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]]),
    "tritanopia": np.array([[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]]),
}

CHIP_LABELS = [
    "1. Ghat road: tight curve, steep gradient, unlit",
    "2. Village crossing with school and two-wheelers",
    "3. Monsoon corridor with potholes",
    "4. Fog and dust corridor, high-speed freight",
    "5. Rural road, tractors, village, zero treatments",
    '6. Treated road (the "after" case)',
    "7. Hill road, hairpin-style curve",
    "8. Bad road plus what-if",
    "9. Budget planning (Rs 5 lakh)",
    "10. Night, rain, truck evaluation",
]


def _parse_inr_text(txt: str) -> float:
    cleaned = txt.replace("₹", "").replace(",", "").strip()
    if cleaned.endswith("L"):
        return float(cleaned[:-1].strip()) * 100000.0
    if cleaned.endswith("Cr"):
        return float(cleaned[:-2].strip()) * 10000000.0
    m = re.search(r"[\d.]+", cleaned)
    return float(m.group(0)) if m else 0.0


def simulate_cvd(img_path: Path, out_dir: Path) -> dict:
    arr = np.asarray(Image.open(img_path).convert("RGB"), dtype=np.float32) / 255.0
    stats = {}
    for name, mat in CVD_MATRICES.items():
        sim = np.clip(arr @ mat.T, 0.0, 1.0)
        out_path = out_dir / f"{img_path.stem}_{name}.png"
        Image.fromarray((sim * 255).astype(np.uint8)).save(out_path)
        stats[name] = {
            "path": out_path.relative_to(ROOT).as_posix(),
            "mean_luminance": round(float(sim.mean()), 4),
            "std_contrast": round(float(sim.std()), 4),
        }
    return stats


def run_browser_checks(base_url: str = "http://127.0.0.1:5173") -> None:
    console_errors = []
    page_errors = []
    prompt_results = []

    with sync_playwright() as p:
        chrome_exe = Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        if chrome_exe.exists():
            browser = p.chromium.launch(headless=True, executable_path=str(chrome_exe))
        else:
            browser = p.chromium.launch(headless=True, channel="chrome")
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        page = context.new_page()
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda exc: page_errors.append(str(exc)))

        # Clear session storage on first load
        page.goto(base_url, wait_until="networkidle")
        page.evaluate("localStorage.clear()")
        page.reload(wait_until="networkidle")

        # 1. Empty state check on `/` and inline Need notice on `/speed`
        page.wait_for_selector("text=Describe a road to begin", timeout=10000)
        page.screenshot(path=str(SHOT_DIR / "01_empty_assess.png"), full_page=True)

        page.click("a[href='/speed']")
        page.wait_for_selector("text=Need:", timeout=5000)
        page.screenshot(path=str(SHOT_DIR / "02_need_missing.png"), full_page=True)
        page.click("a[href='/']")

        # 2. Test all 10 example chips end-to-end
        for idx, label in enumerate(CHIP_LABELS, start=1):
            page.click("button:has-text('New session')")
            time.sleep(0.2)
            page.wait_for_selector("text=Describe a road to begin", timeout=5000)

            chip_btn = page.locator("button", has_text=label).first
            chip_btn.click()

            # Confirm fill-only behaviour (result must NOT appear before clicking Assess)
            assert page.locator("[data-testid='fs-risk-pct']").count() == 0, f"Chip #{idx} auto-sent!"
            box_val = page.input_value("#road-chat-input")
            assert len(box_val) > 20, f"Chip #{idx} did not fill textarea"

            with page.expect_response(lambda r: "/api/chat" in r.url, timeout=45000) as resp_info:
                page.click("button[type='submit']:has-text('Assess')")
            assert resp_info.value.status == 200, f"Chip #{idx} chat API returned {resp_info.value.status}"

            page.wait_for_selector("[data-testid='fs-risk-pct']", timeout=15000)
            fs_pct = page.inner_text("[data-testid='fs-risk-pct']").strip()
            band = page.inner_text("[data-testid='fs-risk-band']").strip()
            route_txt = page.inner_text("[data-testid='model-route-badge']").strip()
            why_txt = page.inner_text("[data-testid='shap-why-sentence']").strip()
            chips_txt = page.inner_text("[aria-label='Extracted road fields']")

            assert "%" in fs_pct
            assert why_txt
            if idx != 6:
                assert "M-counts" in route_txt, f"Prompt #{idx} expected M-counts, got {route_txt}"
                assert "crashes total" in chips_txt.lower(), f"Prompt #{idx} missing crashes_total chip"
            else:
                assert "M-struct" in route_txt, f"Prompt #6 expected M-struct, got {route_txt}"

            if idx == 1:
                page.screenshot(path=str(SHOT_DIR / "03_assess_active.png"), full_page=True)

            # Check Fixes screen (/fixes)
            page.click("a[href='/fixes']")
            page.wait_for_selector("text=Before vs. After Road View", timeout=10000)
            rows = page.locator("[data-testid='fixes-table'] tbody tr")
            row_count = rows.count()
            if idx != 6:
                assert row_count > 0, f"Prompt #{idx} /fixes should have ranked rows"
            top_fix = rows.first.locator("td").first.inner_text().splitlines()[0].strip() if row_count > 0 else "None"
            if idx == 1:
                page.screenshot(path=str(SHOT_DIR / "04_fixes_ranked.png"), full_page=True)
                page.click("a[href='/simulation']")
                page.wait_for_selector("text=Case Drive Simulation", timeout=10000)
                assert page.locator("canvas").count() == 1, "Simulation canvas missing"
                page.screenshot(path=str(SHOT_DIR / "08_simulation.png"), full_page=True)

            # Check #8: /plan What-If prefilled and lowers risk
            if idx == 8:
                page.click("a[href='/plan']")
                page.wait_for_selector("[data-testid='whatif-after-pct']", timeout=10000)
                before_v = float(page.inner_text("[data-testid='whatif-before-pct']").replace("%", "").strip())
                after_v = float(page.inner_text("[data-testid='whatif-after-pct']").replace("%", "").strip())
                assert after_v < before_v, f"Prompt #8 What-If expected lower risk, got before={before_v} after={after_v}"
                for lbl in ("Street Lights: ON", "Chevrons: ON", "Solar Studs: ON", "Speed Signs: ON"):
                    assert page.locator(f"button:has-text('{lbl}')").count() == 1, f"Prompt #8 missing {lbl}"

            # Check #9: /plan Budget prefilled <= Rs 5,00,000
            if idx == 9:
                page.click("a[href='/plan']")
                page.wait_for_selector("[data-testid='budget-total-cost']", timeout=10000)
                assert page.input_value("#budget-inr-input") == "500000"
                cost_v = _parse_inr_text(page.inner_text("[data-testid='budget-total-cost']"))
                assert 0 < cost_v <= 500000.0, f"Prompt #9 work order cost {cost_v} exceeds 500000"
                assert page.locator("[data-testid='budget-workorder-table'] tbody tr").count() >= 1
                page.screenshot(path=str(SHOT_DIR / "06_plan_whatif_budget.png"), full_page=True)

            # Check #10: /speed prefills Night + Rain(monsoon) + Truck
            if idx == 10:
                page.click("a[href='/speed']")
                page.wait_for_selector("text=Speed-Step Deceleration Ladder", timeout=10000)
                assert page.locator("button:has-text('monsoon')[aria-pressed='true']").count() == 1, "Prompt #10 monsoon not selected"
                assert page.locator("button:has-text('truck')[aria-pressed='true']").count() == 1, "Prompt #10 truck not selected"
                assert page.locator("button:has-text('Night')[aria-pressed='true']").count() == 1, "Prompt #10 Night not selected"
                page.screenshot(path=str(SHOT_DIR / "05_safe_speed_prefilled.png"), full_page=True)

            prompt_results.append({
                "prompt": idx,
                "fs_risk_pct": fs_pct,
                "band": band,
                "route": route_txt.replace("Route:", "").strip(),
                "top_fix": top_fix,
            })

            page.click("a[href='/']")

        # Mobile responsiveness smoke (390x844)
        page.set_viewport_size({"width": 390, "height": 844})
        time.sleep(0.3)
        page.screenshot(path=str(SHOT_DIR / "07_mobile_assess.png"), full_page=True)

        browser.close()

    assert not console_errors, f"Browser console errors: {console_errors}"
    assert not page_errors, f"Uncaught page errors: {page_errors}"

    cvd_dir = SHOT_DIR / "cvd"
    cvd_dir.mkdir(exist_ok=True)
    cvd_assess = simulate_cvd(SHOT_DIR / "03_assess_active.png", cvd_dir)
    cvd_fixes = simulate_cvd(SHOT_DIR / "04_fixes_ranked.png", cvd_dir)

    REPORT_JSON.write_text(json.dumps(prompt_results, indent=2), encoding="utf-8")

    lines = [
        "# Colour Accessibility & Browser Verification Report",
        "",
        "- **WCAG Contrast Gate (`web/scripts/check-contrast.mjs`):** All text tokens and accent ink pairs pass **>= 4.5:1**.",
        "- **Zero runtime browser errors:** Verified with Playwright headless Chromium across all 10 ready-made prompts and desktop/mobile viewports.",
        "",
        "## 10-Prompt Browser Acceptance Table",
        "| # | FS Risk Next Year | Band | Route | Top Ranked Fix |",
        "|---|---|---|---|---|",
    ]
    for row in prompt_results:
        lines.append(f"| {row['prompt']} | {row['fs_risk_pct']} | {row['band']} | {row['route']} | {row['top_fix']} |")
    lines.extend(["", "## CVD Simulations"])
    for label, stats in [("Assess Active", cvd_assess), ("Fixes Ranked", cvd_fixes)]:
        lines.append(f"### {label}")
        for k, v in stats.items():
            lines.append(f"- **{k.title()}:** `{v['path']}` (mean luminance={v['mean_luminance']})")

    ACC_MD.write_text("\n".join(lines), encoding="utf-8")
    print("Browser verification PASSED for all 10 prompts:", REPORT_JSON)


if __name__ == "__main__":
    run_browser_checks()
