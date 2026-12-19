import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

function SingleStoppingRow({ label, badgeClass, tel, scaleMax }) {
  const reactM = tel.reactionDistM || 0;
  const brakeM = tel.brakingDistM || 0;
  const stopM = tel.stopDistM || reactM + brakeM;
  const visM = tel.visM || 1;
  const overrun = stopM > visM;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className={badgeClass}>{label}: Stop {stopM} m vs Vis {visM} m</span>
        <span className={overrun ? 'font-semibold text-redDanger-ink' : 'font-semibold text-tealSafe-ink'}>
          {overrun ? `Overrun ${Math.round(stopM - visM)} m` : `${Math.round(visM - stopM)} m margin`}
        </span>
      </div>
      <div className="relative h-3 w-full overflow-hidden rounded-full bg-panelInset">
        <div className="flex h-full">
          <div style={{ width: `${Math.min(100, (reactM / scaleMax) * 100)}%`, backgroundColor: 'var(--amber)' }} />
          <div style={{ width: `${Math.min(100, (brakeM / scaleMax) * 100)}%`, backgroundColor: overrun ? 'var(--red)' : 'var(--blue)' }} />
        </div>
        <div
          title={`Visible range ${visM} m`}
          className="absolute bottom-0 top-0 w-0.5 bg-tealSafe"
          style={{ left: `${Math.min(99, (visM / scaleMax) * 100)}%` }}
        />
      </div>
    </div>
  );
}

export function StoppingBar({ telemetry, splitTelemetry = null, viewMode = 'current' }) {
  const cur = splitTelemetry?.current || telemetry;
  const prop = splitTelemetry?.proposed;
  const isSplit = viewMode === 'split' && prop != null;

  if (isSplit) {
    const scaleMax = Math.max(cur.visM || 1, cur.stopDistM || 0, prop.visM || 1, prop.stopDistM || 0, 100);
    const marginCur = Math.round((cur.visM || 0) - (cur.stopDistM || 0));
    const marginProp = Math.round((prop.visM || 0) - (prop.stopDistM || 0));
    const marginDelta = marginProp - marginCur;
    const badgeClass = marginDelta > 0 ? 'bg-tealSafe-soft text-tealSafe-ink' : marginDelta < 0 ? 'bg-redDanger-soft text-redDanger-ink' : 'bg-panelInset text-textMuted';

    return (
      <div data-testid="sim-F12-stoppingbar" className="space-y-2 rounded-xl border border-borderTone bg-panel p-3.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-textPrimary">Stopping Distance vs Visibility</span>
          <div className="flex items-center gap-1.5">
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${badgeClass}`}>
              {marginDelta >= 0 ? `+${marginDelta}` : marginDelta} m margin
            </span>
            <TagChip tag="Assumed" />
          </div>
        </div>
        <SingleStoppingRow label="BEFORE" badgeClass="font-semibold text-redDanger-ink" tel={cur} scaleMax={scaleMax} />
        <SingleStoppingRow label="AFTER" badgeClass="font-semibold text-tealSafe-ink" tel={prop} scaleMax={scaleMax} />
      </div>
    );
  }

  const reactM = telemetry.reactionDistM || 0;
  const brakeM = telemetry.brakingDistM || 0;
  const stopM = telemetry.stopDistM || reactM + brakeM;
  const visM = telemetry.visM || 1;
  const overrun = stopM > visM;
  const scaleMax = Math.max(visM, stopM, 100);

  return (
    <div data-testid="sim-F12-stoppingbar" className="space-y-2 rounded-xl border border-borderTone bg-panel p-3.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-textPrimary">
          Stopping Distance ({stopM} m = {reactM} m react + {brakeM} m brake) vs Visibility ({visM} m)
        </span>
        <TagChip tag="Assumed" />
      </div>

      <div className="relative h-4 w-full overflow-hidden rounded-full bg-panelInset">
        <div className="flex h-full">
          <div style={{ width: `${Math.min(100, (reactM / scaleMax) * 100)}%`, backgroundColor: 'var(--amber)' }} />
          <div style={{ width: `${Math.min(100, (brakeM / scaleMax) * 100)}%`, backgroundColor: overrun ? 'var(--red)' : 'var(--blue)' }} />
        </div>
        <div
          title={`Visible range ${visM} m`}
          className="absolute bottom-0 top-0 w-0.5 bg-tealSafe"
          style={{ left: `${Math.min(99, (visM / scaleMax) * 100)}%` }}
        />
      </div>

      <div className={`text-[11px] font-semibold ${overrun ? 'text-redDanger-ink' : 'text-tealSafe-ink'}`}>
        {overrun ? `Overruns visible range by ${Math.round(stopM - visM)} m` : `Stops with ${Math.round(visM - stopM)} m margin inside visible range`}
      </div>
    </div>
  );
}
