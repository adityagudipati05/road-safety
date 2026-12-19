import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function LadderStrip({ spec }) {
  const lad = spec?.ladders?.[0];
  if (!lad) {
    return (
      <div data-testid="sim-F10-ladder" className="rounded-xl border border-borderTone bg-panel p-3.5 text-xs text-textSecondary">
        No curve deceleration ladder required (straight alignment or drop &le; 5 km/h).
      </div>
    );
  }

  return (
    <div data-testid="sim-F10-ladder" className="space-y-2 rounded-xl border border-borderTone bg-panel p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-textPrimary">
          Deceleration Ladder ({lad.approach_kmh} &rarr; {lad.target_kmh} km/h)
        </span>
        <TagChip tag="Suggested" />
      </div>

      <div className="h-2.5 w-full rounded-full" style={{ background: 'var(--grad-risk)' }} />

      <div className="flex flex-wrap gap-1.5">
        {(lad.steps || []).map((st, idx) => (
          <div key={idx} className="rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1.5">
            <div className="font-bold text-textPrimary">~{st.at_m_before} m &middot; {st.kmh} km/h</div>
            <div className="text-[11px] text-textSecondary">{st.cue}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-borderTone pt-2 text-[11px]">
        <span className="text-redDanger-ink">
          Panic-braking decel required: <strong>{lad.panic_decel_mps2} m/s&sup2;</strong> vs Stepped warning: <strong>{lad.stepped_decel_mps2} m/s&sup2;</strong>
        </span>
        <span className="text-blueGeom-ink">
          Dry: <strong>{lad.distance_m?.dry} m</strong> &middot; Monsoon: <strong>{lad.distance_m?.wet} m</strong> (+{lad.monsoon_extra_m} m)
        </span>
      </div>
    </div>
  );
}
