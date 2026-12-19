import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function StoppingBar({ telemetry }) {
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
