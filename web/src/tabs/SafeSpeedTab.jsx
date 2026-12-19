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
