import React, { useState } from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function PlanView({ twin, activeFixIds = [] }) {
  const [selectedPin, setSelectedPin] = useState(null);
  if (!twin) return null;

  const isCurve = twin.geometry.is_curve;
  const radius = Math.round(twin.geometry.effective_radius_m || 180);
  const lengthM = Math.round((twin.road.length_km || 1) * 1000);
  const spacingM = twin.stud_plan?.spacing_m || (isCurve ? 6 : 18);
  const showStuds =
    twin.treatments.has_solar_studs ||
    activeFixIds.includes('solar_studs') ||
    activeFixIds.includes('reflective_studs') ||
    activeFixIds.includes('fog_dust_active_studs_and_close_chevrons');
  const showChevrons =
    twin.treatments.has_chevrons ||
    activeFixIds.includes('chevrons') ||
    activeFixIds.includes('fog_dust_active_studs_and_close_chevrons');
  const ladder = twin.decel_ladder?.ladder || [];

  const studVisualStep = isCurve ? 12 : 26;
  const studs = [];
  for (let t = 0.08; t <= 0.92; t += studVisualStep / 340) {
    studs.push(t);
  }

  // Compute quadratic Bezier point for road ribbon
  const p0 = { x: 25, y: isCurve ? 125 : 95 };
  const p1 = { x: 180, y: isCurve ? 30 : 95 };
  const p2 = { x: 335, y: isCurve ? 125 : 95 };
  const ptAt = (t) => ({
    x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x,
    y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y,
  });

  return (
    <div className="rounded-xl border border-zinc-800 bg-[#151515] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#E6E8EB]">
            1. Plan View (Top-Down Ribbon)
          </h4>
          <p className="text-[11px] text-[#9CA3AF]">
            {isCurve ? `Curve arc R=${radius} m` : 'Straight alignment'} · Length {lengthM} m · Studs @{spacingM} m
          </p>
        </div>
        <TagChip tag={twin.geometry.plan_view_tag || 'Calculated'} />
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-lg bg-[#0C0D0F]" role="img" aria-label="Top-down plan view of stretch alignment">
        <defs>
          <linearGradient id="approachGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.4" />
            <stop offset="50%" stopColor="#E8B923" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#E5484D" stopOpacity="0.45" />
          </linearGradient>
        </defs>

        {/* Approach transition gradient strip */}
        {isCurve && (
          <line x1="25" y1="145" x2="175" y2="145" stroke="url(#approachGrad)" strokeWidth="6" strokeLinecap="round" />
        )}

        <path
          d={`M ${p0.x} ${p0.y} Q ${p1.x} ${p1.y} ${p2.x} ${p2.y}`}
          fill="none"
          stroke="#27272A"
          strokeWidth="36"
          strokeLinecap="butt"
        />
        <path
          d={`M ${p0.x} ${p0.y} Q ${p1.x} ${p1.y} ${p2.x} ${p2.y}`}
          fill="none"
          stroke="#E8B923"
          strokeWidth="1.5"
          strokeDasharray="8 6"
        />

        {/* Road studs */}
        {studs.map((t, i) => {
          const p = ptAt(t);
          const col = showStuds ? '#FFE99A' : '#52525B';
          return (
            <g key={i}>
              <circle cx={p.x} cy={p.y - 12} r="2" fill={col} />
              <circle cx={p.x} cy={p.y} r="2" fill={col} />
              <circle cx={p.x} cy={p.y + 12} r="2" fill={col} />
            </g>
          );
        })}

        {/* Outer-bend chevrons */}
        {isCurve &&
          [0.32, 0.44, 0.56, 0.68].map((t, i) => {
            const p = ptAt(t);
            return (
              <g key={i} transform={`translate(${p.x}, ${p.y - 28})`}>
                <rect x="-6" y="-6" width="12" height="12" rx="2" fill={showChevrons ? '#E8B923' : '#3F3F46'} />
                <text x="0" y="3.5" textAnchor="middle" fill="#0A0A0A" fontSize="10" fontWeight="700">
                  ›
                </text>
              </g>
            );
          })}

        {/* Clickable decel ladder pins along approach */}
        {isCurve &&
          ladder.slice(0, 4).map((step, i) => {
            const xPin = 30 + i * 44;
            return (
              <g
                key={i}
                transform={`translate(${xPin}, 145)`}
                className="cursor-pointer"
                onClick={() => setSelectedPin(step)}
              >
                <circle cx="0" cy="0" r="6" fill={step.color || '#E8B923'} stroke="#0A0A0A" strokeWidth="1.5" />
                <text x="0" y="15" textAnchor="middle" fill="#D1D5DB" fontSize="8">
                  {step.distance_before_curve_m}m
                </text>
              </g>
            );
          })}
      </svg>

      {selectedPin ? (
        <div className="mt-2 rounded-lg border border-zinc-700 bg-[#1B1B1F] px-2.5 py-1.5 text-[11px] text-zinc-200">
          <strong className="text-[#E8B923]">{selectedPin.distance_before_curve_m} m before curve ({selectedPin.target_speed_kmh} km/h):</strong>{' '}
          {selectedPin.prescribed_cue}
        </div>
      ) : (
        <p className="mt-1.5 text-[11px] text-[#9CA3AF]">
          {isCurve ? 'Click approach markers to inspect speed-step cues.' : '18 m standard straight stud layout.'}
        </p>
      )}
    </div>
  );
}
