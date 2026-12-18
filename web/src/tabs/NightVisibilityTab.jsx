import React, { useEffect, useState } from 'react';
import { AlertTriangle, Eye, Moon, Sun } from 'lucide-react';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';

export function NightVisibilityTab({ stretchId, mode }) {
  const [vehicle, setVehicle] = useState('car');
  const [studPlan, setStudPlan] = useState(null);
  const [twin, setTwin] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([api.getStudPlan(stretchId, { mode, vehicle }), api.getStretch(stretchId)])
      .then(([sp, tw]) => {
        if (!alive) return;
        setStudPlan(sp);
        setTwin(tw);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [stretchId, mode, vehicle]);

  if (!studPlan || !twin) return <div className="p-6 text-sm text-[#9CA3AF]">Loading night-visibility plan...</div>;

  const sel = studPlan.selected_vehicle;
  const glare = twin.glare_blindcrest;
  const fog = twin.fog_dust;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#E6E8EB]">Night Visibility &amp; Road Stud Planner — {twin.display_name}</h1>
          <p className="text-xs text-[#9CA3AF]">IRC:35-inspired spacing (18 m straight / 6 m curve) · Headlight stopping bar · Blind-crest glare &amp; fog/dust checks</p>
        </div>
        <div className="flex gap-1.5 rounded-lg border border-zinc-700 bg-[#151515] p-1 text-xs">
          {['car', 'truck', 'two_wheeler'].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVehicle(v)}
              aria-pressed={vehicle === v}
              className={`rounded-md px-2.5 py-1 capitalize ${vehicle === v ? 'bg-[#E8B923] text-[#0A0A0A] font-semibold' : 'text-zinc-300'}`}
            >
              {v.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Stud Counts & Costs */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]"><span>Section &amp; Spacing</span><TagChip tag="Assumed" /></div>
          <div className="mt-2 text-2xl font-bold text-[#E6E8EB]">{studPlan.spacing_m} m</div>
          <div className="text-xs text-[#9CA3AF]">{studPlan.is_curve ? 'Curve (<500 m rule)' : 'Straight section'} · {studPlan.lines} lines</div>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]"><span>Stud Count ({studPlan.length_m} m)</span><TagChip tag="Calculated" /></div>
          <div className="mt-2 text-2xl font-bold text-[#E8B923]">{studPlan.stud_count.toLocaleString('en-IN')}</div>
          <div className="text-xs text-[#9CA3AF]">Night priority: {studPlan.night_priority_score}</div>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]"><span>Reflective (₹250 + 10%)</span><TagChip tag="Assumed" /></div>
          <div className="mt-2 text-2xl font-bold text-[#E6E8EB]">{formatINR(studPlan.reflective_total_cost_inr)}</div>
          <div className="text-xs text-[#9CA3AF]">Material {formatINR(studPlan.reflective_material_cost_inr)}</div>
        </div>
        <div className="rounded-xl border border-[#E8B923]/50 bg-[#18160F] p-4">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]"><span>Solar LED (₹500 + 10%)</span><TagChip tag="Assumed" /></div>
          <div className="mt-2 text-2xl font-bold text-[#E8B923]">{formatINR(studPlan.solar_total_cost_inr)}</div>
          <div className="text-xs text-[#9CA3AF]">Recommended: <strong className="uppercase text-[#E6E8EB]">{studPlan.recommended_stud_type}</strong></div>
        </div>
      </div>

      {/* Stopping Distance vs Headlight Range Bar */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#E6E8EB] flex items-center gap-2">
            <Eye className="h-4 w-4 text-[#E8B923]" />
            Can the {sel.label} stop within what headlights show? (at {studPlan.speed_assumed_kmh} km/h, {mode} mode)
          </h2>
          <TagChip tag="Calculated" />
        </div>

        <div className="space-y-2 text-xs">
          <div className="flex justify-between">
            <span>Total Stopping Distance: <strong>{sel.stopping_distance_m} m</strong> (Reaction {sel.reaction_m} m + Braking {sel.braking_m} m)</span>
            <span className={sel.can_stop_within_headlight ? 'text-emerald-400 font-semibold' : 'text-[#E5484D] font-semibold'}>
              {sel.can_stop_within_headlight
                ? `Yes — ${sel.margin_headlight_m} m margin inside ${studPlan.headlight_visibility_m} m beam`
                : `No — exceeds ${studPlan.headlight_visibility_m} m low-beam by ${Math.abs(sel.margin_headlight_m)} m`}
            </span>
          </div>

          <div className="relative h-6 w-full overflow-hidden rounded-lg bg-zinc-900 border border-zinc-800">
            {/* Low-beam range marker */}
            <div
              className="absolute top-0 bottom-0 border-r-2 border-dashed border-sky-400 bg-sky-500/10"
              style={{ width: `${Math.min(100, (studPlan.headlight_visibility_m / 130) * 100)}%` }}
            />
            {/* Stopping distance bar */}
            <div
              className="h-full rounded-r transition-all"
              style={{
                width: `${Math.min(100, (sel.stopping_distance_m / 130) * 100)}%`,
                backgroundColor: sel.can_stop_within_headlight ? '#E8B923' : '#E5484D',
              }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-[#9CA3AF]">
            <span>0 m</span>
            <span className="text-sky-300">Low-beam headlight ({studPlan.headlight_visibility_m} m)</span>
            <span className="text-[#E8B923]">Stud guidance ({studPlan.stud_extended_visibility_m} m)</span>
            <span>130 m</span>
          </div>
        </div>
        <p className="caption-hand">
          {sel.can_stop_within_headlight
            ? `${sel.label} stops inside low-beam range; studs still add ${studPlan.stud_extended_visibility_m} m curve preview.`
            : `At ${studPlan.speed_assumed_kmh} km/h on unlit road, ${sel.label} needs ${sel.stopping_distance_m} m (> ${studPlan.headlight_visibility_m} m beam): solar studs + speed reduction required.`}
        </p>
      </div>

      {/* Glare & Blind Crest + Fog/Dust Layers */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className={`rounded-xl border p-4 ${glare.flagged ? 'border-[#E5484D]/70 bg-[#1B1214]' : 'border-zinc-800 bg-[#151515]'}`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#E6E8EB] flex items-center gap-1.5">
              <Sun className="h-4 w-4 text-[#E8B923]" /> Glare &amp; Blind-Crest Night Hazard
            </h3>
            <TagChip tag={glare.tag} />
          </div>
          <p className="mt-2 text-xs text-[#9CA3AF]">
            {glare.flagged
              ? `FLAGGED: Undivided blind crest with ${Math.round(glare.night_share * 100)}% night crash share.`
              : 'Not flagged as an undivided blind-crest glare zone.'}
          </p>
          {glare.prescriptions.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-zinc-200">
              {glare.prescriptions.map((p, i) => <li key={i}>• {p}</li>)}
            </ul>
          )}
        </div>

        <div className={`rounded-xl border p-4 ${fog.flagged ? 'border-[#E8B923]/70 bg-[#19160E]' : 'border-zinc-800 bg-[#151515]'}`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#E6E8EB] flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-[#E8B923]" /> Low-Visibility Fog / Dust Corridor
            </h3>
            <TagChip tag={fog.tag} />
          </div>
          <p className="mt-2 text-xs text-[#9CA3AF]">
            {fog.flagged
              ? `ACTIVE CORRIDOR: ${fog.fog_dust_crashes} fog/dust crashes recorded.`
              : 'Standard clear-weather corridor.'}
          </p>
          <p className="mt-2 text-xs text-zinc-200">{fog.recommended_upgrade}</p>
        </div>
      </div>
    </div>
  );
}
