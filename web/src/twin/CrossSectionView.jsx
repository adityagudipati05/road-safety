import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function CrossSectionView({ twin, activeFixIds = [] }) {
  if (!twin) return null;
  const road = twin.road;
  const widthM = Number(road.carriageway_width_m || 7.0);
  const shWidthM = Number(road.shoulder_width_m ?? 1.0);
  const shPaved = Boolean(road.shoulder_paved) || activeFixIds.includes('shoulder_paving');
  const ePct = Number(twin.geometry.superelevation_pct ?? 2.5);
  const tiltDeg = twin.geometry.is_curve ? -Math.min(7, ePct * 0.7) : 0;
  const surface = twin.surface?.recommended_surface;
  const irc = twin.irc64;

  const isConcrete = surface?.id === 'concrete';
  const isHFST = surface?.id === 'high_friction_surfacing' || activeFixIds.includes('high_friction_surfacing');
  const topLayerColor = isConcrete ? '#9CA3AF' : isHFST ? '#B45309' : '#374151';

  return (
    <div className="rounded-xl border border-zinc-800 bg-[#151515] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#E6E8EB]">
            3. Cross-Section (Front Slice)
          </h4>
          <p className="text-[11px] text-[#9CA3AF]">
            {irc?.irc64_tier_label || road.lane_config} · Banking {ePct.toFixed(1)}%
          </p>
        </div>
        <TagChip tag="Suggested" />
      </div>

      <svg viewBox="0 0 360 155" className="w-full rounded-lg bg-[#0C0D0F]" role="img" aria-label="Cross-section slice showing carriageway, shoulders, and pavement layers">
        <g transform={`translate(180, 82) rotate(${tiltDeg}) translate(-180, -82)`}>
          {/* Left Shoulder */}
          <rect x="25" y="76" width="52" height="14" fill={shPaved ? '#4B5563' : '#785A3C'} rx="2" />
          {/* Right Shoulder */}
          <rect x="283" y="76" width="52" height="14" fill={shPaved ? '#4B5563' : '#785A3C'} rx="2" />

          {/* Pavement stack: Sub-base -> Base -> Top wearing course */}
          <rect x="77" y="96" width="206" height="14" fill="#44403C" />
          <rect x="77" y="86" width="206" height="10" fill="#57534E" />
          <rect x="77" y="74" width="206" height="12" fill={topLayerColor} />

          {/* Centerline */}
          <line x1="180" y1="74" x2="180" y2="86" stroke="#E8B923" strokeWidth="2.5" />

          {/* Dimension labels */}
          <text x="180" y="64" textAnchor="middle" fill="#E6E8EB" fontSize="10.5" fontWeight="600">
            Carriageway {widthM.toFixed(2)} m
          </text>
          <text x="51" y="68" textAnchor="middle" fill="#9CA3AF" fontSize="9">
            {shWidthM.toFixed(1)}m {shPaved ? 'Paved' : 'Earthen'}
          </text>
          <text x="309" y="68" textAnchor="middle" fill="#9CA3AF" fontSize="9">
            {shWidthM.toFixed(1)}m {shPaved ? 'Paved' : 'Earthen'}
          </text>
        </g>

        <text x="180" y="132" textAnchor="middle" fill="#E8B923" fontSize="9.5" fontWeight="600">
          Surface advice: {surface?.name || road.surface_type}
        </text>
        <text x="180" y="146" textAnchor="middle" fill={irc?.narrow_tarmac_conflict ? '#FCA5A5' : '#9CA3AF'} fontSize="9">
          IRC:64 Friction {irc?.friction_index ?? '-'} {irc?.narrow_tarmac_conflict ? '· Narrow tarmac + tractors/trucks' : ''}
        </text>
      </svg>
    </div>
  );
}
