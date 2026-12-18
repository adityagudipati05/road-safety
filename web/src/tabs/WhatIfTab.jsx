import React, { useEffect, useState } from 'react';
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';
import { WhyButton } from '../components/WhyButton.jsx';
import { formatINR } from '../utils/format.js';

export function WhatIfTab({ stretchId, mode }) {
  const [twin, setTwin] = useState(null);
  const [edits, setEdits] = useState({
    posted_speed_limit_kmh: 60,
    street_lit: 0,
    shoulder_paved: 0,
    has_solar_studs: 0,
    has_chevrons: 0,
    has_rumble_strips: 0,
    has_speed_signs: 0,
    drainage_poor: 0,
    surface_type: 'bitumen',
    mode,
  });
  const [result, setResult] = useState(null);

  // Severity Estimator state
  const [sevReq, setSevReq] = useState({
    hour: 22,
    light: 'night',
    weather: 'rain',
    road_surface: 'wet',
    primary_vehicle: 'two_wheeler',
    cause: 'over_speeding',
    street_lit: false,
    posted_speed_limit_kmh: 80,
  });
  const [sevRes, setSevRes] = useState(null);

  useEffect(() => {
    api.getStretch(stretchId).then((t) => {
      setTwin(t);
      setEdits({
        posted_speed_limit_kmh: t.road.posted_speed_limit_kmh,
        street_lit: t.road.street_lit ? 1 : 0,
        shoulder_paved: t.road.shoulder_paved ? 1 : 0,
        has_solar_studs: t.treatments.has_solar_studs ? 1 : 0,
        has_chevrons: t.treatments.has_chevrons ? 1 : 0,
        has_rumble_strips: t.treatments.has_rumble_strips ? 1 : 0,
        has_speed_signs: t.treatments.has_speed_signs ? 1 : 0,
        drainage_poor: t.road.drainage_poor ? 1 : 0,
        surface_type: t.road.surface_type,
        mode,
      });
    });
  }, [stretchId, mode]);

  useEffect(() => {
    if (!twin) return;
    api.runWhatIf(stretchId, { ...edits, mode }).then(setResult).catch(() => {});
  }, [edits, stretchId, twin, mode]);

  useEffect(() => {
    api.predictSeverity(sevReq).then(setSevRes).catch(() => {});
  }, [sevReq]);

  if (!twin || !result) return <div className="p-6 text-sm text-[#9CA3AF]">Loading What-If simulator...</div>;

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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-[#E6E8EB]">What-If Engineering Simulator — {twin.display_name}</h1>
          <p className="text-xs text-[#9CA3AF]">Edit road parameters or toggle treatments to compare Authoritative Config Effects vs. Model Re-Score.</p>
        </div>
        <WhyButton title="Config Effect vs. Model Re-Score">
          <p>{result.tooltip_note}</p>
        </WhyButton>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Parameter Controls */}
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-3 text-xs">
          <h2 className="text-sm font-semibold text-[#E6E8EB]">Edit Parameters &amp; Treatments</h2>
          <div>
            <div className="flex justify-between">
              <span>Posted Speed Limit</span>
              <strong className="text-[#E8B923]">{edits.posted_speed_limit_kmh} km/h</strong>
            </div>
            <input
              type="range"
              min={30}
              max={100}
              step={5}
              value={edits.posted_speed_limit_kmh}
              onChange={(e) => setEdits({ ...edits, posted_speed_limit_kmh: Number(e.target.value) })}
              className="mt-1 w-full accent-[#E8B923]"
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
                  edits[key] ? 'border-[#E8B923] bg-[#241F0E] text-[#E8B923]' : 'border-zinc-700 bg-[#1A1A1D] text-zinc-300'
                }`}
              >
                {lbl}: {edits[key] ? 'ON' : 'OFF'}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <label className="text-[#9CA3AF]">Surface Type</label>
            <select
              value={edits.surface_type}
              onChange={(e) => setEdits({ ...edits, surface_type: e.target.value })}
              className="w-full rounded-lg border border-zinc-700 bg-[#0A0A0A] px-2.5 py-1.5 text-[#E6E8EB]"
            >
              <option value="bitumen">Bitumen</option>
              <option value="bitumen_hfst">Bitumen + HFST (High Friction)</option>
              <option value="concrete">Cement Concrete</option>
              <option value="gravel_wbm">Gravel / WBM</option>
            </select>
          </div>
        </div>

        {/* Paired Before / After Chart + Side-by-side Deltas */}
        <div className="lg:col-span-2 rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#E6E8EB]">Before vs. After (Estimated Effect)</h2>
            <div className="flex items-center gap-2">
              <TagChip tag="Assumed" />
              <span className="text-xs font-semibold text-[#E8B923]">Added Cost: {formatINR(result.estimated_cost_inr)}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-lg bg-[#1A1A1D] p-3">
              <div className="text-[#9CA3AF]">Current Risk</div>
              <div className="text-2xl font-bold text-[#E6E8EB]">{result.before.risk_score}/100</div>
              <div className="text-[#9CA3AF]">{(result.before.risk_prob * 100).toFixed(1)}% FS prob</div>
            </div>
            <div className="rounded-lg border border-[#E8B923]/50 bg-[#1C190E] p-3">
              <div className="flex items-center justify-between text-[#9CA3AF]"><span>Config Effect (Authoritative)</span><TagChip tag="Assumed" /></div>
              <div className="text-2xl font-bold text-[#E8B923]">
                {result.after_config_authoritative.risk_score}/100 ({result.after_config_authoritative.delta_score >= 0 ? '+' : ''}{result.after_config_authoritative.delta_score})
              </div>
              <div className="text-[#9CA3AF]">{(result.after_config_authoritative.risk_prob * 100).toFixed(1)}% FS prob</div>
            </div>
            <div className="rounded-lg bg-[#1A1A1D] p-3">
              <div className="flex items-center justify-between text-[#9CA3AF]"><span>Model Re-Score (Reference)</span><TagChip tag="Calculated" /></div>
              <div className="text-2xl font-bold text-sky-300">
                {result.after_model_rescore.risk_score}/100 ({result.after_model_rescore.delta_score >= 0 ? '+' : ''}{result.after_model_rescore.delta_score})
              </div>
              <div className="text-[#9CA3AF]">{(result.after_model_rescore.risk_prob * 100).toFixed(1)}% FS prob</div>
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <XAxis dataKey="metric" stroke="#E6E8EB" fontSize={11} />
                <YAxis stroke="#9CA3AF" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Current" fill="#6B7280" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Proposed" fill="#E8B923" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand">{result.caption}</p>
        </div>
      </div>

      {/* Second Model: Crash Severity Estimator */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#E6E8EB]">Crash Severity Estimator — P(Fatal or Serious | Crash Conditions)</h2>
            <p className="text-xs text-[#9CA3AF]">Second ML model trained on 54,014 simulated crash records (L2-LR + GBDT comparator).</p>
          </div>
          <TagChip tag="Calculated" />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6 text-xs">
          <label className="space-y-1">
            <span className="text-[#9CA3AF]">Light</span>
            <select value={sevReq.light} onChange={(e) => setSevReq({ ...sevReq, light: e.target.value })} className="w-full rounded border border-zinc-700 bg-[#0A0A0A] p-1.5">
              <option value="day">Day</option>
              <option value="dawn_dusk">Dawn/Dusk</option>
              <option value="night">Night</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[#9CA3AF]">Surface</span>
            <select value={sevReq.road_surface} onChange={(e) => setSevReq({ ...sevReq, road_surface: e.target.value })} className="w-full rounded border border-zinc-700 bg-[#0A0A0A] p-1.5">
              <option value="dry">Dry</option>
              <option value="wet">Wet</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[#9CA3AF]">Weather</span>
            <select value={sevReq.weather} onChange={(e) => setSevReq({ ...sevReq, weather: e.target.value })} className="w-full rounded border border-zinc-700 bg-[#0A0A0A] p-1.5">
              <option value="clear">Clear</option>
              <option value="rain">Rain</option>
              <option value="fog">Fog</option>
              <option value="dust">Dust</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[#9CA3AF]">Road User</span>
            <select value={sevReq.primary_vehicle} onChange={(e) => setSevReq({ ...sevReq, primary_vehicle: e.target.value })} className="w-full rounded border border-zinc-700 bg-[#0A0A0A] p-1.5">
              <option value="two_wheeler">Two-Wheeler</option>
              <option value="pedestrian">Pedestrian</option>
              <option value="car">Car</option>
              <option value="truck">Truck</option>
              <option value="bus">Bus</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[#9CA3AF]">Cause</span>
            <select value={sevReq.cause} onChange={(e) => setSevReq({ ...sevReq, cause: e.target.value })} className="w-full rounded border border-zinc-700 bg-[#0A0A0A] p-1.5">
              <option value="over_speeding">Over-speeding</option>
              <option value="poor_visibility">Poor visibility</option>
              <option value="wrong_side_or_overtaking">Wrong-side / overtaking</option>
              <option value="drunk_driving">Drunk driving</option>
              <option value="other_human_error">Other human error</option>
            </select>
          </label>
          <div className="rounded-lg border border-[#E5484D]/50 bg-[#1B1214] p-2 text-center">
            <div className="text-[11px] text-[#9CA3AF]">Fatal/Serious Chance</div>
            <div className="text-xl font-bold text-[#E5484D]">
              {sevRes ? `${(sevRes.prob_fatal_or_serious * 100).toFixed(1)}%` : '—'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
