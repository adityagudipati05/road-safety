import { describe, expect, it } from 'vitest';
import { formatINR, formatLakhs, riskBand, riskColor, riskLevelLabel, TAG_STYLES } from '../utils/format.js';
import { buildScatterCaption, buildWhatIfCaption, verifyCaptionNumbers } from '../utils/captions.js';

describe('format utils & Part 3 token bands', () => {
  it('formats INR and Lakhs accurately', () => {
    expect(formatINR(1000000)).toBe('₹10.00 L');
    expect(formatINR(42000)).toBe('₹42,000');
    expect(formatLakhs(250000)).toBe('₹2.50 L');
  });

  it('maps risk score to CSS var tokens and descriptive labels', () => {
    expect(riskColor(88)).toBe('var(--red)');
    expect(riskLevelLabel(88)).toBe('Very High Risk');
    expect(riskColor(65)).toBe('var(--orange)');
    expect(riskLevelLabel(65)).toBe('High Risk');
    expect(riskColor(45)).toBe('var(--amber)');
    expect(riskLevelLabel(45)).toBe('Moderate Risk');
    expect(riskColor(20)).toBe('var(--teal)');
    expect(riskLevelLabel(20)).toBe('Low Risk');
  });

  it('respects configurable thresholds for risk bands', () => {
    const custom = { risk_bands: { low_max: 29, moderate_max: 49, high_max: 69 } };
    expect(riskBand(72, custom).band).toBe('very_high');
    expect(riskBand(35, custom).band).toBe('moderate');
  });

  it('exposes all provenance styles using semantic tokens', () => {
    for (const tag of ['Stated', 'Inferred', 'Imputed', 'Calculated', 'Assumed', 'Suggested', 'Model', 'Unknown']) {
      expect(TAG_STYLES[tag]).toBeTruthy();
      expect(TAG_STYLES[tag]).not.toMatch(/#[0-9A-Fa-f]{3,8}/);
    }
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
