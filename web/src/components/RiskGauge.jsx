import React from 'react';
import { riskColor, riskLevelLabel } from '../utils/format.js';

export function RiskGauge({ score = 0, prob = 0, label = 'Risk Score' }) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const color = riskColor(clamped);
  const angle = -180 + (clamped / 100) * 180;
  const rad = (angle * Math.PI) / 180;
  const cx = 100;
  const cy = 95;
  const r = 72;
  const nx = cx + r * Math.cos(rad);
  const ny = cy + r * Math.sin(rad);

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 200 115" className="w-48" role="img" aria-label={`${label}: ${clamped} out of 100`}>
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="#27272A"
          strokeWidth="14"
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${nx.toFixed(1)} ${ny.toFixed(1)}`}
          fill="none"
          stroke={color}
          strokeWidth="14"
          strokeLinecap="round"
        />
        <circle cx={nx} cy={ny} r="5" fill="#E6E8EB" />
        <text x={cx} y={cy - 18} textAnchor="middle" fill="#E6E8EB" fontSize="28" fontWeight="700">
          {clamped}
        </text>
        <text x={cx} y={cy + 2} textAnchor="middle" fill="#9CA3AF" fontSize="11">
          / 100 ({(Number(prob || 0) * 100).toFixed(1)}% FS prob)
        </text>
      </svg>
      <span
        className="mt-1 rounded-full px-2.5 py-0.5 text-xs font-medium"
        style={{ backgroundColor: `${color}22`, color }}
      >
        {riskLevelLabel(clamped)}
      </span>
    </div>
  );
}
