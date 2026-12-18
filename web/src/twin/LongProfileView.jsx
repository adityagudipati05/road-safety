import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function LongProfileView({ twin }) {
  if (!twin) return null;
  const gradRaw = twin.geometry?.max_gradient_pct;
  const hasGrad = gradRaw != null;
  const grad = hasGrad ? Number(gradRaw) : 0;
  const blindCrest = Boolean(twin.geometry?.blind_crest);
  const lengthM = twin.road?.length_km != null ? Math.round(Number(twin.road.length_km) * 1000) : null;

  if (!hasGrad && !blindCrest) {
    return (
      <div className="flex flex-col justify-between rounded-xl border border-borderTone bg-panel p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-textPrimary">
            2. Longitudinal Profile
          </h4>
          <TagChip tag="Unknown" />
        </div>
        <div className="rounded-lg border border-dashed border-borderStrong bg-panelInset p-6 text-center text-xs text-textSecondary">
          Gradient % and blind-crest status were not stated. Describe slope or crest visibility in chat to draw the schematic.
        </div>
      </div>
    );
  }

  const pts = [];
  const w = 320;
  const baseY = 105;
  const risePx = Math.min(48, grad * 5.0);
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const x = 22 + t * w;
    const crestBump = blindCrest ? Math.max(18, risePx) * Math.exp(-Math.pow((t - 0.52) / 0.16, 2)) : 0;
    const linearSlope = risePx * t;
    const y = baseY - crestBump - (blindCrest ? 0 : linearSlope * 0.7);
    pts.push({ x, y });
  }
  const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const fillPoly = `22,128 ${poly} 342,128`;

  return (
    <div className="rounded-xl border border-borderTone bg-panel p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-textPrimary">
            2. Longitudinal Schematic
          </h4>
          <p className="text-[11px] text-textSecondary">
            {hasGrad ? `Stated gradient ${grad.toFixed(1)}%` : 'Gradient not stated'} · {blindCrest ? 'Blind crest glare zone' : 'No blind crest stated'}
          </p>
        </div>
        <TagChip tag="Calculated" />
      </div>

      <svg viewBox="0 0 360 155" className="w-full rounded-lg bg-panelInset" role="img" aria-label="Schematic longitudinal profile from stated gradient">
        {[40, 75, 110].map((gy) => (
          <line key={gy} x1="22" y1={gy} x2="342" y2={gy} stroke="var(--gridline)" strokeWidth="1" />
        ))}

        <polygon points={fillPoly} fill="var(--blue-soft)" />
        <polyline points={poly} fill="none" stroke="var(--blue)" strokeWidth="2.5" strokeLinejoin="round" />

        {blindCrest && (
          <g>
            <rect x="145" y="24" width="90" height="96" rx="6" fill="var(--red-soft)" stroke="var(--red)" strokeDasharray="4 3" />
            <text x="190" y="38" textAnchor="middle" fill="var(--red-ink)" fontSize="9.5" fontWeight="600">
              Blind Crest / Glare
            </text>
          </g>
        )}

        {hasGrad && grad >= 5 && (
          <text x="275" y="45" fill="var(--amber-ink)" fontSize="9.5" fontWeight="600">
            Steep {grad.toFixed(1)}%
          </text>
        )}

        <text x="22" y="144" fill="var(--text-secondary)" fontSize="9.5">0 m</text>
        <text x="180" y="144" textAnchor="middle" fill="var(--text-secondary)" fontSize="9.5">Schematic from your stated gradient</text>
        <text x="342" y="144" textAnchor="end" fill="var(--text-secondary)" fontSize="9.5">{lengthM != null ? `${lengthM} m` : 'Length unknown'}</text>
      </svg>

      <p className="mt-1.5 text-[11px] text-textSecondary">
        Schematic from your stated gradient &amp; blind crest (no elevation survey in case).
      </p>
    </div>
  );
}
