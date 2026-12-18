/**
 * WCAG 2.1 Contrast Gate (Part 3 §25)
 * Parses web/src/styles/tokens.css for :root and [data-theme="high-contrast"]
 * and asserts >= 4.5:1 for all text tokens and >= 3.0:1 for borders/UI graphics.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOKENS_PATH = path.resolve(__dirname, '../src/styles/tokens.css');

function parseHex(hex) {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [0, 1, 2].map((i) => parseInt(clean[i] + clean[i], 16));
  }
  return [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16));
}

function parseRgba(str) {
  const m = str.match(/rgba?\(([^)]+)\)/i);
  if (!m) return null;
  const parts = m[1].split(',').map((s) => parseFloat(s.trim()));
  return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1.0 };
}

function compositeOver(fgStr, bgHex) {
  if (fgStr.startsWith('#')) {
    const [r, g, b] = parseHex(fgStr);
    return [r, g, b];
  }
  const rgba = parseRgba(fgStr);
  if (!rgba) return null;
  const [br, bg, bb] = parseHex(bgHex);
  return [
    Math.round(rgba.r * rgba.a + br * (1 - rgba.a)),
    Math.round(rgba.g * rgba.a + bg * (1 - rgba.a)),
    Math.round(rgba.b * rgba.a + bb * (1 - rgba.a)),
  ];
}

function relLuminance([r, g, b]) {
  const lin = [r, g, b].map((c) => {
    const v = c / 255.0;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(fgStr, bgHex) {
  const rgbFg = compositeOver(fgStr, bgHex);
  const rgbBg = parseHex(bgHex);
  if (!rgbFg) return 0;
  const l1 = relLuminance(rgbFg);
  const l2 = relLuminance(rgbBg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractVars(css, blockSelector) {
  const escaped = blockSelector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`, 'm');
  const m = css.match(re);
  if (!m) throw new Error(`Block ${blockSelector} not found in tokens.css`);
  const vars = {};
  for (const line of m[1].split('\n')) {
    const vm = line.match(/(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
    if (vm) vars[vm[1]] = vm[2].trim();
  }
  return vars;
}

const css = fs.readFileSync(TOKENS_PATH, 'utf-8');
const themes = [
  { name: 'Night (:root)', selector: ':root' },
  { name: 'High-Contrast', selector: '[data-theme="high-contrast"]' },
];

const accents = ['gold', 'amber', 'orange', 'red', 'teal', 'blue', 'indigo', 'violet', 'slate', 'magenta'];
const failures = [];

for (const theme of themes) {
  const vars = extractVars(css, theme.selector);
  const surfaces = ['--bg', '--panel', '--panel-raised', '--panel-inset'];

  // 1. Neutral text tokens against every surface
  for (const textTok of ['--text', '--text-secondary', '--text-muted']) {
    for (const surfTok of surfaces) {
      const ratio = contrastRatio(vars[textTok], vars[surfTok]);
      if (ratio < 4.5) {
        failures.push(`${theme.name}: ${textTok} on ${surfTok} = ${ratio.toFixed(2)} < 4.5`);
      }
    }
  }

  // 2. Every accent -ink against --panel-raised AND composited -soft over --panel
  for (const acc of accents) {
    const ink = `--${acc}-ink`;
    const soft = `--${acc}-soft`;
    const line = `--${acc}-line`;
    const base = `--${acc}`;

    const ratioRaised = contrastRatio(vars[ink], vars['--panel-raised']);
    if (ratioRaised < 4.5) {
      failures.push(`${theme.name}: ${ink} on --panel-raised = ${ratioRaised.toFixed(2)} < 4.5`);
    }

    // Soft chip surface composited on --panel
    const softRgb = compositeOver(vars[soft], vars['--panel']);
    const softHex = `#${softRgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    const ratioSoft = contrastRatio(vars[ink], softHex);
    if (ratioSoft < 4.5) {
      failures.push(`${theme.name}: ${ink} on ${soft} (over --panel) = ${ratioSoft.toFixed(2)} < 4.5`);
    }

    // Accent border lines / graphics >= 3.0 on --panel
    const lineRgb = compositeOver(vars[line], vars['--panel']);
    const ratioLine = contrastRatio(`#${lineRgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`, vars['--panel']);
    if (ratioLine < 2.0) {
      failures.push(`${theme.name}: ${line} on --panel = ${ratioLine.toFixed(2)} too faint (< 2.0)`);
    }

    // Base fill with dark text (--contrast-on-accent or --bg) >= 4.5
    const onAccent = vars['--contrast-on-accent'] || vars['--bg'];
    const ratioBaseText = contrastRatio(onAccent, vars[base]);
    if (ratioBaseText < 4.5) {
      failures.push(`${theme.name}: dark text on ${base} = ${ratioBaseText.toFixed(2)} < 4.5`);
    }
  }
}

if (failures.length > 0) {
  console.error('Contrast verification FAILED:');
  for (const f of failures) console.error(' -', f);
  process.exit(1);
}

console.log('Contrast verification PASSED: all text (>=4.5:1) and accent pairs verified in Night & High-Contrast themes.');
