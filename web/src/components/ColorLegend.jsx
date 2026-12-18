import React from 'react';
import { TagChip } from './TagChip.jsx';

const RISK_BANDS = [
  { label: 'Low (0–39)', cls: 'bg-tealSafe-soft border-tealSafe-line text-tealSafe-ink' },
  { label: 'Moderate (40–59)', cls: 'bg-amberAccent-soft border-amberAccent-line text-amberAccent-ink' },
  { label: 'High (60–79)', cls: 'bg-orangeAccent-soft border-orangeAccent-line text-orangeAccent-ink' },
  { label: 'Very High (80–100)', cls: 'bg-redDanger-soft border-redDanger-line text-redDanger-ink' },
];

export function ColorLegend({ compact = false }) {
  return (
    <div className="space-y-3 text-xs">
      <div>
        <div className="mb-1.5 font-semibold text-textSecondary">Risk Severity Scale</div>
        <div className="flex flex-wrap gap-1.5">
          {RISK_BANDS.map((b) => (
            <span key={b.label} className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${b.cls}`}>
              {b.label}
            </span>
          ))}
        </div>
      </div>

      {!compact && (
        <>
          <div>
            <div className="mb-1.5 font-semibold text-textSecondary">Provenance Tags</div>
            <div className="flex flex-wrap gap-1.5">
              {['Stated', 'Inferred', 'Imputed', 'Calculated', 'Model', 'Assumed', 'Suggested', 'Unknown'].map((t) => (
                <TagChip key={t} tag={t} />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[11px] text-textSecondary">
            <div><span className="font-semibold text-blueGeom-ink">Blue:</span> Geometry & Safe Speed</div>
            <div><span className="font-semibold text-indigoMl-ink">Indigo:</span> Trained ML Variants</div>
            <div><span className="font-semibold text-violetSim-ink">Violet:</span> What-If & Imputed</div>
            <div><span className="font-semibold text-magentaSurface-ink">Magenta:</span> Surface & Potholes</div>
            <div><span className="font-semibold text-tealSafe-ink">Teal:</span> Fix Gain & Ready</div>
            <div><span className="font-semibold text-gold-ink">Gold:</span> Selection, ₹ Cost & Assumed</div>
          </div>
        </>
      )}
    </div>
  );
}
