/** Formatting helpers and tag metadata for Road Safety Digital Twin */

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

export function riskColor(score) {
  if (score >= 80) return '#E5484D';
  if (score >= 55) return '#E8B923';
  return '#9CA3AF';
}

export function riskLevelLabel(score) {
  if (score >= 80) return 'High Risk';
  if (score >= 55) return 'Elevated';
  return 'Moderate / Low';
}

export const TAG_STYLES = {
  Measured: 'border border-zinc-500/70 bg-zinc-800/80 text-zinc-200',
  Calculated: 'border border-slate-400/70 bg-transparent text-slate-200',
  Assumed: 'border border-[#E8B923] bg-transparent text-[#E8B923]',
  Suggested: 'border border-[#E8B923] bg-[#E8B923] text-[#0A0A0A] font-semibold',
};
