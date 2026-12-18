import React from 'react';
import { TagChip } from './TagChip.jsx';

function RoadRibbonSVG({ title, treatments, lit, shoulderPaved, isCurve, radius, safeSpeed, postedSpeed, badge, isAfter }) {
  const studPositions = [];
  const spacing = isCurve ? 18 : 34;
  for (let x = 25; x < 315; x += spacing) {
    studPositions.push(x);
  }
  const hasStuds = treatments.has_solar_studs;
  const hasChevrons = treatments.has_chevrons;
  const hasRumble = treatments.has_rumble_strips;
  const hasSigns = treatments.has_speed_signs;

  const curveOffset = isCurve ? -26 : 0;
  const roadPath = isCurve
    ? 'M 15 95 Q 170 40 325 95'
    : 'M 15 80 L 325 80';

  return (
    <div className={`rounded-xl border p-3 ${isAfter ? 'border-[#E8B923]/60 bg-[#171612]' : 'border-zinc-800 bg-[#151515]'}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-[#E6E8EB]">{title}</span>
        <span className="text-xs text-[#E8B923]">{badge}</span>
      </div>
      <svg viewBox="0 0 340 140" className="w-full rounded-lg bg-[#0D0E10]" role="img" aria-label={title}>
        {/* Shoulder */}
        <path
          d={roadPath}
          fill="none"
          stroke={shoulderPaved ? '#4B5563' : '#5C4632'}
          strokeWidth="52"
          strokeLinecap="butt"
        />
        {/* Carriageway */}
        <path d={roadPath} fill="none" stroke="#222428" strokeWidth="36" strokeLinecap="butt" />
        {/* Center dashed yellow line */}
        <path d={roadPath} fill="none" stroke="#E8B923" strokeWidth="2" strokeDasharray="10 8" />

        {/* Street lighting glow */}
        {lit &&
          [70, 170, 270].map((lx) => (
            <g key={lx}>
              <circle cx={lx} cy={isCurve ? 42 : 42} r="16" fill="rgba(255,240,180,0.14)" />
              <circle cx={lx} cy={isCurve ? 42 : 42} r="3" fill="#FDE68A" />
            </g>
          ))}

        {/* Rumble strips */}
        {hasRumble &&
          [45, 51, 57, 63].map((rx) => (
            <line key={rx} x1={rx} y1={isCurve ? 65 : 62} x2={rx} y2={isCurve ? 100 : 98} stroke="#E6E8EB" strokeWidth="2" />
          ))}

        {/* Road studs */}
        {hasStuds &&
          studPositions.map((sx) => {
            const sy = isCurve ? 82 + curveOffset * Math.sin(((sx - 15) / 310) * Math.PI) : 80;
            return (
              <g key={sx}>
                <circle cx={sx} cy={sy - 14} r="2.3" fill="#FFE99A" />
                <circle cx={sx} cy={sy} r="2.3" fill="#FFE99A" />
                <circle cx={sx} cy={sy + 14} r="2.3" fill="#FFE99A" />
              </g>
            );
          })}

        {/* Outer-bend chevrons */}
        {hasChevrons &&
          isCurve &&
          [110, 150, 190, 230].map((cx) => (
            <g key={cx} transform={`translate(${cx}, 38)`}>
              <rect x="-7" y="-7" width="14" height="14" rx="2" fill="#E8B923" />
              <text x="0" y="4" textAnchor="middle" fill="#0A0A0A" fontSize="11" fontWeight="700">
                ›
              </text>
            </g>
          ))}

        {/* Speed sign */}
        {hasSigns && (
          <g transform="translate(36, 118)">
            <circle cx="0" cy="0" r="11" fill="#FFFFFF" stroke="#E5484D" strokeWidth="3" />
            <text x="0" y="3.5" textAnchor="middle" fill="#0A0A0A" fontSize="9" fontWeight="700">
              {safeSpeed}
            </text>
          </g>
        )}

        <text x="12" y="18" fill="#9CA3AF" fontSize="10">
          {isCurve ? `Curve R=${Math.round(radius || 180)}m` : 'Straight section'} · Posted {postedSpeed} km/h
        </text>
      </svg>
    </div>
  );
}

export function BeforeAfterRoad({ twin, activeFixIds = [] }) {
  if (!twin) return null;
  const trBefore = twin.treatments || {};
  const trAfter = {
    has_chevrons: trBefore.has_chevrons || activeFixIds.includes('chevrons') || activeFixIds.includes('fog_dust_active_studs_and_close_chevrons'),
    has_solar_studs: trBefore.has_solar_studs || activeFixIds.includes('solar_studs') || activeFixIds.includes('reflective_studs') || activeFixIds.includes('fog_dust_active_studs_and_close_chevrons'),
    has_rumble_strips: trBefore.has_rumble_strips || activeFixIds.includes('rumble_strips') || activeFixIds.includes('speed_step_ladder'),
    has_speed_signs: trBefore.has_speed_signs || activeFixIds.includes('speed_signs_and_curve_warning') || activeFixIds.includes('speed_step_ladder'),
  };
  const litAfter = twin.road.street_lit || activeFixIds.includes('street_lighting_village');
  const shAfter = twin.road.shoulder_paved || activeFixIds.includes('shoulder_paving');
  const safe = twin.safe_speed?.dry_car?.recommended_safe_speed_kmh ?? twin.road.posted_speed_limit_kmh;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#E6E8EB]">Before vs. After Road View</h3>
        <div className="flex items-center gap-2">
          <TagChip tag="Calculated" />
          <TagChip tag="Suggested" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <RoadRibbonSVG
          title="Current Road Condition"
          treatments={trBefore}
          lit={twin.road.street_lit}
          shoulderPaved={twin.road.shoulder_paved}
          isCurve={twin.geometry.is_curve}
          radius={twin.geometry.effective_radius_m}
          safeSpeed={safe}
          postedSpeed={twin.road.posted_speed_limit_kmh}
          badge={`Risk ${twin.risk.risk_score}/100`}
          isAfter={false}
        />
        <RoadRibbonSVG
          title="Proposed Twin After Selected Fixes"
          treatments={trAfter}
          lit={litAfter}
          shoulderPaved={shAfter}
          isCurve={twin.geometry.is_curve}
          radius={twin.geometry.effective_radius_m}
          safeSpeed={safe}
          postedSpeed={twin.road.posted_speed_limit_kmh}
          badge={`${activeFixIds.length} active fix(es)`}
          isAfter={true}
        />
      </div>
    </div>
  );
}
