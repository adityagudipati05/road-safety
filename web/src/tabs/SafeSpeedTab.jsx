import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { NeedMissingNotice } from '../components/NeedMissingNotice.jsx';
import { Card, Disclosure, SectionHeader } from '../components/ui.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';

export function SafeSpeedTab({ embedded = false }) {
  const { activeCaseId, activeCase, activeResult, readiness, mode, setMode } = useCaseContext();
  const [vehicle, setVehicle] = useState('car');
  const [night, setNight] = useState(false);
  const [data, setData] = useState(null);
  const [selectedStep, setSelectedStep] = useState(null);
  const [habitProof, setHabitProof] = useState(false);
  const [windowsDraft, setWindowsDraft] = useState([]);
  const [windowsNote, setWindowsNote] = useState('');
  const [windowsStatus, setWindowsStatus] = useState('');
  const [editingWindows, setEditingWindows] = useState(false);

  const gateStatus = readiness?.safe_speed?.status || 'locked';
  const missingFields = readiness?.safe_speed?.missing_hard || [];

  const evalWeather = activeCase?.fields?.eval_weather?.value || activeCase?.conditions_for_severity?.weather || null;
  const evalLight = activeCase?.fields?.eval_light?.value || activeCase?.conditions_for_severity?.light || null;
  const evalVehicle = activeCase?.fields?.eval_primary_vehicle?.value || activeCase?.conditions_for_severity?.primary_vehicle || null;

  useEffect(() => {
    if (evalWeather === 'rain') setMode('monsoon');
    else if (evalWeather === 'clear') setMode('dry');
  }, [activeCaseId, evalWeather, setMode]);

  useEffect(() => {
    if (evalLight === 'night') setNight(true);
    else if (evalLight === 'day') setNight(false);
  }, [activeCaseId, evalLight]);

  useEffect(() => {
    if (evalVehicle && ['car', 'truck', 'two_wheeler'].includes(evalVehicle)) {
      setVehicle(evalVehicle);
    }
  }, [activeCaseId, evalVehicle]);

  useEffect(() => {
    let alive = true;
    api
      .getLocalOverrides()
      .then((res) => {
        if (!alive) return;
        setWindowsDraft(Array.isArray(res.village_peak_windows) ? res.village_peak_windows : []);
        setWindowsNote(res.notes || '');
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!activeCaseId || gateStatus === 'locked') {
      setData(null);
      return;
    }
    let alive = true;
    api
      .getCaseDecelLadder(activeCaseId, { vehicle, mode, night })
      .then((dl) => {
        if (!alive) return;
        setData(dl);
        setSelectedStep(dl.ladder?.[0] || null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [activeCaseId, activeCase, gateStatus, mode, vehicle, night]);

  if (!activeCaseId || gateStatus === 'locked') {
    return (
      <NeedMissingNotice
        missing={missingFields}
        inline={embedded}
        title={embedded ? '4. Speed' : null}
      />
    );
  }
  if (!data) {
    return <Card className="text-caption text-textSecondary">Loading safe speed &amp; night visibility...</Card>;
  }
  if (data.status === 'locked' || !data.safe_speed) {
    return (
      <NeedMissingNotice
        missing={data.missing_hard || missingFields}
        inline={embedded}
        title={embedded ? '4. Speed' : null}
      />
    );
  }

  const ss = data.safe_speed;
  const twin = activeResult?.twin;
  const studPlan = twin?.stud_plan;
  const nightVis = twin?.night_visibility;

  return (
    <Card className="space-y-4">
      <SectionHeader
        number={4}
        title="Speed"
        subtitle={`Safe speed, deceleration ladder (a=${data.comfortable_decel_mps2} m/s², t_r=${data.reaction_time_s} s) and night visibility`}
        right={
          <div className="flex flex-wrap items-center gap-2 text-caption">
            <div className="flex gap-1 rounded-lg border border-borderStrong bg-panelInset p-0.5" role="group" aria-label="Weather condition">
              {['dry', 'monsoon'].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  aria-pressed={mode === m}
                  className={`rounded px-2 py-1 capitalize ${
                    mode === m ? 'bg-gold font-semibold text-bg' : 'text-textSecondary'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="flex gap-1 rounded-lg border border-borderStrong bg-panelInset p-0.5" role="group" aria-label="Vehicle type">
              {['car', 'truck', 'two_wheeler'].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVehicle(v)}
                  aria-pressed={vehicle === v}
                  className={`rounded px-2 py-1 capitalize ${
                    vehicle === v ? 'bg-gold font-semibold text-bg' : 'text-textSecondary'
                  }`}
                >
                  {v.replace('_', '-')}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setNight((n) => !n)}
              aria-pressed={night}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold ${
                night ? 'border-gold bg-gold-soft text-gold-ink' : 'border-borderStrong bg-panelInset text-textSecondary'
              }`}
            >
              {night ? <Moon className="h-3.5 w-3.5" aria-hidden="true" /> : <Sun className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{night ? 'Night' : 'Day'}</span>
            </button>

            <button
              type="button"
              data-testid="habit-proof-toggle"
              onClick={() => setHabitProof((h) => !h)}
              aria-pressed={habitProof}
              className={`rounded-lg border px-2.5 py-1 font-semibold ${
                habitProof ? 'border-gold bg-gold-soft text-gold-ink' : 'border-borderStrong bg-panelInset text-textSecondary'
              }`}
            >
              Habit-proof layout
            </button>
          </div>
        }
      />

      {/* Row 3: Safe speed & deceleration ladder | Night visibility */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Safe Speed & Deceleration Ladder */}
        <div className="space-y-3 rounded-xl border border-borderTone bg-panelInset p-4 lg:col-span-6">
          <div className="flex items-center justify-between">
            <span className="text-body font-semibold text-textPrimary">Safe Speed &amp; Deceleration Ladder</span>
            <TagChip tag="Calculated" />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className={`rounded-lg border p-3 ${ss.safe_speed_violation ? 'border-redDanger-line bg-redDanger-soft' : 'border-borderTone bg-panel'}`}>
              <div className="text-caption text-textSecondary">Curve Safe Speed</div>
              <div className={`num-tabular mt-0.5 text-xl font-bold ${ss.safe_speed_violation ? 'text-redDanger-ink' : 'text-tealSafe-ink'}`}>
                {ss.curve_safe_speed_kmh != null ? `${ss.curve_safe_speed_kmh} km/h` : 'Straight road'}
              </div>
              <div className="text-caption text-textSecondary">
                Posted {ss.posted_speed_limit_kmh} km/h
              </div>
            </div>

            <div className="rounded-lg border border-borderTone bg-panel p-3">
              <div className="text-caption text-textSecondary">Transition Zone</div>
              <div className="num-tabular mt-0.5 text-xl font-bold text-textPrimary">
                {data.safe_transition_zone_m} m
              </div>
              <div className="text-caption text-textSecondary">
                Panic decel {data.panic_braking_decel_mps2} m/s&sup2;
              </div>
            </div>
          </div>

          {twin?.gravel_skid && (twin.gravel_skid.status === 'triggered' || twin.gravel_skid.status === 'needs_input') && (
            <div data-testid="safespeed-gravel-advisory" className="rounded-lg border border-gold-line bg-gold-soft p-3 text-caption">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-gold-ink">Two-Wheeler Gravel Corner Advisory</span>
                <TagChip tag={twin.gravel_skid.tag || 'Assumed'} />
              </div>
              <div className="mt-1 text-textPrimary">{twin.gravel_skid.reason}</div>
              {twin.gravel_skid.two_wheeler_gravel_safe_speed_kmh != null && (
                <div className="mt-1 text-textSecondary">
                  Two-wheeler advisory: <strong className="text-redDanger-ink">{twin.gravel_skid.two_wheeler_gravel_safe_speed_kmh} km/h</strong> (down from {twin.gravel_skid.two_wheeler_normal_safe_speed_kmh} km/h).
                </div>
              )}
            </div>
          )}

          {(data.ladder || []).length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {(data.ladder || []).map((step) => (
                  <button
                    key={step.step_index}
                    type="button"
                    onClick={() => setSelectedStep(step)}
                    className={`flex flex-col items-center rounded-lg border px-2.5 py-1.5 text-caption ${
                      selectedStep?.step_index === step.step_index
                        ? 'border-gold bg-gold-soft font-semibold text-gold-ink'
                        : 'border-borderTone bg-panel text-textSecondary'
                    }`}
                  >
                    <span>~{step.distance_before_curve_m} m</span>
                    <span className="num-tabular font-bold text-textPrimary">{step.target_speed_kmh} km/h</span>
                  </button>
                ))}
              </div>
              {selectedStep && (
                <div className="rounded-lg border border-borderTone bg-panel p-2.5 text-caption text-textSecondary">
                  <strong className="text-textPrimary">~{selectedStep.distance_before_curve_m} m ({selectedStep.target_speed_kmh} km/h): </strong>
                  {selectedStep.prescribed_cue}
                </div>
              )}

              {habitProof && data.progressive_layout && (
                <div data-testid="progressive-layout-card" className="space-y-1.5 rounded-lg border border-gold-line bg-gold-soft p-3 text-caption">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-gold-ink">Habit-proof Progressive Staggering</span>
                    <TagChip tag={data.progressive_layout.tag || 'Assumed'} />
                  </div>
                  <div className="text-textPrimary">{data.progressive_layout.reason}</div>
                  {data.progressive_layout.enabled ? (
                    <div className="space-y-1 text-textSecondary">
                      <div>
                        <strong className="text-textPrimary">Positions (m before hazard): </strong>
                        {(data.progressive_layout.positions_m_from_hazard || []).join(' m → ')} m
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <span>Strips/bars: <strong className="text-textPrimary">{data.progressive_layout.count}</strong></span>
                        <span>Cost delta: <strong className="text-gold-ink">+{formatINR(data.progressive_layout.material_cost_delta_inr)}</strong> (+{data.progressive_layout.material_cost_delta_pct}%)</span>
                        <span className={data.progressive_layout.perception_ok ? 'text-tealSafe-ink' : 'text-redDanger-ink'}>
                          Perception window: {data.progressive_layout.final_perception_time_s} s (min {data.progressive_layout.perception_min_time_s} s)
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Night Visibility */}
        <div className="space-y-3 rounded-xl border border-borderTone bg-panelInset p-4 lg:col-span-6">
          <div className="flex items-center justify-between">
            <span className="text-body font-semibold text-textPrimary">Night Visibility &amp; Stud Plan</span>
            <TagChip tag="Assumed" />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-borderTone bg-panel p-3">
              <div className="text-caption text-textSecondary">IRC:35 Stud Count</div>
              <div className="num-tabular mt-0.5 text-xl font-bold text-gold-ink">
                {studPlan?.stud_count != null ? `${studPlan.stud_count} studs` : '--'}
              </div>
              <div className="text-caption text-textSecondary">
                {studPlan?.spacing_m != null ? `@ ${studPlan.spacing_m} m spacing` : 'Curve / straight delineation'}
              </div>
            </div>

            <div className="rounded-lg border border-borderTone bg-panel p-3">
              <div className="text-caption text-textSecondary">Solar Stud Estimate</div>
              <div className="num-tabular mt-0.5 text-xl font-bold text-textPrimary">
                {studPlan?.solar_total_cost_inr != null ? formatINR(studPlan.solar_total_cost_inr) : '--'}
              </div>
              <div className="text-caption text-textSecondary">
                {studPlan?.reflective_total_cost_inr != null ? `Reflective: ${formatINR(studPlan.reflective_total_cost_inr)}` : 'Unit rates Assumed'}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-borderTone bg-panel p-3 text-caption text-textSecondary">
            <div>
              <strong className="text-textPrimary">Street lighting: </strong>
              {twin?.road?.street_lit ? 'Street lights present along corridor.' : 'Unlit road — low-beam range limits night stopping distance; solar studs & chevrons recommended.'}
            </div>
            {nightVis?.headlight_overrun_note && (
              <div className="mt-1 text-redDanger-ink">{nightVis.headlight_overrun_note}</div>
            )}
          </div>

          {twin?.animal_crossing?.active && (
            <div data-testid="animal-crossing-overlay" className="rounded-lg border border-redDanger-line bg-redDanger-soft p-3 text-caption">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-redDanger-ink">
                  Animal Crossing Corridor ({twin.animal_crossing.animal_type})
                </span>
                <TagChip tag={twin.animal_crossing.tag || 'Assumed'} />
              </div>
              <div className="mt-1 text-textPrimary">{twin.animal_crossing.reason}</div>
            </div>
          )}

          {/* F2: Local Village Crossing Time-of-Day & Weekday Schedule Editor */}
          <div data-testid="village-schedule-editor" className="space-y-2 rounded-lg border border-borderTone bg-panel p-3 text-caption">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-textPrimary">Village Peak &amp; Haat Schedule ({windowsDraft.length})</span>
              <div className="flex items-center gap-1.5">
                <TagChip tag="Assumed" />
                <button
                  type="button"
                  onClick={() => setEditingWindows((e) => !e)}
                  className="rounded border border-borderStrong bg-panelInset px-2 py-0.5 text-textSecondary hover:border-gold-line hover:text-textPrimary"
                >
                  {editingWindows ? 'Done editing' : 'Edit windows'}
                </button>
              </div>
            </div>
            <p className="text-textMuted">
              Locals or field engineers can update school dispersal, market, or Tuesday haat timings here (saved to local_overrides).
            </p>

            {!editingWindows ? (
              <div className="space-y-1">
                {windowsDraft.map((w, idx) => (
                  <div key={idx} className="flex items-center justify-between rounded bg-panelInset px-2.5 py-1 text-textSecondary">
                    <span>
                      <strong className="text-textPrimary">{w.label}</strong>
                      {Array.isArray(w.days) && w.days.length > 0 ? ` (${w.days.join(', ')})` : ' (Daily)'}
                    </span>
                    <span className="num-tabular text-gold-ink">
                      {w.start_hour}:00–{w.end_hour}:00 &middot; {w.suggested_speed_kmh} km/h
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {windowsDraft.map((w, idx) => (
                  <div key={idx} className="space-y-1.5 rounded border border-borderStrong bg-panelInset p-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        aria-label={`Window ${idx + 1} label`}
                        value={w.label}
                        onChange={(e) => {
                          const next = [...windowsDraft];
                          next[idx] = { ...w, label: e.target.value };
                          setWindowsDraft(next);
                        }}
                        className="min-w-[120px] flex-1 rounded border border-borderTone bg-panel px-2 py-1 text-textPrimary"
                      />
                      <input
                        type="number"
                        aria-label={`Window ${idx + 1} start hour`}
                        min={0}
                        max={23}
                        value={w.start_hour}
                        onChange={(e) => {
                          const next = [...windowsDraft];
                          next[idx] = { ...w, start_hour: Number(e.target.value) };
                          setWindowsDraft(next);
                        }}
                        className="w-14 rounded border border-borderTone bg-panel px-1.5 py-1 text-textPrimary"
                      />
                      <span>to</span>
                      <input
                        type="number"
                        aria-label={`Window ${idx + 1} end hour`}
                        min={0}
                        max={23}
                        value={w.end_hour}
                        onChange={(e) => {
                          const next = [...windowsDraft];
                          next[idx] = { ...w, end_hour: Number(e.target.value) };
                          setWindowsDraft(next);
                        }}
                        className="w-14 rounded border border-borderTone bg-panel px-1.5 py-1 text-textPrimary"
                      />
                      <input
                        type="number"
                        aria-label={`Window ${idx + 1} speed limit`}
                        min={20}
                        max={80}
                        step={5}
                        value={w.suggested_speed_kmh}
                        onChange={(e) => {
                          const next = [...windowsDraft];
                          next[idx] = { ...w, suggested_speed_kmh: Number(e.target.value) };
                          setWindowsDraft(next);
                        }}
                        className="w-16 rounded border border-borderTone bg-panel px-1.5 py-1 text-textPrimary"
                      />
                      <span>km/h</span>
                      <button
                        type="button"
                        onClick={() => setWindowsDraft(windowsDraft.filter((_, j) => j !== idx))}
                        className="rounded border border-redDanger-line px-1.5 py-0.5 text-redDanger-ink"
                      >
                        Remove
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => {
                        const sel = Array.isArray(w.days) && w.days.includes(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              const curDays = Array.isArray(w.days) ? w.days : [];
                              const nextDays = sel ? curDays.filter((x) => x !== d) : [...curDays, d];
                              const next = [...windowsDraft];
                              next[idx] = { ...w, days: nextDays.length ? nextDays : undefined };
                              setWindowsDraft(next);
                            }}
                            aria-pressed={sel}
                            className={`rounded px-1.5 py-0.5 ${
                              sel ? 'bg-gold font-semibold text-bg' : 'border border-borderTone text-textMuted'
                            }`}
                          >
                            {d}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setWindowsDraft([
                        ...windowsDraft,
                        { label: 'Weekly Haat / Market', start_hour: 14, end_hour: 19, suggested_speed_kmh: 35, days: ['Tue'] },
                      ])
                    }
                    className="rounded border border-borderStrong bg-panelInset px-2.5 py-1 font-medium text-textPrimary hover:border-gold-line"
                  >
                    + Add window
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setWindowsStatus('Saving...');
                      try {
                        await api.saveLocalOverrides({ village_peak_windows: windowsDraft, notes: windowsNote });
                        setWindowsStatus('Saved local schedule');
                        setEditingWindows(false);
                      } catch (e) {
                        setWindowsStatus(e.message || 'Save failed');
                      }
                    }}
                    className="rounded bg-gold px-3 py-1 font-semibold text-bg"
                  >
                    Save schedule
                  </button>
                </div>
                {windowsStatus && <div className="text-tealSafe-ink">{windowsStatus}</div>}
              </div>
            )}
          </div>
        </div>
      </div>

      {selectedStep?.rationale && (
        <Disclosure title="Details: deceleration ladder rationale & physics basis" defaultOpen={false}>
          <p className="text-caption text-textSecondary">{selectedStep.rationale}</p>
        </Disclosure>
      )}
    </Card>
  );
}
