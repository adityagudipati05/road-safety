import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function LongProfile({ spec, sM }) {
  if (!spec?.sections?.length) return null;
  const worldLen = Number(spec.world?.length_m || 1500);
  const w = 800;
  const h = 64;
  const toX = (m) => (m / worldLen) * w;

  let y = 42;
  const pts = [`0,${y}`];
  for (const sec of spec.sections) {
    const g = Number(sec.gradient_pct || 0);
    const dy = Math.max(-18, Math.min(18, -g * 1.4));
    if (sec.crest) {
      pts.push(`${Math.round(toX((sec.start_m + sec.end_m) * 0.5))},${Math.max(14, y - 16)}`);
    }
    y = Math.max(16, Math.min(54, y + dy));
    pts.push(`${Math.round(toX(sec.end_m))},${Math.round(y)}`);
  }

  return (
    <div data-testid="sim-F03-longprofile" className="rounded-xl border border-borderTone bg-panel p-3">
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-semibold text-textPrimary">Longitudinal Profile &amp; Crest Sync (Schematic)</span>
        <TagChip tag="Assumed" />
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-16 w-full rounded-lg bg-panelInset" role="img" aria-label="Longitudinal elevation schematic">
        {(spec.sections || []).map((sec) =>
          sec.crest ? (
            <rect
              key={sec.id}
              x={toX(sec.start_m)}
              y={4}
              width={Math.max(20, toX(sec.end_m) - toX(sec.start_m))}
              height={h - 8}
              fill="var(--red-soft)"
              stroke="var(--red)"
              strokeDasharray="4 3"
            />
          ) : null
        )}
        <polyline points={pts.join(' ')} fill="none" stroke="var(--blue)" strokeWidth="2.5" />
        <circle cx={toX(sM)} cy={32} r="5.5" fill="var(--gold)" stroke="var(--bg)" strokeWidth="1.5" />
      </svg>
    </div>
  );
}
