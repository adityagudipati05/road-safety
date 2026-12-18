import React, { useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, Clock } from 'lucide-react';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';

export function SafeSpeedTab({ stretchId, mode }) {
  const [vehicle, setVehicle] = useState('car');
  const [night, setNight] = useState(false);
  const [data, setData] = useState(null);
  const [overrides, setOverrides] = useState({ village_peak_windows: [], notes: '' });
  const [savedMsg, setSavedMsg] = useState('');
  const [selectedStep, setSelectedStep] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.getDecelLadder(stretchId, { vehicle, mode, night }),
      api.getLocalOverrides(),
    ]).then(([dl, ov]) => {
      if (!alive) return;
      setData(dl);
      setOverrides({ village_peak_windows: ov.village_peak_windows || [], notes: ov.notes || '' });
      setSelectedStep(dl.ladder?.[0] || null);
    });
    return () => {
      alive = false;
    };
  }, [stretchId, mode, vehicle, night]);

  const handleSaveOverrides = async () => {
    try {
      await api.saveLocalOverrides(overrides);
      setSavedMsg('Saved local schedule to config/local_overrides.json');
      setTimeout(() => setSavedMsg(''), 3000);
    } catch (e) {
      setSavedMsg(e.message);
    }
  };

  if (!data) return <div className="p-6 text-sm text-[#9CA3AF]">Loading safe speed &amp; deceleration ladder...</div>;

  const ss = data.safe_speed;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#E6E8EB]">Safe Speed &amp; Curve Trap Deceleration Ladder</h1>
          <p className="text-xs text-[#9CA3AF]">
            V_safe = √(127 · R · (e + f)) · Gentle decel a = {data.comfortable_decel_mps2} m/s² ({mode}) · Reaction t_r = {data.reaction_time_s} s
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex gap-1 rounded-lg border border-zinc-700 bg-[#151515] p-1">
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
          <button
            type="button"
            onClick={() => setNight((n) => !n)}
            aria-pressed={night}
            className={`rounded-lg border px-3 py-1.5 font-medium ${night ? 'border-[#E8B923] bg-[#E8B923] text-[#0A0A0A]' : 'border-zinc-700 bg-[#151515] text-zinc-200'}`}
          >
            {night ? 'Night (-5 km/h)' : 'Daylight'}
          </button>
        </div>
      </div>

      {/* Safe Speed & Braking Risk Badge */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]"><span>Posted vs. Recommended Safe Speed</span><TagChip tag="Calculated" /></div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#E6E8EB]">{ss.posted_speed_limit_kmh}</span>
            <span className="text-sm text-[#9CA3AF]">→</span>
            <span className="text-3xl font-bold text-[#E8B923]">{ss.recommended_safe_speed_kmh} km/h</span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs">
            {ss.safe_speed_violation ? (
              <span className="text-[#E5484D] font-semibold flex items-center gap-1">
                <AlertOctagon className="h-3.5 w-3.5" /> Safe-speed violation (+{ss.exceedance_kmh} km/h)
              </span>
            ) : (
              <span className="text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" /> Within curve/section safe speed
              </span>
            )}
          </div>
        </div>

        <div className={`rounded-xl border p-4 ${data.panic_risk ? 'border-[#E5484D]/70 bg-[#1B1214]' : 'border-zinc-800 bg-[#151515]'}`}>
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]"><span>Braking Risk Badge</span><TagChip tag="Calculated" /></div>
          <div className="mt-2 text-lg font-bold text-[#E5484D]">
            Panic-Braking Decel: {data.panic_braking_decel_mps2} m/s²
          </div>
          <div className="mt-1 text-xs text-emerald-400">
            With Stepped Warning Zone: {data.comfortable_decel_mps2} m/s² (Smooth Transition)
          </div>
          <div className="mt-1 text-[11px] text-[#9CA3AF]">
            Safe transition distance: {data.safe_transition_zone_m} m ({data.reaction_distance_m} m react + {data.braking_distance_m} m brake)
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]"><span>Ladder Hardware Feed-In</span><TagChip tag="Assumed" /></div>
          <div className="mt-2 text-2xl font-bold text-[#E8B923]">{formatINR(data.hardware.estimated_cost_inr)}</div>
          <div className="mt-1 text-xs text-[#9CA3AF]">
            {data.hardware.sign_plates} sign plates · {data.hardware.rumble_strip_sets} rumble sets · {data.hardware.extra_transition_studs} transition studs
          </div>
        </div>
      </div>

      {/* Gradient Strip + Clickable Speed-Step Ladder */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#E6E8EB]">Speed-Step Interval Ladder (Click Pins for Prescribed Cues)</h2>
          <TagChip tag="Suggested" />
        </div>

        <div className="relative pt-2 pb-6">
          <div className="h-3 w-full rounded-full" style={{ background: 'linear-gradient(90deg, #38BDF8 0%, #E8B923 55%, #E5484D 100%)' }} />
          <div className="mt-2 flex justify-between">
            {data.ladder.map((step) => (
              <button
                key={step.step_index}
                type="button"
                onClick={() => setSelectedStep(step)}
                className={`flex flex-col items-center rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                  selectedStep?.step_index === step.step_index
                    ? 'border-[#E8B923] bg-[#241F0E] text-[#E6E8EB]'
                    : 'border-zinc-800 bg-[#1A1A1D] text-[#9CA3AF]'
                }`}
              >
                <span className="font-bold text-[#E6E8EB]">~{step.distance_before_curve_m} m</span>
                <span className="text-[#E8B923] font-semibold">{step.target_speed_kmh} km/h</span>
              </button>
            ))}
          </div>
        </div>

        {selectedStep && (
          <div className="rounded-lg border border-[#E8B923]/40 bg-[#19160E] p-3 text-xs">
            <div className="font-semibold text-[#E8B923]">
              At ~{selectedStep.distance_before_curve_m} m before curve ({selectedStep.target_speed_kmh} km/h): {selectedStep.prescribed_cue}
            </div>
            <div className="mt-1 text-zinc-300">Why it works: {selectedStep.rationale}</div>
          </div>
        )}
      </div>

      {/* Editable Village Crossing Schedule (config/local_overrides.json) */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#E6E8EB] flex items-center gap-1.5">
            <Clock className="h-4 w-4 text-[#E8B923]" /> Village School &amp; Market Peak Hours (Local Override)
          </h2>
          <div className="flex items-center gap-2">
            <TagChip tag="Assumed" />
            <button
              type="button"
              onClick={handleSaveOverrides}
              className="rounded-lg bg-[#E8B923] px-3 py-1 text-xs font-bold text-[#0A0A0A]"
            >
              Save Schedule
            </button>
          </div>
        </div>
        {savedMsg && <p className="text-xs text-emerald-400">{savedMsg}</p>}
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {overrides.village_peak_windows.map((win, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-[#101012] p-2.5 text-xs">
              <input
                type="text"
                value={win.label}
                aria-label="Peak window label"
                onChange={(e) => {
                  const next = [...overrides.village_peak_windows];
                  next[idx] = { ...next[idx], label: e.target.value };
                  setOverrides({ ...overrides, village_peak_windows: next });
                }}
                className="flex-1 rounded border border-zinc-700 bg-[#151515] px-2 py-1 text-[#E6E8EB]"
              />
              <input
                type="number"
                min={0}
                max={23}
                value={win.start_hour}
                aria-label="Start hour"
                onChange={(e) => {
                  const next = [...overrides.village_peak_windows];
                  next[idx] = { ...next[idx], start_hour: Number(e.target.value) };
                  setOverrides({ ...overrides, village_peak_windows: next });
                }}
                className="w-14 rounded border border-zinc-700 bg-[#151515] px-2 py-1 text-[#E6E8EB]"
              />
              <span>to</span>
              <input
                type="number"
                min={0}
                max={23}
                value={win.end_hour}
                aria-label="End hour"
                onChange={(e) => {
                  const next = [...overrides.village_peak_windows];
                  next[idx] = { ...next[idx], end_hour: Number(e.target.value) };
                  setOverrides({ ...overrides, village_peak_windows: next });
                }}
                className="w-14 rounded border border-zinc-700 bg-[#151515] px-2 py-1 text-[#E6E8EB]"
              />
              <input
                type="number"
                min={20}
                max={80}
                value={win.suggested_speed_kmh}
                aria-label="Suggested peak speed"
                onChange={(e) => {
                  const next = [...overrides.village_peak_windows];
                  next[idx] = { ...next[idx], suggested_speed_kmh: Number(e.target.value) };
                  setOverrides({ ...overrides, village_peak_windows: next });
                }}
                className="w-16 rounded border border-zinc-700 bg-[#151515] px-2 py-1 text-[#E8B923] font-semibold"
              />
              <span className="text-[#9CA3AF]">km/h</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
