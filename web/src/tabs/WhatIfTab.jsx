import React, { useEffect, useState } from 'react';
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { LockedTabGate, PartialReadinessBanner } from '../components/LockedTabGate.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { WhyButton } from '../components/WhyButton.jsx';
import { formatINR } from '../utils/format.js';

export function WhatIfTab() {
  const { activeCaseId, activeCase, readiness, mode } = useCaseContext();
  const [twin, setTwin] = useState(null);
  const [edits, setEdits] = useState(null);
  const [result, setResult] = useState(null);

  // Unstated severity conditions stay null so backend marginalises them empirically (§4.6)
  const [sevReq, setSevReq] = useState({
    light: '',
    road_surface: '',
    weather: '',
    primary_vehicle: '',
    cause: '',
  });
  const [sevRes, setSevRes] = useState(null);

  const gateStatus = readiness?.whatif?.status || 'locked';

  useEffect(() => {
    if (!activeCaseId || gateStatus === 'locked') {
      setTwin(null);
      setEdits(null);
      setResult(null);
      return;
    }
    let alive = true;
    api.getCaseTwin(activeCaseId).then((res) => {
      if (!alive) return;
      const t = res.twin;
      setTwin(t);
      setEdits({
        posted_speed_limit_kmh: t.road?.posted_speed_limit_kmh ?? null,
        street_lit: t.road?.street_lit ? 1 : 0,
        shoulder_paved: t.road?.shoulder_paved ? 1 : 0,
        has_solar_studs: t.treatments?.has_solar_studs ? 1 : 0,
        has_chevrons: t.treatments?.has_chevrons ? 1 : 0,
        has_rumble_strips: t.treatments?.has_rumble_strips ? 1 : 0,
        has_speed_signs: t.treatments?.has_speed_signs ? 1 : 0,
        drainage_poor: t.road?.drainage_poor ? 1 : 0,
        surface_type: t.road?.surface_type || 'bitumen',
        mode,
      });
    });
    return () => {
      alive = false;
    };
  }, [activeCaseId, activeCase, gateStatus, mode]);

  useEffect(() => {
    if (!activeCaseId || !edits || gateStatus === 'locked') return;
    let alive = true;
    api
      .runCaseWhatIf(activeCaseId, { ...edits, mode })
      .then((res) => alive && setResult(res))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [activeCaseId, edits, mode, gateStatus]);

  useEffect(() => {
    if (!activeCaseId) {
      setSevRes(null);
      return;
    }
    const hasCond = Object.values(sevReq).some((v) => v !== '');
    if (readiness?.severity?.status === 'locked' && !hasCond) {
      setSevRes(null);
      return;
    }
    let alive = true;
    const go = async () => {
      try {
        if (readiness?.severity?.status === 'locked' && hasCond) {
          await api.patchCase(activeCaseId, { conditionsForSeverity: sevReq });
        }
        const res = await api.getCaseSeverity(activeCaseId, sevReq);
        if (alive) setSevRes(res);
      } catch {
        // leave empty if still locked
      }
    };
    go();
    return () => {
      alive = false;
    };
  }, [activeCaseId, sevReq, readiness]);

  if (!activeCaseId || gateStatus === 'locked') {
    return <LockedTabGate tabKey="whatif" title="What-If Simulator & Severity" accentClass="text-violetSim-ink" />;
  }
  if (!twin || !edits || !result) {
    return <div className="p-6 text-sm text-textSecondary">Loading What-If simulator...</div>;
  }

  const chartData = [
    {
      metric: 'Risk Score (0–100)',
      Current: result.before.risk_score,
      Proposed: result.after_config_authoritative.risk_score,
    },
    {
      metric: 'Posted Limit (km/h)',
      Current: result.before.posted_speed_limit_kmh,
      Proposed: result.after_geometry.posted_speed_limit_kmh,
    },
    {
      metric: 'Safe Speed (km/h)',
      Current: result.before.recommended_safe_speed_kmh,
      Proposed: result.after_geometry.recommended_safe_speed_kmh,
    },
  ];

  return (
    <div className="space-y-5">
      <PartialReadinessBanner tabKey="whatif" />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-textPrimary">
            What-If Engineering Simulator &amp; Conditional Severity — {twin.display_name}
          </h1>
          <p className="text-xs text-textSecondary">
            Edit parameters or toggle treatments to compare Authoritative Config Effects vs. Model Re-Score.
          </p>
        </div>
        <WhyButton title="Config Effect vs. Model Re-Score">
          <p>{result.tooltip_note}</p>
        </WhyButton>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-3 rounded-xl border border-borderTone bg-panel p-4 text-xs">
          <h2 className="text-sm font-semibold text-textPrimary">Edit Parameters &amp; Treatments</h2>
          <div>
            <div className="flex justify-between">
              <span className="text-textSecondary">Posted Speed Limit</span>
              <strong className="text-violetSim-ink">{edits.posted_speed_limit_kmh} km/h</strong>
            </div>
            <input
              type="range"
              min={30}
              max={100}
              step={5}
              value={edits.posted_speed_limit_kmh}
              onChange={(e) => setEdits({ ...edits, posted_speed_limit_kmh: Number(e.target.value) })}
              className="mt-1 w-full accent-gold"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            {[
              ['has_solar_studs', 'Solar Studs'],
              ['has_chevrons', 'Chevrons'],
              ['has_rumble_strips', 'Rumble Strips'],
              ['has_speed_signs', 'Speed Signs'],
              ['street_lit', 'Street Lighting'],
              ['shoulder_paved', 'Paved Shoulder'],
            ].map(([key, lbl]) => (
              <button
                key={key}
                type="button"
                aria-pressed={Boolean(edits[key])}
                onClick={() => setEdits({ ...edits, [key]: edits[key] ? 0 : 1 })}
                className={`rounded-lg border px-2.5 py-2 text-left font-medium ${
                  edits[key]
                    ? 'border-violetSim bg-violetSim-soft text-violetSim-ink'
                    : 'border-borderStrong bg-panelRaised text-textSecondary'
                }`}
              >
                {lbl}: {edits[key] ? 'ON' : 'OFF'}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <label htmlFor="whatif-surface" className="text-textSecondary">
              Surface Type
            </label>
            <select
              id="whatif-surface"
              value={edits.surface_type}
              onChange={(e) => setEdits({ ...edits, surface_type: e.target.value })}
              className="w-full rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1.5 text-textPrimary"
            >
              <option value="bitumen">Bitumen</option>
              <option value="bitumen_hfst">Bitumen + HFST (High Friction)</option>
              <option value="concrete">Cement Concrete</option>
              <option value="gravel_wbm">Gravel / WBM</option>
            </select>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-borderTone bg-panel p-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-textPrimary">Before vs. After (Estimated Effect)</h2>
            <div className="flex items-center gap-2">
              <TagChip tag="Assumed" />
              <span className="text-xs font-semibold text-gold-ink">Added Cost: {formatINR(result.estimated_cost_inr)}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-lg bg-panelRaised p-3">
              <div className="text-textSecondary">Current Risk</div>
              <div className="text-2xl font-bold text-textPrimary">{result.before.risk_score}/100</div>
              <div className="text-textSecondary">{(result.before.risk_prob * 100).toFixed(1)}% FS prob</div>
            </div>
            <div className="rounded-lg border border-gold-line bg-gold-soft p-3">
              <div className="flex items-center justify-between text-textSecondary">
                <span>Config Effect (Authoritative)</span>
                <TagChip tag="Assumed" />
              </div>
              <div className="text-2xl font-bold text-gold-ink">
                {result.after_config_authoritative.risk_score}/100 (
                {result.after_config_authoritative.delta_score >= 0 ? '+' : ''}
                {result.after_config_authoritative.delta_score})
              </div>
              <div className="text-textSecondary">
                {(result.after_config_authoritative.risk_prob * 100).toFixed(1)}% FS prob
              </div>
            </div>
            <div className="rounded-lg border border-violetSim-line bg-violetSim-soft p-3">
              <div className="flex items-center justify-between text-textSecondary">
                <span>Model Re-Score (Reference)</span>
                <TagChip tag="Model" />
              </div>
              <div className="text-2xl font-bold text-violetSim-ink">
                {result.after_model_rescore.risk_score}/100 (
                {result.after_model_rescore.delta_score >= 0 ? '+' : ''}
                {result.after_model_rescore.delta_score})
              </div>
              <div className="text-textSecondary">
                {(result.after_model_rescore.risk_prob * 100).toFixed(1)}% FS prob
              </div>
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <XAxis dataKey="metric" stroke="var(--text)" fontSize={11} />
                <YAxis stroke="var(--text-secondary)" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Current" fill="var(--slate)" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Proposed" fill="var(--violet)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand">{result.caption}</p>
        </div>
      </div>

      {/* Marginalised Crash Severity Model */}
      <div className="space-y-3 rounded-xl border border-borderTone bg-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-textPrimary">
              Crash Severity Estimator — P(Fatal or Serious | Crash Conditions)
            </h2>
            <p className="text-xs text-textSecondary">
              Leave any field as &quot;Marginalise (unstated)&quot; to average over matching training crashes rather than guessing defaults.
            </p>
          </div>
          <TagChip tag="Model" />
        </div>

        {!sevRes && readiness?.severity?.status === 'locked' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orangeAccent-line bg-orangeAccent-soft p-3 text-xs text-orangeAccent-ink">
            <span>Select any condition below or opt in to empirical marginalisation across all training crashes.</span>
            <button
              type="button"
              onClick={async () => {
                await api.patchCase(activeCaseId, { acceptAllConditionsMarginal: true });
                const res = await api.getCaseSeverity(activeCaseId, sevReq);
                setSevRes(res);
              }}
              className="rounded-lg border border-gold bg-gold px-3 py-1 font-semibold text-bg"
            >
              Evaluate Marginalised Severity
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-6">
          <label className="space-y-1">
            <span className="text-textSecondary">Light</span>
            <select
              value={sevReq.light}
              onChange={(e) => setSevReq({ ...sevReq, light: e.target.value })}
              className="w-full rounded border border-borderStrong bg-panelInset p-1.5 text-textPrimary"
            >
              <option value="">Marginalise (unstated)</option>
              <option value="day">Day</option>
              <option value="dawn_dusk">Dawn/Dusk</option>
              <option value="night">Night</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-textSecondary">Surface</span>
            <select
              value={sevReq.road_surface}
              onChange={(e) => setSevReq({ ...sevReq, road_surface: e.target.value })}
              className="w-full rounded border border-borderStrong bg-panelInset p-1.5 text-textPrimary"
            >
              <option value="">Marginalise (unstated)</option>
              <option value="dry">Dry</option>
              <option value="wet">Wet</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-textSecondary">Weather</span>
            <select
              value={sevReq.weather}
              onChange={(e) => setSevReq({ ...sevReq, weather: e.target.value })}
              className="w-full rounded border border-borderStrong bg-panelInset p-1.5 text-textPrimary"
            >
              <option value="">Marginalise (unstated)</option>
              <option value="clear">Clear</option>
              <option value="rain">Rain</option>
              <option value="fog">Fog</option>
              <option value="dust">Dust</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-textSecondary">Road User</span>
            <select
              value={sevReq.primary_vehicle}
              onChange={(e) => setSevReq({ ...sevReq, primary_vehicle: e.target.value })}
              className="w-full rounded border border-borderStrong bg-panelInset p-1.5 text-textPrimary"
            >
              <option value="">Marginalise (unstated)</option>
              <option value="two_wheeler">Two-Wheeler</option>
              <option value="pedestrian">Pedestrian</option>
              <option value="car">Car</option>
              <option value="truck">Truck</option>
              <option value="bus">Bus</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-textSecondary">Cause</span>
            <select
              value={sevReq.cause}
              onChange={(e) => setSevReq({ ...sevReq, cause: e.target.value })}
              className="w-full rounded border border-borderStrong bg-panelInset p-1.5 text-textPrimary"
            >
              <option value="">Marginalise (unstated)</option>
              <option value="over_speeding">Over-speeding</option>
              <option value="poor_visibility">Poor visibility</option>
              <option value="wrong_side_or_overtaking">Wrong-side / overtaking</option>
              <option value="drunk_driving">Drunk driving</option>
              <option value="other_human_error">Other human error</option>
            </select>
          </label>
          <div className="rounded-lg border border-orangeAccent-line bg-orangeAccent-soft p-2 text-center">
            <div className="text-[11px] text-textSecondary">Fatal/Serious Chance</div>
            <div className="text-xl font-bold text-orangeAccent-ink">
              {sevRes ? `${(sevRes.prob_fatal_or_serious * 100).toFixed(1)}%` : '—'}
            </div>
            {sevRes?.matched_n != null && (
              <div className="text-[10px] text-textMuted">n={sevRes.matched_n} matched crashes</div>
            )}
          </div>
        </div>
        {sevRes?.marginalization_note && (
          <p className="text-xs text-textSecondary">{sevRes.marginalization_note}</p>
        )}
      </div>
    </div>
  );
}
