import React, { useId } from 'react';
import { riskBand } from '../utils/format.js';

export function RiskGauge({
  score = 0,
  prob = 0,
  p10 = null,
  p90 = null,
  thresholds = null,
  label = 'Risk Score',
}) {
  const gradId = useId();
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const band = riskBand(clamped, thresholds);
  const angle = -180 + (clamped / 100) * 180;
  const rad = (angle * Math.PI) / 180;
  const cx = 100;
  const cy = 95;
  const r = 72;
  const nx = cx + r * Math.cos(rad);
  const ny = cy + r * Math.sin(rad);

  const probPct = (Number(prob || 0) * 100).toFixed(1);
  const hasInterval = p10 != null && p90 != null;

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 200 116" className="w-48" role="img" aria-label={`${label}: ${clamped} out of 100 (${band.label})`}>
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--teal)" />
            <stop offset="45%" stopColor="var(--amber)" />
            <stop offset="72%" stopColor="var(--orange)" />
            <stop offset="100%" stopColor="var(--red)" />
          </linearGradient>
        </defs>
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="var(--border)"
          strokeWidth="14"
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${nx.toFixed(1)} ${ny.toFixed(1)}`}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="14"
          strokeLinecap="round"
        />
        <circle cx={nx} cy={ny} r="5.5" fill="var(--text)" stroke="var(--bg)" strokeWidth="1.5" />
        <text x={cx} y={cy - 18} textAnchor="middle" fill="var(--text)" fontSize="28" fontWeight="700">
          {clamped}
        </text>
        <text x={cx} y={cy + 2} textAnchor="middle" fill="var(--text-secondary)" fontSize="11">
          / 100 ({probPct}% FS prob)
        </text>
      </svg>

      <span className={`mt-1 inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-xs font-semibold ${band.softClass}`}>
        <span>{band.label}</span>
      </span>

      {hasInterval && (
        <div className="mt-1.5 text-[11px] text-violetSim-ink">
          Uncertainty p10–p90: {(Number(p10) * 100).toFixed(1)}% – {(Number(p90) * 100).toFixed(1)}%
        </div>
      )}
    </div>
  );
}
