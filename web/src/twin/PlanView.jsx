import React, { useState } from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function PlanView({ twin, activeFixIds = [] }) {
  const [selectedPin, setSelectedPin] = useState(null);
  if (!twin) return null;

  const isCurve = Boolean(twin.geometry?.is_curve);
  const hasRadius = twin.geometry?.effective_radius_m != null;
  const radius = hasRadius ? Math.round(twin.geometry.effective_radius_m) : null;
  const radiusImputed = twin.provenance?.min_curve_radius_m === 'Imputed';
  const lengthM = twin.road?.length_km != null ? Math.round(twin.road.length_km * 1000) : null;
  const spacingM = twin.stud_plan?.spacing_m ?? null;
  const showStuds =
    twin.treatments?.has_solar_studs ||
    activeFixIds.includes('solar_studs') ||
    activeFixIds.includes('reflective_studs') ||
    activeFixIds.includes('fog_dust_active_studs_and_close_chevrons');
  const showChevrons =
    twin.treatments?.has_chevrons ||
    activeFixIds.includes('chevrons') ||
    activeFixIds.includes('fog_dust_active_studs_and_close_chevrons');
  const ladder = twin.decel_ladder?.ladder || [];

  const studVisualStep = isCurve ? 12 : 26;
  const studs = [];
  for (let t = 0.08; t <= 0.92; t += studVisualStep / 340) {
    studs.push(t);
  }

  const p0 = { x: 25, y: isCurve && hasRadius ? 125 : 95 };
  const p1 = { x: 180, y: isCurve && hasRadius ? 30 : 95 };
  const p2 = { x: 335, y: isCurve && hasRadius ? 125 : 95 };
  const ptAt = (t) => ({
    x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x,
    y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y,
  });

  return (
    <div className="rounded-xl border border-borderTone bg-panel p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-textPrimary">
            1. Plan View (Top-Down Ribbon)
          </h4>
          <p className="text-[11px] text-textSecondary">
            {isCurve
              ? hasRadius
                ? `Curve arc R=${radius} m${radiusImputed ? ' (imputed)' : ''}`
                : 'Curve flagged (radius unknown — drawn straight until stated)'
              : 'Straight alignment'}
            {lengthM != null ? ` · Length ${lengthM} m` : ''}
            {spacingM != null ? ` · Studs @${spacingM} m` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {radiusImputed && <TagChip tag="Imputed" />}
          <TagChip tag={twin.geometry?.plan_view_tag || 'Calculated'} />
        </div>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-lg bg-panelInset" role="img" aria-label="Top-down plan view of stretch alignment">
        <defs>
          <linearGradient id="approachGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--blue)" stopOpacity="0.45" />
            <stop offset="50%" stopColor="var(--amber)" stopOpacity="0.45" />
            <stop offset="100%" stopColor="var(--red)" stopOpacity="0.50" />
          </linearGradient>
        </defs>

        {isCurve && hasRadius && (
          <line x1="25" y1="145" x2="175" y2="145" stroke="url(#approachGrad)" strokeWidth="6" strokeLinecap="round" />
        )}

        <path
          d={`M ${p0.x} ${p0.y} Q ${p1.x} ${p1.y} ${p2.x} ${p2.y}`}
          fill="none"
          stroke="var(--canvas-asphalt)"
          strokeWidth="36"
          strokeDasharray={radiusImputed ? '6 3' : undefined}
          strokeLinecap="butt"
        />
        <path
          d={`M ${p0.x} ${p0.y} Q ${p1.x} ${p1.y} ${p2.x} ${p2.y}`}
          fill="none"
          stroke="var(--gold)"
          strokeWidth="1.5"
          strokeDasharray="8 6"
        />

        {studs.map((t, i) => {
          const p = ptAt(t);
          const col = showStuds ? 'var(--amber-ink)' : 'var(--border-strong)';
          return (
            <g key={i}>
              <circle cx={p.x} cy={p.y - 12} r="2" fill={col} />
              <circle cx={p.x} cy={p.y} r="2" fill={col} />
              <circle cx={p.x} cy={p.y + 12} r="2" fill={col} />
            </g>
          );
        })}

        {isCurve &&
          hasRadius &&
          [0.32, 0.44, 0.56, 0.68].map((t, i) => {
            const p = ptAt(t);
            return (
              <g key={i} transform={`translate(${p.x}, ${p.y - 28})`}>
                <rect x="-6" y="-6" width="12" height="12" rx="2" fill={showChevrons ? 'var(--gold)' : 'var(--border)'} />
                <text x="0" y="3.5" textAnchor="middle" fill="var(--bg)" fontSize="10" fontWeight="700">
                  ›
                </text>
              </g>
            );
          })}

        {isCurve &&
          hasRadius &&
          ladder.slice(0, 4).map((step, i) => {
            const xPin = 30 + i * 44;
            return (
              <g
                key={i}
                transform={`translate(${xPin}, 145)`}
                className="cursor-pointer"
                onClick={() => setSelectedPin(step)}
              >
                <circle cx="0" cy="0" r="6" fill="var(--blue)" stroke="var(--bg)" strokeWidth="1.5" />
                <text x="0" y="15" textAnchor="middle" fill="var(--text-secondary)" fontSize="8">
                  {step.distance_before_curve_m}m
                </text>
              </g>
            );
          })}
      </svg>

      {selectedPin ? (
        <div className="mt-2 rounded-lg border border-borderStrong bg-panelRaised px-2.5 py-1.5 text-[11px] text-textPrimary">
          <strong className="text-gold-ink">{selectedPin.distance_before_curve_m} m before curve ({selectedPin.target_speed_kmh} km/h):</strong>{' '}
          {selectedPin.prescribed_cue}
        </div>
      ) : (
        <p className="mt-1.5 text-[11px] text-textSecondary">
          {isCurve && hasRadius ? 'Click approach markers to inspect speed-step cues.' : 'Spacing drawn from stated road layout.'}
        </p>
      )}
    </div>
  );
}
