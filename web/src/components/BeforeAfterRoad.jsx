import React from 'react';
import { TagChip } from './TagChip.jsx';

function RoadRibbonSVG({ title, treatments, lit, shoulderPaved, isCurve, radius, safeSpeed, postedSpeed, badge, isAfter }) {
  const studPositions = [];
  const spacing = isCurve ? 18 : 34;
  for (let x = 25; x < 315; x += spacing) {
    studPositions.push(x);
  }
  const hasStuds = Boolean(treatments.has_solar_studs);
  const hasChevrons = Boolean(treatments.has_chevrons);
  const hasRumble = Boolean(treatments.has_rumble_strips);
  const hasSigns = Boolean(treatments.has_speed_signs);

  const curveOffset = isCurve ? -26 : 0;
  const roadPath = isCurve ? 'M 15 95 Q 170 40 325 95' : 'M 15 80 L 325 80';

  return (
    <div
      className={`rounded-xl border p-3 ${
        isAfter ? 'border-gold-line bg-gold-soft' : 'border-borderTone bg-panel'
      }`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-textPrimary">{title}</span>
        <span className={`text-xs font-semibold ${isAfter ? 'text-tealSafe-ink' : 'text-gold-ink'}`}>{badge}</span>
      </div>
      <svg viewBox="0 0 340 140" className="w-full rounded-lg bg-panelInset" role="img" aria-label={title}>
        {/* Shoulder */}
        <path
          d={roadPath}
          fill="none"
          stroke={shoulderPaved ? 'var(--slate)' : 'var(--canvas-shoulder)'}
          strokeWidth="52"
          strokeLinecap="butt"
        />
        {/* Carriageway */}
        <path d={roadPath} fill="none" stroke="var(--canvas-asphalt)" strokeWidth="36" strokeLinecap="butt" />
        {/* Center dashed line */}
        <path d={roadPath} fill="none" stroke="var(--gold)" strokeWidth="2" strokeDasharray="10 8" />

        {/* Street lighting glow */}
        {lit &&
          [70, 170, 270].map((lx) => (
            <g key={lx}>
              <circle cx={lx} cy={42} r="16" fill="var(--amber-soft)" />
              <circle cx={lx} cy={42} r="3" fill="var(--amber-ink)" />
            </g>
          ))}

        {/* Rumble strips */}
        {hasRumble &&
          [45, 51, 57, 63].map((rx) => (
            <line
              key={rx}
              x1={rx}
              y1={isCurve ? 65 : 62}
              x2={rx}
              y2={isCurve ? 100 : 98}
              stroke="var(--text)"
              strokeWidth="2"
            />
          ))}

        {/* Road studs */}
        {hasStuds &&
          studPositions.map((sx) => {
            const sy = isCurve ? 82 + curveOffset * Math.sin(((sx - 15) / 310) * Math.PI) : 80;
            return (
              <g key={sx}>
                <circle cx={sx} cy={sy - 14} r="2.3" fill="var(--amber-ink)" />
                <circle cx={sx} cy={sy} r="2.3" fill="var(--amber-ink)" />
                <circle cx={sx} cy={sy + 14} r="2.3" fill="var(--amber-ink)" />
              </g>
            );
          })}

        {/* Outer-bend chevrons */}
        {hasChevrons &&
          isCurve &&
          [110, 150, 190, 230].map((cx) => (
            <g key={cx} transform={`translate(${cx}, 38)`}>
              <rect x="-7" y="-7" width="14" height="14" rx="2" fill="var(--gold)" />
              <text x="0" y="4" textAnchor="middle" fill="var(--bg)" fontSize="11" fontWeight="700">
                ›
              </text>
            </g>
          ))}

        {/* Speed sign */}
        {hasSigns && safeSpeed != null && (
          <g transform="translate(36, 118)">
            <circle cx="0" cy="0" r="11" fill="var(--text)" stroke="var(--red)" strokeWidth="3" />
            <text x="0" y="3.5" textAnchor="middle" fill="var(--bg)" fontSize="9" fontWeight="700">
              {safeSpeed}
            </text>
          </g>
        )}

        <text x="12" y="18" fill="var(--text-secondary)" fontSize="10">
          {isCurve ? (radius != null ? `Curve R=${Math.round(radius)}m` : 'Curve (radius unknown)') : 'Straight section'}
          {postedSpeed != null ? ` · Limit ${postedSpeed} km/h` : ''}
        </text>
      </svg>
    </div>
  );
}

export function BeforeAfterRoad({ twin, activeFixIds = [] }) {
  if (!twin) return null;
  const trBefore = twin.treatments || {};
  const trAfter = {
    has_chevrons:
      trBefore.has_chevrons ||
      activeFixIds.includes('chevrons') ||
      activeFixIds.includes('fog_dust_active_studs_and_close_chevrons'),
    has_solar_studs:
      trBefore.has_solar_studs ||
      activeFixIds.includes('solar_studs') ||
      activeFixIds.includes('reflective_studs') ||
      activeFixIds.includes('fog_dust_active_studs_and_close_chevrons'),
    has_rumble_strips:
      trBefore.has_rumble_strips ||
      activeFixIds.includes('rumble_strips') ||
      activeFixIds.includes('speed_step_ladder'),
    has_speed_signs:
      trBefore.has_speed_signs ||
      activeFixIds.includes('speed_signs_and_curve_warning') ||
      activeFixIds.includes('speed_step_ladder'),
  };
  const litAfter = Boolean(twin.road?.street_lit) || activeFixIds.includes('street_lighting_village');
  const shAfter = Boolean(twin.road?.shoulder_paved) || activeFixIds.includes('shoulder_paving');
  const safe = twin.safe_speed?.dry_car?.recommended_safe_speed_kmh ?? twin.road?.posted_speed_limit_kmh;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-textPrimary">Before vs. After Road View</h3>
        <div className="flex items-center gap-2">
          <TagChip tag="Calculated" />
          <TagChip tag="Suggested" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <RoadRibbonSVG
          title="Current Road Condition"
          treatments={trBefore}
          lit={twin.road?.street_lit}
          shoulderPaved={twin.road?.shoulder_paved}
          isCurve={twin.geometry?.is_curve}
          radius={twin.geometry?.effective_radius_m}
          safeSpeed={safe}
          postedSpeed={twin.road?.posted_speed_limit_kmh}
          badge={twin.risk?.risk_score != null ? `Risk ${twin.risk.risk_score}/100` : 'Unscored'}
          isAfter={false}
        />
        <RoadRibbonSVG
          title="Proposed Twin After Selected Fixes"
          treatments={trAfter}
          lit={litAfter}
          shoulderPaved={shAfter}
          isCurve={twin.geometry?.is_curve}
          radius={twin.geometry?.effective_radius_m}
          safeSpeed={safe}
          postedSpeed={twin.road?.posted_speed_limit_kmh}
          badge={`${activeFixIds.length} active fix(es)`}
          isAfter={true}
        />
      </div>
    </div>
  );
}
