import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function LongProfileView({ twin }) {
  if (!twin) return null;
  const grad = Number(twin.geometry.max_gradient_pct ?? 1.5);
  const blindCrest = Boolean(twin.geometry.blind_crest);
  const lengthM = Math.round((twin.road.length_km || 1) * 1000);

  // Synthesize gentle sinusoid + crest from max_gradient_pct & blind_crest (tagged Assumed)
  const pts = [];
  const w = 320;
  const baseY = 98;
  const amp = Math.min(48, 8 + grad * 5.2);
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const x = 22 + t * w;
    const crestBump = blindCrest ? amp * Math.exp(-Math.pow((t - 0.52) / 0.18, 2)) : 0;
    const wave = (amp * 0.45) * Math.sin(t * Math.PI * 1.4);
    const y = baseY - crestBump - Math.max(-18, wave);
    pts.push({ x, y, t });
  }
  const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const fillPoly = `22,128 ${poly} 342,128`;

  return (
    <div className="rounded-xl border border-zinc-800 bg-[#151515] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#E6E8EB]">
            2. Longitudinal Profile (Synthetic)
          </h4>
          <p className="text-[11px] text-[#9CA3AF]">
            Max gradient {grad.toFixed(1)}% · {blindCrest ? 'Blind crest glare zone' : 'Clear vertical sightline'}
          </p>
        </div>
        <TagChip tag={twin.geometry.long_profile_tag || 'Assumed'} />
      </div>

      <svg viewBox="0 0 360 155" className="w-full rounded-lg bg-[#0C0D0F]" role="img" aria-label="Synthetic longitudinal elevation profile">
        {/* Subtle horizontal grid */}
        {[40, 75, 110].map((gy) => (
          <line key={gy} x1="22" y1={gy} x2="342" y2={gy} stroke="#1F2937" strokeWidth="1" />
        ))}

        <polygon points={fillPoly} fill="rgba(232, 185, 35, 0.10)" />
        <polyline points={poly} fill="none" stroke="#E8B923" strokeWidth="2.5" strokeLinejoin="round" />

        {blindCrest && (
          <g>
            <rect x="145" y="24" width="90" height="96" rx="6" fill="rgba(229, 72, 77, 0.14)" stroke="#E5484D" strokeDasharray="4 3" />
            <text x="190" y="38" textAnchor="middle" fill="#FCA5A5" fontSize="9.5" fontWeight="600">
              Blind Crest / Glare
            </text>
          </g>
        )}

        {grad >= 5 && (
          <text x="275" y="45" fill="#FDE68A" fontSize="9.5" fontWeight="600">
            Steep {grad.toFixed(1)}%
          </text>
        )}

        <text x="22" y="144" fill="#9CA3AF" fontSize="9.5">0 m</text>
        <text x="180" y="144" textAnchor="middle" fill="#9CA3AF" fontSize="9.5">Distance along stretch</text>
        <text x="342" y="144" textAnchor="end" fill="#9CA3AF" fontSize="9.5">{lengthM} m</text>
      </svg>

      <p className="mt-1.5 text-[11px] text-[#9CA3AF]">
        Synthesized from gradient &amp; blind-crest flag (no DEM/LiDAR elevation in dataset).
      </p>
    </div>
  );
}
