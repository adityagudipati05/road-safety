import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function CrossSection({ section, scenario, inline = false, proposedFixes = [] }) {
  if (!section) return null;
  const tilt = section.type === 'curve' && section.superelevation_pct ? -Math.min(7, section.superelevation_pct * 0.7) : 0;
  const shPaved = Boolean(section.shoulder?.paved);
  const shPavedAfter = shPaved || proposedFixes.includes('shoulder_paving');
  const hfstAfter = section.surface?.type === 'bitumen_hfst' || proposedFixes.includes('high_friction_surfacing');

  return (
    <div
      data-testid="sim-F04-crosssection"
      className={
        inline
          ? 'w-full rounded-xl border border-borderTone bg-panel p-2.5 text-[11px]'
          : 'absolute right-3 top-3 hidden w-56 rounded-xl border border-borderStrong bg-panel/90 p-2.5 text-[11px] backdrop-blur sm:block'
      }
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-semibold text-textPrimary">Cross-Section ({section.lanes})</span>
        <TagChip tag="Calculated" />
      </div>
      <div className={inline ? 'flex items-center gap-3' : ''}>
        <svg viewBox="0 0 210 74" className={`${inline ? 'h-16 w-48 shrink-0' : 'w-full'} rounded bg-panelInset`} role="img" aria-label="Live cross-section inset">
          <g transform={`translate(105, 38) rotate(${tilt}) translate(-105, -38)`}>
            <rect x="10" y="34" width="32" height="10" fill={shPaved ? 'var(--slate)' : 'var(--canvas-shoulder)'} rx="2" />
            <rect x="168" y="34" width="32" height="10" fill={shPaved ? 'var(--slate)' : 'var(--canvas-shoulder)'} rx="2" />
            <rect x="42" y="32" width="126" height="12" fill="var(--canvas-asphalt)" />
            {section.median && <rect x="102" y="30" width="6" height="14" fill="var(--gold)" />}
            <circle cx={scenario?.vehicle === 'two_wheeler' ? 128 : 134} cy={27} r="4.5" fill="var(--gold)" />
          </g>
          <text x="105" y="14" textAnchor="middle" fill="var(--text)" fontSize="9.5" fontWeight="600">
            {section.width_m} m · {shPaved ? 'Paved' : 'Unpaved'} shoulder
          </text>
          <text x="105" y="64" textAnchor="middle" fill="var(--text-secondary)" fontSize="9">
            {section.surface?.type} ({section.surface?.condition}) · Bank {section.superelevation_pct ?? 0}%
          </text>
        </svg>
        {inline && (
          <div className="space-y-0.5 text-[11px] text-textSecondary">
            <div>
              <span className="font-semibold text-redDanger-ink">Before:</span> {section.surface?.type}, {shPaved ? 'paved' : 'unpaved'} shoulder
            </div>
            <div>
              <span className="font-semibold text-tealSafe-ink">After:</span> {hfstAfter ? 'bitumen_hfst' : section.surface?.type},{' '}
              {shPavedAfter ? 'paved' : 'unpaved'} shoulder
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
