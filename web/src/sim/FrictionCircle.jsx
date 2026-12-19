import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function FrictionCircle({ telemetry, spec }) {
  const sc = spec?.scenario || {};
  const g = Number(spec?.physics?.gravity_mps2 ?? 9.81);
  const fAvail = sc.season === 'monsoon' || sc.weather === 'rain' ? Number(spec?.physics?.friction?.wet ?? 0.1) : Number(spec?.physics?.friction?.dry ?? 0.15);
  const maxA = Math.max(0.5, g * fAvail);
  const rSvg = 34;
  const dx = Math.max(-rSvg, Math.min(rSvg, ((telemetry.aLat || 0) / maxA) * rSvg));
  const dy = Math.max(-rSvg, Math.min(rSvg, (-(telemetry.aLong || 0) / maxA) * rSvg));

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-borderTone bg-panel p-3.5 text-xs">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-textPrimary">Friction Circle</span>
          <TagChip tag="Assumed" />
        </div>
        <div className={telemetry.skidWarn ? 'font-bold text-redDanger-ink' : 'text-tealSafe-ink'}>
          {telemetry.gripRatio}% grip used ({sc.season === 'monsoon' ? 'Wet f' : 'Dry f'}={fAvail})
        </div>
        {telemetry.rolloverWarn && <div className="font-semibold text-redDanger-ink">Truck rollover threshold exceeded</div>}
      </div>

      <svg width="84" height="84" viewBox="0 0 84 84" className="shrink-0 rounded-full bg-panelInset" role="img" aria-label="Friction circle usage gauge">
        <circle cx="42" cy="42" r={rSvg} fill="none" stroke="var(--border-strong)" strokeWidth="2" />
        <circle cx="42" cy="42" r={rSvg * 0.8} fill="none" stroke="var(--amber)" strokeDasharray="3 3" strokeWidth="1" />
        <line x1="42" y1="6" x2="42" y2="78" stroke="var(--border)" strokeWidth="1" />
        <line x1="6" y1="42" x2="78" y2="42" stroke="var(--border)" strokeWidth="1" />
        <circle cx={42 + dx} cy={42 + dy} r="5" fill={telemetry.skidWarn ? 'var(--red)' : 'var(--teal)'} />
      </svg>
    </div>
  );
}
