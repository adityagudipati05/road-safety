import React, { useState } from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function Hud({ spec, telemetry, splitTelemetry = null, viewMode = 'current' }) {
  const [showMore, setShowMore] = useState(false);
  const [whyOpen, setWhyOpen] = useState(null);

  if (!spec) return null;
  const cur = splitTelemetry?.current || telemetry;
  const prop = splitTelemetry?.proposed;
  const isSplit = viewMode === 'split' && prop != null;
  const sc = spec.scenario || {};
  const radiusVal = spec.case_radius_m;
  const nextCurve = (spec.sections || []).find((s) => s.type === 'curve' && s.start_m > cur.sM);
  const windows = spec.road_users?.village_windows || [];
  const inPeak = windows.some((w) => w.in_peak);

  const deltaChip = (beforeNum, afterNum, unit, higherIsBetter) => {
    const d = Math.round((Number(afterNum) - Number(beforeNum)) * 10) / 10;
    if (!Number.isFinite(d) || d === 0) return null;
    const better = higherIsBetter ? d > 0 : d < 0;
    return {
      text: `${d > 0 ? '+' : ''}${d}${unit}`,
      cls: better ? 'bg-tealSafe-soft text-tealSafe-ink' : 'bg-redDanger-soft text-redDanger-ink',
    };
  };

  const coreCards = [
    {
      id: 'sim-F09-violation',
      name: 'Current Speed',
      val: `${cur.vKmh} km/h`,
      afterVal: isSplit ? `${prop.vKmh} km/h` : null,
      delta: isSplit ? deltaChip(cur.vKmh, prop.vKmh, ' km/h', false) : null,
      sub: cur.overSafe ? `Over safe speed by ${Math.max(1, cur.vKmh - cur.safeKmh)} km/h` : 'Within section safe speed',
      tag: cur.overSafe ? 'Suggested' : 'Calculated',
      danger: cur.overSafe,
      afterDanger: prop?.overSafe,
      why: 'Vehicle speed integrated against posted limit, camera enforcement, and upcoming curve/village ladder.',
    },
    {
      id: 'sim-F07-safespeed',
      name: 'Safe Speed Here',
      val: `${cur.safeKmh} km/h`,
      afterVal: isSplit ? `${prop.safeKmh} km/h` : null,
      delta: isSplit ? deltaChip(cur.safeKmh, prop.safeKmh, ' km/h', true) : null,
      sub: `${sc.vehicle} · ${sc.weather} (${cur.section?.label || 'Section'})`,
      tag: 'Calculated',
      danger: Boolean(cur.section?.limit_exceeds_safe),
      afterDanger: Boolean(prop?.section?.limit_exceeds_safe),
      why: 'Engine formula V_safe = sqrt(127*R*(e+f)) + vehicle/wet/night/village adjustments.',
    },
    {
      id: 'sim-F02-segments',
      name: 'Section & Position',
      val: `${cur.sM} / ${spec.world?.length_m} m`,
      afterVal: isSplit ? `${prop.sM} / ${spec.world?.length_m} m` : null,
      sub: cur.section?.label || 'Corridor',
      tag: 'Calculated',
      why: spec.world?.layout_note,
    },
    {
      id: 'sim-F21-junctions',
      name: 'Next Hazard',
      val: cur.nextHazard ? `${cur.nextHazard.dist_m} m` : 'End of corridor',
      afterVal: isSplit ? (prop.nextHazard ? `${prop.nextHazard.dist_m} m` : 'End of corridor') : null,
      sub: cur.nextHazard ? cur.nextHazard.label : `${(spec.furniture?.junctions || []).length} junction(s)`,
      tag: 'Calculated',
      why: 'Distance ahead to upcoming curve, village crossing, junction, or pothole cluster.',
    },
    {
      id: 'sim-F01-curve',
      name: 'Curve Radius & Banking',
      val: radiusVal != null ? `${radiusVal} m` : 'Straight / Unknown',
      sub: radiusVal != null
        ? `${nextCurve ? `Next curve in ${Math.max(0, nextCurve.start_m - cur.sM)} m · ` : ''}Bank ${spec.superelevation_pct ?? 'Unstated'}%`
        : 'Ask curve radius on Assess to unlock bends',
      tag: spec.case_radius_tag || 'Stated',
      why: 'Always reports the case-level radius rather than hiding it on approach straights.',
    },
    {
      id: 'sim-F16-fogdust',
      name: 'Visibility Range',
      val: `${cur.visM} m`,
      afterVal: isSplit ? `${prop.visM} m` : null,
      delta: isSplit ? deltaChip(cur.visM, prop.visM, ' m', true) : null,
      sub: `${sc.weather} · ${Number(sc.hour) >= 18 || Number(sc.hour) < 6 ? 'Night' : 'Day'}`,
      tag: 'Assumed',
      danger: cur.stopDistM > cur.visM,
      afterDanger: prop ? prop.stopDistM > prop.visM : false,
      why: 'Headlight / fog / street-light range from config/sim.yaml; red if stopping distance exceeds visibility.',
    },
    {
      id: 'sim-F17-friction',
      name: 'Grip Usage',
      val: `${cur.gripRatio}%`,
      afterVal: isSplit ? `${prop.gripRatio}%` : null,
      delta: isSplit ? deltaChip(cur.gripRatio, prop.gripRatio, '%', false) : null,
      sub: cur.skidWarn ? 'High skid risk (>80% grip)' : `f=${sc.season === 'monsoon' ? spec.physics?.friction?.wet : spec.physics?.friction?.dry}`,
      tag: 'Assumed',
      danger: cur.skidWarn,
      afterDanger: prop?.skidWarn,
      why: 'Combined longitudinal + lateral acceleration vs tyre-road friction budget sqrt(a_long^2 + a_lat^2) / (g*f).',
    },
    {
      id: 'sim-F19-vru',
      name: 'Clock & VRU Peak',
      val: `${sc.hour}:00`,
      sub: inPeak ? 'Peak school/market window active' : `VRU score ${spec.road_users?.vru?.vru_score ?? '--'}/100`,
      tag: 'Calculated',
      danger: inPeak && cur.vKmh > 40,
      afterDanger: inPeak && (prop?.vKmh ?? 0) > 40,
      why: 'Village crossing pedestrian surges come from config/local_overrides.json peak hour windows.',
    },
  ];

  const extraCards = [
    {
      id: 'sim-F03-longprofile',
      name: 'Max Gradient & Crest',
      val: `${telemetry.section?.gradient_pct ?? 0}%`,
      sub: telemetry.section?.crest ? 'Blind crest zone' : 'No blind crest flagged',
      tag: 'Stated',
    },
    {
      id: 'sim-F05-surface',
      name: 'Surface & Defects',
      val: `${spec.defects?.pothole_count ?? 0} potholes`,
      sub: `${telemetry.section?.surface?.type} (${telemetry.section?.surface?.condition}) · ${spec.defects?.placement_tag}`,
      tag: spec.defects?.density_tag || 'Stated',
    },
    {
      id: 'sim-F13-studs',
      name: 'Road Studs',
      val: `${spec.furniture?.stud_count ?? 0} studs`,
      sub: `6m curve / 18m straight · Cost ₹${Number(spec.furniture?.stud_cost_inr || 0).toLocaleString('en-IN')}`,
      tag: 'Assumed',
    },
    {
      id: 'sim-F20-traffic',
      name: 'Traffic & IRC:64',
      val: `${spec.road_users?.aadt ?? 0} AADT`,
      sub: `Friction idx ${spec.road_users?.irc64?.friction_index ?? '--'} · Slow ${Math.round((spec.road_users?.shares?.slow || 0) * 100)}%`,
      tag: spec.road_users?.spawn_tag || 'Imputed',
    },
  ];

  const list = showMore ? [...coreCards, ...extraCards] : coreCards.slice(0, 4);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {list.map((c) => (
          <div
            key={c.name}
            data-testid={c.id}
            className={`rounded-xl border p-3 ${c.danger ? 'border-redDanger-line bg-redDanger-soft' : 'border-borderTone bg-panel'}`}
          >
            <div className="flex items-center justify-between gap-1 text-[11px] text-textSecondary">
              <span>{c.name}</span>
              <div className="flex items-center gap-1">
                <TagChip tag={c.tag} />
                {c.why && (
                  <button
                    type="button"
                    onClick={() => setWhyOpen(whyOpen === c.name ? null : c.name)}
                    className="rounded border border-borderStrong px-1 text-[10px] text-textMuted hover:text-textPrimary"
                    aria-label={`Why ${c.name}`}
                  >
                    ?
                  </button>
                )}
              </div>
            </div>
            {isSplit && c.afterVal ? (
              <div className="mt-1 space-y-1">
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  <div className="rounded bg-panelInset px-1.5 py-1">
                    <div className="text-[9px] font-semibold uppercase text-redDanger-ink">Before</div>
                    <div className={`font-bold ${c.danger ? 'text-redDanger-ink' : 'text-textPrimary'}`}>{c.val}</div>
                  </div>
                  <div className="rounded bg-panelInset px-1.5 py-1">
                    <div className="text-[9px] font-semibold uppercase text-tealSafe-ink">After</div>
                    <div className={`font-bold ${c.afterDanger ? 'text-redDanger-ink' : 'text-tealSafe-ink'}`}>{c.afterVal}</div>
                  </div>
                </div>
                {c.delta && (
                  <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${c.delta.cls}`}>
                    Δ {c.delta.text}
                  </span>
                )}
              </div>
            ) : (
              <div className={`mt-1 text-base font-bold ${c.danger ? 'text-redDanger-ink' : 'text-textPrimary'}`}>{c.val}</div>
            )}
            <div className="text-[11px] text-textSecondary">{c.sub}</div>
            {whyOpen === c.name && <div className="mt-1.5 border-t border-borderTone pt-1 text-[11px] text-gold-ink">{c.why}</div>}
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setShowMore((m) => !m)}
        className="rounded-lg border border-borderStrong bg-panel px-2.5 py-1 text-xs text-textSecondary hover:text-textPrimary"
      >
        {showMore ? 'Fewer HUD cards' : 'More (+8 details)'}
      </button>
    </div>
  );
}
