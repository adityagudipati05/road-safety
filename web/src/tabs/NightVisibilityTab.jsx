import React, { useEffect, useState } from 'react';
import { AlertTriangle, Eye, Sun } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { LockedTabGate, PartialReadinessBanner } from '../components/LockedTabGate.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';

export function NightVisibilityTab() {
  const { activeCaseId, activeCase, readiness, mode } = useCaseContext();
  const [vehicle, setVehicle] = useState('car');
  const [studPlan, setStudPlan] = useState(null);
  const [twin, setTwin] = useState(null);
  const [error, setError] = useState('');

  const gateStatus = readiness?.night_visibility?.status || 'locked';

  useEffect(() => {
    if (!activeCaseId || gateStatus === 'locked') {
      setStudPlan(null);
      setTwin(null);
      return;
    }
    let alive = true;
    Promise.all([
      api.getCaseStudPlan(activeCaseId, { mode, vehicle }),
      api.getCaseTwin(activeCaseId).catch(() => null),
    ])
      .then(([sp, twRes]) => {
        if (!alive) return;
        setStudPlan(sp);
        setTwin(twRes?.twin || null);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [activeCaseId, activeCase, gateStatus, mode, vehicle]);

  if (!activeCaseId || gateStatus === 'locked') {
    return <LockedTabGate tabKey="night_visibility" title="Night Visibility & Road Stud Planner" accentClass="text-amberAccent-ink" />;
  }
  if (error) return <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-4 text-sm text-redDanger-ink">{error}</div>;
  if (!studPlan) return <div className="p-6 text-sm text-textSecondary">Loading night-visibility plan...</div>;
  if (studPlan.status === 'needs_input') {
    return <LockedTabGate tabKey="night_visibility" title="Night Visibility & Road Stud Planner" accentClass="text-amberAccent-ink" />;
  }

  const sel = studPlan.selected_vehicle;
  const glare = studPlan.glare_blindcrest || twin?.glare_blindcrest || { flagged: false, prescriptions: [] };
  const fog = studPlan.fog_dust || twin?.fog_dust || { flagged: false };

  return (
    <div className="space-y-5">
      <PartialReadinessBanner tabKey="night_visibility" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-textPrimary">
            Night Visibility &amp; Road Stud Planner — {activeCase?.label || activeCaseId}
          </h1>
          <p className="text-xs text-textSecondary">
            IRC:35-inspired spacing (18 m straight / 6 m curve) · Headlight stopping bar · Blind-crest glare &amp; fog/dust checks
          </p>
        </div>
        <div className="flex gap-1.5 rounded-lg border border-borderStrong bg-panel p-1 text-xs">
          {['car', 'truck', 'two_wheeler'].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVehicle(v)}
              aria-pressed={vehicle === v}
              className={`rounded-md px-2.5 py-1 capitalize ${
                vehicle === v ? 'bg-gold text-bg font-semibold' : 'text-textSecondary'
              }`}
            >
              {v.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between text-xs text-textSecondary">
            <span>Section &amp; Spacing</span>
            <TagChip tag="Assumed" />
          </div>
          <div className="mt-2 text-2xl font-bold text-textPrimary">{studPlan.spacing_m} m</div>
          <div className="text-xs text-textSecondary">
            {studPlan.is_curve ? 'Curve (<500 m rule)' : 'Straight section'} · {studPlan.lines} lines
          </div>
        </div>
        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between text-xs text-textSecondary">
            <span>Stud Count ({studPlan.length_m} m)</span>
            <TagChip tag="Calculated" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amberAccent-ink">
            {studPlan.stud_count?.toLocaleString('en-IN')}
          </div>
          <div className="text-xs text-textSecondary">Night priority: {studPlan.night_priority_score}</div>
        </div>
        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between text-xs text-textSecondary">
            <span>Reflective (₹250 + 10%)</span>
            <TagChip tag="Assumed" />
          </div>
          <div className="mt-2 text-2xl font-bold text-textPrimary">{formatINR(studPlan.reflective_total_cost_inr)}</div>
          <div className="text-xs text-textSecondary">Material {formatINR(studPlan.reflective_material_cost_inr)}</div>
        </div>
        <div className="rounded-xl border border-gold-line bg-gold-soft p-4">
          <div className="flex items-center justify-between text-xs text-textSecondary">
            <span>Solar LED (₹500 + 10%)</span>
            <TagChip tag="Assumed" />
          </div>
          <div className="mt-2 text-2xl font-bold text-gold-ink">{formatINR(studPlan.solar_total_cost_inr)}</div>
          <div className="text-xs text-textSecondary">
            Recommended: <strong className="uppercase text-textPrimary">{studPlan.recommended_stud_type}</strong>
          </div>
        </div>
      </div>

      {sel && (
        <div className="space-y-3 rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-textPrimary">
              <Eye className="h-4 w-4 text-amberAccent-ink" aria-hidden="true" />
              Can the {sel.label} stop within what headlights show? (at {studPlan.speed_assumed_kmh} km/h, {mode} mode)
            </h2>
            <TagChip tag="Calculated" />
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-textPrimary">
                Total Stopping Distance: <strong>{sel.stopping_distance_m} m</strong> (Reaction {sel.reaction_m} m + Braking {sel.braking_m} m)
              </span>
              <span className={sel.can_stop_within_headlight ? 'font-semibold text-tealSafe-ink' : 'font-semibold text-redDanger-ink'}>
                {sel.can_stop_within_headlight
                  ? `Yes — ${sel.margin_headlight_m} m margin inside ${studPlan.headlight_visibility_m} m beam`
                  : `No — exceeds ${studPlan.headlight_visibility_m} m low-beam by ${Math.abs(sel.margin_headlight_m)} m`}
              </span>
            </div>

            <div className="relative h-6 w-full overflow-hidden rounded-lg border border-borderTone bg-panelInset">
              <div
                className="absolute bottom-0 top-0 border-r-2 border-dashed border-blueGeom bg-blueGeom-soft"
                style={{ width: `${Math.min(100, (studPlan.headlight_visibility_m / 130) * 100)}%` }}
              />
              <div
                className="h-full rounded-r transition-all"
                style={{
                  width: `${Math.min(100, (sel.stopping_distance_m / 130) * 100)}%`,
                  backgroundColor: sel.can_stop_within_headlight ? 'var(--teal)' : 'var(--red)',
                }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-textSecondary">
              <span>0 m</span>
              <span className="text-blueGeom-ink">Low-beam headlight ({studPlan.headlight_visibility_m} m)</span>
              <span className="text-amberAccent-ink">Stud guidance ({studPlan.stud_extended_visibility_m} m)</span>
              <span>130 m</span>
            </div>
          </div>
          <p className="caption-hand">
            {sel.can_stop_within_headlight
              ? `${sel.label} stops inside low-beam range; studs still add ${studPlan.stud_extended_visibility_m} m curve preview.`
              : `At ${studPlan.speed_assumed_kmh} km/h on unlit road, ${sel.label} needs ${sel.stopping_distance_m} m (> ${studPlan.headlight_visibility_m} m beam): solar studs + speed reduction required.`}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div
          className={`rounded-xl border p-4 ${
            glare.flagged ? 'border-redDanger-line bg-redDanger-soft' : 'border-borderTone bg-panel'
          }`}
        >
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-textPrimary">
              <Sun className="h-4 w-4 text-amberAccent-ink" aria-hidden="true" /> Glare &amp; Blind-Crest Night Hazard
            </h3>
            <TagChip tag={glare.tag || 'Calculated'} />
          </div>
          <p className="mt-2 text-xs text-textSecondary">
            {glare.flagged
              ? `FLAGGED: Undivided blind crest with ${Math.round((glare.night_share || 0) * 100)}% night crash share.`
              : 'Not flagged as an undivided blind-crest glare zone.'}
          </p>
          {(glare.prescriptions || []).length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-textPrimary">
              {glare.prescriptions.map((p, i) => (
                <li key={i}>• {p}</li>
              ))}
            </ul>
          )}
        </div>

        <div
          className={`rounded-xl border p-4 ${
            fog.flagged ? 'border-amberAccent-line bg-amberAccent-soft' : 'border-borderTone bg-panel'
          }`}
        >
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-textPrimary">
              <AlertTriangle className="h-4 w-4 text-amberAccent-ink" aria-hidden="true" /> Low-Visibility Fog / Dust Corridor
            </h3>
            <TagChip tag={fog.tag || 'Calculated'} />
          </div>
          <p className="mt-2 text-xs text-textSecondary">
            {fog.flagged
              ? `ACTIVE CORRIDOR: ${fog.fog_dust_crashes || 0} fog/dust crashes stated.`
              : 'Standard clear-weather corridor.'}
          </p>
          <p className="mt-2 text-xs text-textPrimary">{fog.recommended_upgrade || 'Reflective studs sufficient.'}</p>
        </div>
      </div>
    </div>
  );
}
