import { describe, expect, it } from 'vitest';
import { formatINR, formatLakhs, riskColor, riskLevelLabel } from '../utils/format.js';
import { buildScatterCaption, buildWhatIfCaption, verifyCaptionNumbers } from '../utils/captions.js';

describe('format utils', () => {
  it('formats INR and Lakhs accurately', () => {
    expect(formatINR(1000000)).toBe('₹10.00 L');
    expect(formatINR(42000)).toBe('₹42,000');
    expect(formatLakhs(250000)).toBe('₹2.50 L');
  });

  it('maps risk score colors and labels without relying on color alone', () => {
    expect(riskColor(88)).toBe('#E5484D');
    expect(riskLevelLabel(88)).toBe('High Risk');
    expect(riskColor(65)).toBe('#E8B923');
    expect(riskLevelLabel(65)).toBe('Elevated');
    expect(riskColor(30)).toBe('#9CA3AF');
    expect(riskLevelLabel(30)).toBe('Moderate / Low');
  });
});

describe('caption builders & traceability', () => {
  it('builds traceable what-if and scatter captions', () => {
    const wi = { before: { risk_score: 88 }, after_config_authoritative: { risk_score: 54 } };
    const cap = buildWhatIfCaption(wi);
    expect(cap).toContain('88');
    expect(cap).toContain('54');
    expect(verifyCaptionNumbers(cap, [88, 54, -34, 34])).toBe(true);

    const budgetRes = {
      budget_inr: 1000000,
      scatter: { quick_win_avoided_share_pct: 64.5, quick_win_budget_share_pct: 31.2 },
    };
    const sc = buildScatterCaption(budgetRes);
    expect(sc).toContain('64.5%');
    expect(sc).toContain('31.2%');
  });
});
