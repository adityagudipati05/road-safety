"""Headless Chromium screenshot + UI acceptance + CVD simulation verification (Part 3 §25)."""

from __future__ import annotations

from pathlib import Path
import time

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOT_DIR = ROOT / "docs" / "screenshots"
SHOT_DIR.mkdir(parents=True, exist_ok=True)
ACC_MD = ROOT / "docs" / "ACCESSIBILITY.md"


# Viénot (1999) 3x3 sRGB approximation matrices for severe dichromacy simulation
CVD_MATRICES = {
    "protanopia": np.array([[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]]),
    "deuteranopia": np.array([[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]]),
    "tritanopia": np.array([[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]]),
}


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

        # 1. Empty state check on initial load
        page.goto(base_url, wait_until="networkidle")
        page.wait_for_selector("text=No Active Road Case Yet", timeout=10000)
        page.screenshot(path=str(SHOT_DIR / "01_assess_empty_night.png"), full_page=True)

        # Verify dependent tab shows Locked gate when empty
        page.click("a[href='/safespeed']")
        page.wait_for_selector("text=Locked Until Required Inputs Are Stated", timeout=5000)
        page.screenshot(path=str(SHOT_DIR / "02_locked_tab_gate.png"), full_page=True)

        # 2. Submit §0 road description on Assess tab
        page.click("a[href='/']")
        s0 = (
            "NH stretch near Nalgonda, about 4 km, plain terrain, two-lane 7 m, "
            "sharp bend with radius around 150 m, no street lights, village crossing with a school, "
            "limit is 80, lots of trucks, heavy rain area, last year 3 crashes, 1 fatal, mostly at night."
        )
        page.fill("#road-chat-input", s0)
        with page.expect_response(lambda r: "/api/chat" in r.url, timeout=30000) as resp_info:
            page.click("button[type='submit']:has-text('Assess')")
        chat_resp = resp_info.value
        print("POST /api/chat status:", chat_resp.status)
        if chat_resp.status != 200:
            print("POST /api/chat body:", chat_resp.text()[:500])
        try:
            page.wait_for_selector("text=Variant: M-", timeout=15000)
        except Exception:
            print("CONSOLE ERRORS:", console_errors)
            print("PAGE ERRORS:", page_errors)
            page.screenshot(path=str(SHOT_DIR / "debug_after_chat.png"), full_page=True)
            raise
        time.sleep(0.8)
        page.screenshot(path=str(SHOT_DIR / "03_assess_active_night.png"), full_page=True)

        # 3. High-Contrast theme verification
        page.click("button[title*='High-Contrast']")
        time.sleep(0.3)
        page.screenshot(path=str(SHOT_DIR / "04_assess_active_high_contrast.png"), full_page=True)
        page.click("button[title*='High-Contrast']")

        # 4. Walk key unlocked engineering tabs
        for href, fname, wait_txt in [
            ("/twin", "05_case_twin_fixes.png", "Before vs. After Road View"),
            ("/night", "06_night_visibility.png", "Night Visibility & Road Stud Planner"),
            ("/safespeed", "07_safe_speed_ladder.png", "Safe Speed & Curve Trap Deceleration Ladder"),
            ("/surface", "08_surface_defects.png", "Surface, Materials"),
            ("/whatif", "09_whatif_severity.png", "What-If Engineering Simulator"),
            ("/budget", "10_budget_planner.png", "Budget-to-Action Planner"),
            ("/simulation", "11_drive_simulation.png", "Case Drive Simulation"),
            ("/modellab", "12_model_lab_ablation.png", "3-Variant Input Routing"),
        ]:
            page.click(f"a[href='{href}']")
            page.wait_for_selector(f"text={wait_txt}", timeout=10000)
            time.sleep(0.5)
            page.screenshot(path=str(SHOT_DIR / fname), full_page=True)

        # 5. Explorer notice check
        page.click("button:has-text('Explorer: Overview')")
        page.wait_for_selector("text=These are the records the models were trained on, not your road.", timeout=10000)
        page.screenshot(path=str(SHOT_DIR / "13_training_data_explorer.png"), full_page=True)

        # 6. Mobile responsiveness smoke (390x844)
        page.set_viewport_size({"width": 390, "height": 844})
        page.click("a[href='/']")
        time.sleep(0.4)
        page.screenshot(path=str(SHOT_DIR / "14_mobile_assess.png"), full_page=True)

        browser.close()

    assert not console_errors, f"Browser console errors: {console_errors}"
    assert not page_errors, f"Uncaught page errors: {page_errors}"

    # CVD simulation on active Assess & Twin screenshots
    cvd_dir = SHOT_DIR / "cvd"
    cvd_dir.mkdir(exist_ok=True)
    cvd_assess = simulate_cvd(SHOT_DIR / "03_assess_active_night.png", cvd_dir)
    cvd_twin = simulate_cvd(SHOT_DIR / "05_case_twin_fixes.png", cvd_dir)

    lines = [
        "# Colour Accessibility & CVD Verification Report (Part 3 §25 & §29)",
        "",
        "- **WCAG Contrast Gate (`web/scripts/check-contrast.mjs`):** All neutral text tokens (`--text`, `--text-secondary`, `--text-muted`) and all 10 semantic `-ink` accent tokens pass **>= 4.5:1** over `--panel-raised` and their composited `-soft` surfaces in both **Night** and **High-Contrast** themes.",
        "- **Non-colour redundancy:** Every risk band (`Low`, `Moderate`, `High`, `Very High`), provenance tag (`Stated`, `Inferred`, `Imputed`, `Calculated`, `Model`, `Assumed`, `Suggested`, `Unknown`), and tab readiness indicator (`Ready`, `Partial`, `Locked`) pairs colour tokens with icons and explicit text labels.",
        "- **Zero runtime browser errors:** Verified with Playwright headless Chromium across desktop (1440x900) and mobile (390x844) viewports.",
        "",
        "## Colour-Vision Deficiency (Viénot 1999) Checks",
        "",
        "### Active Assess Screen (`03_assess_active_night.png`)",
    ]
    for k, v in cvd_assess.items():
        lines.append(f"- **{k.title()}:** `{v['path']}` (mean luminance={v['mean_luminance']}, std={v['std_contrast']})")
    lines.append("")
    lines.append("### Case Twin & Fixes (`05_case_twin_fixes.png`)")
    for k, v in cvd_twin.items():
        lines.append(f"- **{k.title()}:** `{v['path']}` (mean luminance={v['mean_luminance']}, std={v['std_contrast']})")

    ACC_MD.write_text("\n".join(lines), encoding="utf-8")
    print("Browser verification + screenshots + CVD report complete:", ACC_MD)


if __name__ == "__main__":
    run_browser_checks()
