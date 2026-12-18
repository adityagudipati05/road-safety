/** Traceable plain-English chart caption builders (no invented statistics). */

import { formatLakhs } from './format.js';

export function buildWhatIfCaption(whatifResult) {
  if (!whatifResult) return '';
  if (whatifResult.caption) return whatifResult.caption;
  const b = whatifResult.before?.risk_score ?? 0;
  const a = whatifResult.after_config_authoritative?.risk_score ?? b;
  return `Estimated risk changes from ${b} to ${a} (${a - b >= 0 ? '+' : ''}${a - b} pts).`;
}

export function buildScatterCaption(budgetResult) {
  if (!budgetResult?.scatter) return '';
  const s = budgetResult.scatter;
  return `Quick-win stretches (top-left quadrant) deliver ${s.quick_win_avoided_share_pct}% of total reduction using ${s.quick_win_budget_share_pct}% of the ${formatLakhs(budgetResult.budget_inr)} budget.`;
}

export function verifyCaptionNumbers(caption, numbersList) {
  if (!caption) return true;
  const allowed = new Set(
    numbersList.flatMap((n) => {
      if (n == null || Number.isNaN(Number(n))) return [];
      const num = Number(n);
      return [String(num), String(Math.round(num)), num.toFixed(1), num.toFixed(2)];
    })
  );
  const found = caption.match(/\b\d+(?:\.\d+)?\b/g) || [];
  return found.every((token) => allowed.has(token));
}
