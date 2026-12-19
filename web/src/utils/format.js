/** Formatting helpers, threshold-driven risk bands, and Part 3 token-only tag styles. */

export function formatINR(amount) {
  if (amount == null || Number.isNaN(Number(amount))) return '₹0';
  const n = Math.round(Number(amount));
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(2)} L`;
  return `₹${n.toLocaleString('en-IN')}`;
}

export function formatLakhs(amount) {
  if (amount == null || Number.isNaN(Number(amount))) return '₹0 L';
  return `₹${(Number(amount) / 100000).toFixed(2)} L`;
}

export function riskBand(score, thresholds = null) {
  const s = Number(score ?? 0);
  const rb = thresholds?.risk_bands || {};
  const lowMax = Number(rb.low_max ?? 39);
  const modMax = Number(rb.moderate_max ?? 59);
  const highMax = Number(rb.high_max ?? 79);

  if (s > highMax) {
    return {
      band: 'very_high',
      label: 'Very High Risk',
      cssVar: 'var(--red)',
      inkClass: 'text-redDanger-ink',
      softClass: 'bg-redDanger-soft border-redDanger-line text-redDanger-ink',
      icon: 'octagon',
    };
  }
  if (s > modMax) {
    return {
      band: 'high',
      label: 'High Risk',
      cssVar: 'var(--orange)',
      inkClass: 'text-orangeAccent-ink',
      softClass: 'bg-orangeAccent-soft border-orangeAccent-line text-orangeAccent-ink',
      icon: 'triangle',
    };
  }
  if (s > lowMax) {
    return {
      band: 'moderate',
      label: 'Moderate Risk',
      cssVar: 'var(--amber)',
      inkClass: 'text-amberAccent-ink',
      softClass: 'bg-amberAccent-soft border-amberAccent-line text-amberAccent-ink',
      icon: 'alert',
    };
  }
  return {
    band: 'low',
    label: 'Low Risk',
    cssVar: 'var(--teal)',
    inkClass: 'text-tealSafe-ink',
    softClass: 'bg-tealSafe-soft border-tealSafe-line text-tealSafe-ink',
    icon: 'check',
  };
}

export function riskColor(score, thresholds = null) {
  return riskBand(score, thresholds).cssVar;
}

export function riskLevelLabel(score, thresholds = null) {
  return riskBand(score, thresholds).label;
}

export const TAG_STYLES = {
  Stated: 'border border-gold-line bg-gold-soft text-gold-ink',
  Measured: 'border border-tealSafe-line bg-tealSafe-soft text-tealSafe-ink',
  Inferred: 'border border-slateCalc-line bg-slateCalc-soft text-slateCalc-ink',
  Calculated: 'border border-slateCalc-line bg-slateCalc-soft text-slateCalc-ink',
  Imputed: 'border border-dashed border-slateCalc-line bg-panelInset text-textSecondary',
  Assumed: 'border border-amberAccent-line bg-amberAccent-soft text-amberAccent-ink',
  Suggested: 'border border-gold bg-gold text-bg font-semibold',
  Model: 'border border-slateCalc-line bg-slateCalc-soft text-textPrimary',
  Unknown: 'border border-borderStrong bg-panelInset text-textMuted',
  'Unknown-confirmed': 'border border-borderStrong bg-panelInset text-textMuted',
};

export const TAB_ACCENTS = {
  assess: { text: 'text-gold-ink', border: 'border-gold', soft: 'bg-gold-soft' },
  twin: { text: 'text-gold-ink', border: 'border-gold', soft: 'bg-gold-soft' },
  night_visibility: { text: 'text-amberAccent-ink', border: 'border-amberAccent', soft: 'bg-amberAccent-soft' },
  safe_speed: { text: 'text-gold-ink', border: 'border-gold', soft: 'bg-gold-soft' },
  surface_defects: { text: 'text-amberAccent-ink', border: 'border-amberAccent', soft: 'bg-amberAccent-soft' },
  fixes_cost: { text: 'text-gold-ink', border: 'border-gold', soft: 'bg-gold-soft' },
  whatif: { text: 'text-gold-ink', border: 'border-gold', soft: 'bg-gold-soft' },
  severity: { text: 'text-redDanger-ink', border: 'border-redDanger', soft: 'bg-redDanger-soft' },
  budget: { text: 'text-gold-ink', border: 'border-gold', soft: 'bg-gold-soft' },
  simulation: { text: 'text-gold-ink', border: 'border-gold', soft: 'bg-gold-soft' },
  model_lab: { text: 'text-slateCalc-ink', border: 'border-slateCalc', soft: 'bg-slateCalc-soft' },
  about: { text: 'text-slateCalc-ink', border: 'border-slateCalc', soft: 'bg-slateCalc-soft' },
};
