import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function CrossSectionView({ twin, activeFixIds = [] }) {
  if (!twin) return null;
  const road = twin.road || {};
  const widthM = road.carriageway_width_m != null ? Number(road.carriageway_width_m) : null;
  const shWidthM = road.shoulder_width_m != null ? Number(road.shoulder_width_m) : null;
  const shPaved = Boolean(road.shoulder_paved) || activeFixIds.includes('shoulder_paving');
  const ePct = twin.geometry?.superelevation_pct != null ? Number(twin.geometry.superelevation_pct) : null;
  const tiltDeg = twin.geometry?.is_curve && ePct != null ? -Math.min(7, ePct * 0.7) : 0;
  const surface = twin.surface?.recommended_surface;
  const irc = twin.irc64;

  const isConcrete = surface?.id === 'concrete';
  const isHFST = surface?.id === 'high_friction_surfacing' || activeFixIds.includes('high_friction_surfacing');
  const topLayerColor = isConcrete ? 'var(--slate)' : isHFST ? 'var(--amber)' : 'var(--canvas-asphalt)';

  return (
    <div className="rounded-xl border border-borderTone bg-panel p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-textPrimary">
            3. Cross-Section (Front Slice)
          </h4>
          <p className="text-[11px] text-textSecondary">
            {irc?.irc64_tier_label || road.lane_config || 'Width unknown'} · Banking {ePct != null ? `${ePct.toFixed(1)}%` : 'Unknown'}
          </p>
        </div>
        <TagChip tag="Calculated" />
      </div>

      <svg viewBox="0 0 360 155" className="w-full rounded-lg bg-panelInset" role="img" aria-label="Cross-section slice showing carriageway, shoulders, and pavement layers">
        <g transform={`translate(180, 82) rotate(${tiltDeg}) translate(-180, -82)`}>
          <rect x="25" y="76" width="52" height="14" fill={shPaved ? 'var(--slate)' : 'var(--canvas-shoulder)'} rx="2" />
          <rect x="283" y="76" width="52" height="14" fill={shPaved ? 'var(--slate)' : 'var(--canvas-shoulder)'} rx="2" />

          <rect x="77" y="96" width="206" height="14" fill="var(--border)" />
          <rect x="77" y="86" width="206" height="10" fill="var(--border-strong)" />
          <rect x="77" y="74" width="206" height="12" fill={topLayerColor} />

          <line x1="180" y1="74" x2="180" y2="86" stroke="var(--gold)" strokeWidth="2.5" />

          <text x="180" y="64" textAnchor="middle" fill="var(--text)" fontSize="10.5" fontWeight="600">
            {widthM != null ? `Carriageway ${widthM.toFixed(2)} m` : 'Carriageway width unknown'}
          </text>
          <text x="51" y="68" textAnchor="middle" fill="var(--text-secondary)" fontSize="9">
            {shWidthM != null ? `${shWidthM.toFixed(1)}m ` : ''}{road.shoulder_paved != null ? (shPaved ? 'Paved' : 'Earthen') : 'Unknown'}
          </text>
          <text x="309" y="68" textAnchor="middle" fill="var(--text-secondary)" fontSize="9">
            {shWidthM != null ? `${shWidthM.toFixed(1)}m ` : ''}{road.shoulder_paved != null ? (shPaved ? 'Paved' : 'Earthen') : 'Unknown'}
          </text>
        </g>

        <text x="180" y="132" textAnchor="middle" fill="var(--magenta-ink)" fontSize="9.5" fontWeight="600">
          Surface advice: {surface?.name || road.surface_type || 'Unknown'}
        </text>
        <text x="180" y="146" textAnchor="middle" fill={irc?.narrow_tarmac_conflict ? 'var(--red-ink)' : 'var(--text-secondary)'} fontSize="9">
          IRC:64 Friction {irc?.friction_index ?? '-'} {irc?.narrow_tarmac_conflict ? '· Narrow tarmac + tractors/trucks' : ''}
        </text>
      </svg>
    </div>
  );
}
