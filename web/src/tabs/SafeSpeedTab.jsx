import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { NeedMissingNotice } from '../components/NeedMissingNotice.jsx';
import { TagChip } from '../components/TagChip.jsx';

export function SafeSpeedTab({ embedded = false }) {
  const { activeCaseId, activeCase, readiness, mode, setMode } = useCaseContext();
  const [vehicle, setVehicle] = useState('car');
  const [night, setNight] = useState(false);
  const [data, setData] = useState(null);
  const [selectedStep, setSelectedStep] = useState(null);

  const gateStatus = readiness?.safe_speed?.status || 'locked';
  const missingFields = readiness?.safe_speed?.missing_hard || [];

  // Prefill Dry/Monsoon, Vehicle, and Day/Night from user-stated evaluation context (Prompt #10)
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
        title={embedded ? 'Safe Speed & Deceleration Ladder' : null}
      />
    );
  }
  if (!data) {
    return <div className="rounded-xl border border-borderTone bg-panel p-4 text-xs text-textSecondary">Loading safe speed &amp; deceleration ladder...</div>;
  }
  if (data.status === 'locked' || !data.safe_speed) {
    return (
      <NeedMissingNotice
        missing={data.missing_hard || missingFields}
        inline={embedded}
        title={embedded ? 'Safe Speed & Deceleration Ladder' : null}
      />
    );
  }

  const ss = data.safe_speed;

  return (
    <div className="space-y-4 rounded-2xl border border-borderTone bg-panel p-4">
      {/* Section 1: Header + 3 switches */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-textPrimary">3. Safe Speed &amp; Deceleration Ladder</h2>
          <p className="text-xs text-textSecondary">
            Deceleration a = {data.comfortable_decel_mps2} m/s² ({mode}) · Reaction time t_r = {data.reaction_time_s} s
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Switch 1: Dry / Monsoon */}
          <div className="flex gap-1 rounded-lg border border-borderStrong bg-panelInset p-1" role="group" aria-label="Weather condition">
            {['dry', 'monsoon'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
                className={`rounded-md px-2.5 py-1 capitalize ${
                  mode === m ? 'bg-blueGeom font-semibold text-bg' : 'text-textSecondary'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {/* Switch 2: Car / Truck / Two-wheeler */}
          <div className="flex gap-1 rounded-lg border border-borderStrong bg-panelInset p-1" role="group" aria-label="Vehicle type">
            {['car', 'truck', 'two_wheeler'].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVehicle(v)}
                aria-pressed={vehicle === v}
                className={`rounded-md px-2.5 py-1 capitalize ${
                  vehicle === v ? 'bg-blueGeom font-semibold text-bg' : 'text-textSecondary'
                }`}
              >
                {v.replace('_', '-')}
              </button>
            ))}
          </div>

          {/* Switch 3: Day / Night */}
          <div className="flex gap-1 rounded-lg border border-borderStrong bg-panelInset p-1" role="group" aria-label="Lighting condition">
            <button
              type="button"
              onClick={() => setNight(false)}
              aria-pressed={!night}
              className={`rounded-md px-2.5 py-1 ${!night ? 'bg-blueGeom font-semibold text-bg' : 'text-textSecondary'}`}
            >
              Day
            </button>
            <button
              type="button"
              onClick={() => setNight(true)}
              aria-pressed={night}
              className={`rounded-md px-2.5 py-1 ${night ? 'bg-blueGeom font-semibold text-bg' : 'text-textSecondary'}`}
            >
              Night
            </button>
          </div>
        </div>
      </div>

      {/* Section 2: Safe speeds */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-borderTone bg-panelInset p-4">
          <div className="flex items-center justify-between text-xs text-textSecondary">
            <span>Curve Safe Speed</span>
            <TagChip tag="Calculated" />
          </div>
          <div className="mt-1 text-2xl font-bold text-blueGeom-ink">
            {ss.curve_safe_speed_kmh != null ? `${ss.curve_safe_speed_kmh} km/h` : 'Straight road'}
          </div>
          <div className="mt-1 text-xs text-textSecondary">
            Posted limit: {ss.posted_speed_limit_kmh} km/h
            {ss.safe_speed_violation ? ` (+${ss.exceedance_kmh} km/h excess)` : ' (within limit)'}
          </div>
        </div>

        <div className="rounded-xl border border-borderTone bg-panelInset p-4">
          <div className="flex items-center justify-between text-xs text-textSecondary">
            <span>Straight / Section Safe Speed</span>
            <TagChip tag="Calculated" />
          </div>
          <div className="mt-1 text-2xl font-bold text-blueGeom-ink">
            {ss.straight_safe_speed_kmh ?? ss.recommended_safe_speed_kmh} km/h
          </div>
          <div className="mt-1 text-xs text-textSecondary">
            Overall recommended: {ss.recommended_safe_speed_kmh} km/h
          </div>
        </div>

        <div className="rounded-xl border border-borderTone bg-panelInset p-4">
          <div className="flex items-center justify-between text-xs text-textSecondary">
            <span>Required Deceleration Zone</span>
            <TagChip tag="Calculated" />
          </div>
          <div className="mt-1 text-2xl font-bold text-textPrimary">
            {data.safe_transition_zone_m} m
          </div>
          <div className="mt-1 text-xs text-textSecondary">
            Panic decel without warning: {data.panic_braking_decel_mps2} m/s²
          </div>
        </div>
      </div>

      {/* Section 3: Deceleration Ladder */}
      <div className="space-y-3 rounded-xl border border-borderTone bg-panelInset p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-textPrimary">Speed-Step Deceleration Ladder</h3>
          <TagChip tag="Suggested" />
        </div>

        <div className="flex flex-wrap gap-2">
          {(data.ladder || []).map((step) => (
            <button
              key={step.step_index}
              type="button"
              onClick={() => setSelectedStep(step)}
              className={`flex flex-col items-center rounded-lg border px-3 py-2 text-xs ${
                selectedStep?.step_index === step.step_index
                  ? 'border-blueGeom bg-blueGeom-soft text-blueGeom-ink font-semibold'
                  : 'border-borderTone bg-panelRaised text-textSecondary'
              }`}
            >
              <span>~{step.distance_before_curve_m} m</span>
              <span className="font-bold text-textPrimary">{step.target_speed_kmh} km/h</span>
            </button>
          ))}
        </div>

        {selectedStep && (
          <div className="rounded-lg border border-blueGeom-line bg-blueGeom-soft p-3 text-xs text-textPrimary">
            <strong>At ~{selectedStep.distance_before_curve_m} m ({selectedStep.target_speed_kmh} km/h): </strong>
            {selectedStep.prescribed_cue}. {selectedStep.rationale}
          </div>
        )}
      </div>
    </div>
  );
}
