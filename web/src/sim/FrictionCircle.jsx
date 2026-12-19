import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function FrictionCircle({ telemetry, splitTelemetry = null, spec, viewMode = 'current' }) {
  const sc = spec?.scenario || {};
  const g = Number(spec?.physics?.gravity_mps2 ?? 9.81);
  const fAvail = sc.season === 'monsoon' || sc.weather === 'rain' ? Number(spec?.physics?.friction?.wet ?? 0.1) : Number(spec?.physics?.friction?.dry ?? 0.15);
  const maxA = Math.max(0.5, g * fAvail);
  const rSvg = 34;

  const cur = splitTelemetry?.current || telemetry;
  const prop = splitTelemetry?.proposed;
  const isSplit = viewMode === 'split' && prop != null;

  const clampOffset = (tel) => ({
    dx: Math.max(-rSvg, Math.min(rSvg, ((tel.aLat || 0) / maxA) * rSvg)),
    dy: Math.max(-rSvg, Math.min(rSvg, (-(tel.aLong || 0) / maxA) * rSvg)),
  });
  const curPt = clampOffset(cur);
  const propPt = prop ? clampOffset(prop) : null;
  const gripDelta = prop ? Math.round((prop.gripRatio || 0) - (cur.gripRatio || 0)) : 0;
  const deltaClass = gripDelta < 0 ? 'bg-tealSafe-soft text-tealSafe-ink' : gripDelta > 0 ? 'bg-redDanger-soft text-redDanger-ink' : 'bg-panelInset text-textMuted';

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-borderTone bg-panel p-3.5 text-xs">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-textPrimary">Friction Circle</span>
          <TagChip tag="Assumed" />
          {isSplit && (
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${deltaClass}`}>
              {gripDelta > 0 ? `+${gripDelta}` : gripDelta}% grip
            </span>
          )}
        </div>
        {isSplit ? (
          <>
            <div className={cur.skidWarn ? 'font-bold text-redDanger-ink' : 'text-textSecondary'}>
              Before: {cur.gripRatio}% grip {cur.skidWarn ? '(Skid risk)' : ''}
            </div>
            <div className={prop.skidWarn ? 'font-bold text-redDanger-ink' : 'font-semibold text-tealSafe-ink'}>
              After: {prop.gripRatio}% grip {prop.skidWarn ? '(Skid risk)' : ''}
            </div>
            {(cur.rolloverWarn || prop.rolloverWarn) && (
              <div className="font-semibold text-redDanger-ink">
                Rollover risk: Before {cur.rolloverWarn ? 'Yes' : 'No'} · After {prop.rolloverWarn ? 'Yes' : 'No'}
              </div>
            )}
          </>
        ) : (
          <>
            <div className={telemetry.skidWarn ? 'font-bold text-redDanger-ink' : 'text-tealSafe-ink'}>
              {telemetry.gripRatio}% grip used ({sc.season === 'monsoon' ? 'Wet f' : 'Dry f'}={fAvail})
            </div>
            {telemetry.rolloverWarn && <div className="font-semibold text-redDanger-ink">Truck rollover threshold exceeded</div>}
          </>
        )}
      </div>

      <svg width="84" height="84" viewBox="0 0 84 84" className="shrink-0 rounded-full bg-panelInset" role="img" aria-label="Friction circle usage gauge">
        <circle cx="42" cy="42" r={rSvg} fill="none" stroke="var(--border-strong)" strokeWidth="2" />
        <circle cx="42" cy="42" r={rSvg * 0.8} fill="none" stroke="var(--amber)" strokeDasharray="3 3" strokeWidth="1" />
        <line x1="42" y1="6" x2="42" y2="78" stroke="var(--border)" strokeWidth="1" />
        <line x1="6" y1="42" x2="78" y2="42" stroke="var(--border)" strokeWidth="1" />
        <circle cx={42 + curPt.dx} cy={42 + curPt.dy} r={isSplit ? '4.5' : '5'} fill={cur.skidWarn ? 'var(--red)' : isSplit ? 'var(--gold)' : 'var(--teal)'} />
        {isSplit && propPt && (
          <circle cx={42 + propPt.dx} cy={42 + propPt.dy} r="4.5" fill={prop.skidWarn ? 'var(--orange)' : 'var(--teal)'} stroke="var(--bg)" strokeWidth="1" />
        )}
      </svg>
    </div>
  );
}
