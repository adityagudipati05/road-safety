import React, { useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, Clock } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { LockedTabGate, PartialReadinessBanner } from '../components/LockedTabGate.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';

export function SafeSpeedTab() {
  const { activeCaseId, activeCase, readiness, mode } = useCaseContext();
  const [vehicle, setVehicle] = useState('car');
  const [night, setNight] = useState(false);
  const [data, setData] = useState(null);
  const [overrides, setOverrides] = useState({ village_peak_windows: [], notes: '' });
  const [savedMsg, setSavedMsg] = useState('');
  const [selectedStep, setSelectedStep] = useState(null);

  const gateStatus = readiness?.safe_speed?.status || 'locked';

  useEffect(() => {
    if (!activeCaseId || gateStatus === 'locked') {
      setData(null);
      return;
    }
    let alive = true;
    Promise.all([
      api.getCaseDecelLadder(activeCaseId, { vehicle, mode, night }),
      api.getLocalOverrides(),
    ])
      .then(([dl, ov]) => {
        if (!alive) return;
        setData(dl);
        setOverrides({ village_peak_windows: ov.village_peak_windows || [], notes: ov.notes || '' });
        setSelectedStep(dl.ladder?.[0] || null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [activeCaseId, activeCase, gateStatus, mode, vehicle, night]);

  const handleSaveOverrides = async () => {
    try {
      await api.saveLocalOverrides(overrides);
      setSavedMsg('Saved local schedule to config/local_overrides.json');
      setTimeout(() => setSavedMsg(''), 3000);
    } catch (e) {
      setSavedMsg(e.message);
    }
  };

  if (!activeCaseId || gateStatus === 'locked') {
    return <LockedTabGate tabKey="safe_speed" title="Safe Speed & Curve Trap Deceleration Ladder" accentClass="text-blueGeom-ink" />;
  }
  if (!data) return <div className="p-6 text-sm text-textSecondary">Loading safe speed &amp; deceleration ladder...</div>;
  if (data.status === 'locked' || !data.safe_speed) {
    return <LockedTabGate tabKey="safe_speed" title="Safe Speed & Curve Trap Deceleration Ladder" accentClass="text-blueGeom-ink" />;
  }

  const ss = data.safe_speed;

  return (
    <div className="space-y-5">
      <PartialReadinessBanner tabKey="safe_speed" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-textPrimary">Safe Speed &amp; Curve Trap Deceleration Ladder</h1>
          <p className="text-xs text-textSecondary">
            V_safe = √(127 · R · (e + f)) · Gentle decel a = {data.comfortable_decel_mps2} m/s² ({mode}) · Reaction t_r = {data.reaction_time_s} s
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex gap-1 rounded-lg border border-borderStrong bg-panel p-1">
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
          <button
            type="button"
            onClick={() => setNight((n) => !n)}
            aria-pressed={night}
            className={`rounded-lg border px-3 py-1.5 font-medium ${
              night ? 'border-amberAccent bg-amberAccent text-bg font-semibold' : 'border-borderStrong bg-panel text-textPrimary'
            }`}
          >
            {night ? 'Night (-5 km/h)' : 'Daylight'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between text-xs text-textSecondary">
            <span>Posted vs. Recommended Safe Speed</span>
            <TagChip tag="Calculated" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-textPrimary">{ss.posted_speed_limit_kmh}</span>
            <span className="text-sm text-textSecondary">→</span>
            <span className="text-3xl font-bold text-blueGeom-ink">{ss.recommended_safe_speed_kmh} km/h</span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs">
            {ss.safe_speed_violation ? (
              <span className="flex items-center gap-1 font-semibold text-redDanger-ink">
                <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" /> Safe-speed violation (+{ss.exceedance_kmh} km/h)
              </span>
            ) : (
              <span className="flex items-center gap-1 text-tealSafe-ink">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Within curve/section safe speed
              </span>
            )}
          </div>
        </div>

        <div
          className={`rounded-xl border p-4 ${
            data.panic_risk ? 'border-redDanger-line bg-redDanger-soft' : 'border-borderTone bg-panel'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-textSecondary">
            <span>Braking Risk Badge</span>
            <TagChip tag="Calculated" />
          </div>
          <div className={`mt-2 text-lg font-bold ${data.panic_risk ? 'text-redDanger-ink' : 'text-textPrimary'}`}>
            Panic-Braking Decel: {data.panic_braking_decel_mps2} m/s²
          </div>
          <div className="mt-1 text-xs text-tealSafe-ink">
            With Stepped Warning Zone: {data.comfortable_decel_mps2} m/s² (Smooth Transition)
          </div>
          <div className="mt-1 text-[11px] text-textSecondary">
            Safe transition distance: {data.safe_transition_zone_m} m ({data.reaction_distance_m} m react + {data.braking_distance_m} m brake)
          </div>
        </div>

        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between text-xs text-textSecondary">
            <span>Ladder Hardware Feed-In</span>
            <TagChip tag="Assumed" />
          </div>
          <div className="mt-2 text-2xl font-bold text-gold-ink">{formatINR(data.hardware?.estimated_cost_inr || 0)}</div>
          <div className="mt-1 text-xs text-textSecondary">
            {data.hardware?.sign_plates || 0} sign plates · {data.hardware?.rumble_strip_sets || 0} rumble sets ·{' '}
            {data.hardware?.extra_transition_studs || 0} transition studs
          </div>
        </div>
      </div>

      <div className="space-y-4 rounded-xl border border-borderTone bg-panel p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-textPrimary">Speed-Step Interval Ladder (Click Pins for Prescribed Cues)</h2>
          <TagChip tag="Suggested" />
        </div>

        <div className="relative pb-6 pt-2">
          <div className="h-3 w-full rounded-full" style={{ background: 'var(--grad-risk)' }} />
          <div className="mt-2 flex flex-wrap justify-between gap-2">
            {(data.ladder || []).map((step) => (
              <button
                key={step.step_index}
                type="button"
                onClick={() => setSelectedStep(step)}
                className={`flex flex-col items-center rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                  selectedStep?.step_index === step.step_index
                    ? 'border-gold bg-gold-soft text-textPrimary'
                    : 'border-borderTone bg-panelRaised text-textSecondary'
                }`}
              >
                <span className="font-bold text-textPrimary">~{step.distance_before_curve_m} m</span>
                <span className="font-semibold text-blueGeom-ink">{step.target_speed_kmh} km/h</span>
              </button>
            ))}
          </div>
        </div>

        {selectedStep && (
          <div className="rounded-lg border border-gold-line bg-gold-soft p-3 text-xs">
            <div className="font-semibold text-gold-ink">
              At ~{selectedStep.distance_before_curve_m} m before curve ({selectedStep.target_speed_kmh} km/h):{' '}
              {selectedStep.prescribed_cue}
            </div>
            <div className="mt-1 text-textPrimary">Why it works: {selectedStep.rationale}</div>
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-xl border border-borderTone bg-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-textPrimary">
            <Clock className="h-4 w-4 text-amberAccent-ink" aria-hidden="true" /> Village School &amp; Market Peak Hours (Local Override)
          </h2>
          <div className="flex items-center gap-2">
            <TagChip tag="Assumed" />
            <button
              type="button"
              onClick={handleSaveOverrides}
              className="rounded-lg bg-gold px-3 py-1 text-xs font-bold text-bg"
            >
              Save Schedule
            </button>
          </div>
        </div>
        {savedMsg && <p className="text-xs text-tealSafe-ink">{savedMsg}</p>}
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {overrides.village_peak_windows.map((win, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-2 rounded-lg border border-borderTone bg-panelInset p-2.5 text-xs">
              <input
                type="text"
                value={win.label}
                aria-label="Peak window label"
                onChange={(e) => {
                  const next = [...overrides.village_peak_windows];
                  next[idx] = { ...next[idx], label: e.target.value };
                  setOverrides({ ...overrides, village_peak_windows: next });
                }}
                className="flex-1 rounded border border-borderStrong bg-panel px-2 py-1 text-textPrimary"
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
                className="w-14 rounded border border-borderStrong bg-panel px-2 py-1 text-textPrimary"
              />
              <span className="text-textMuted">to</span>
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
                className="w-14 rounded border border-borderStrong bg-panel px-2 py-1 text-textPrimary"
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
                className="w-16 rounded border border-borderStrong bg-panel px-2 py-1 font-semibold text-gold-ink"
              />
              <span className="text-textSecondary">km/h</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
