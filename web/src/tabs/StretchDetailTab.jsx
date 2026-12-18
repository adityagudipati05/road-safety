import React, { useEffect, useState } from 'react';
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CornerUpRight, FileText, Gauge, Moon, Users } from 'lucide-react';
import { api } from '../api/client.js';
import { BeforeAfterRoad } from '../components/BeforeAfterRoad.jsx';
import { RiskGauge } from '../components/RiskGauge.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { WhyButton } from '../components/WhyButton.jsx';
import { TwinDrawer } from '../twin/TwinDrawer.jsx';
import { formatINR } from '../utils/format.js';

export function StretchDetailTab({ stretchId }) {
  const [twin, setTwin] = useState(null);
  const [shapData, setShapData] = useState(null);
  const [followup, setFollowup] = useState(null);
  const [activeFixIds, setActiveFixIds] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([api.getStretch(stretchId), api.getStretchShap(stretchId), api.getFollowup(stretchId)])
      .then(([t, sh, fu]) => {
        if (!alive) return;
        setTwin(t);
        setShapData(sh);
        setFollowup(fu);
        setActiveFixIds(t.fixes?.default_bundle?.fix_ids || []);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [stretchId]);

  if (error) return <div className="rounded-xl border border-[#E5484D] bg-[#151515] p-4 text-sm text-[#FCA5A5]">{error}</div>;
  if (!twin) return <div className="p-6 text-sm text-[#9CA3AF]">Loading stretch twin {stretchId}...</div>;

  const toggleFix = (id) => {
    setActiveFixIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const shapBars = (shapData?.top_features || []).slice(0, 8).map((f) => ({
    label: f.label,
    points: f.points,
  }));

  const selectedFixes = (twin.fixes?.recommended_fixes || []).filter((f) => activeFixIds.includes(f.id));
  const selectedCost = selectedFixes.reduce((acc, f) => acc + f.cost_inr, 0);
  const selectedAvoided = Math.min(
    twin.fixes.baseline_expected_fs_yr * 0.6,
    selectedFixes.reduce((acc, f) => acc + f.expected_fs_avoided_yr, 0)
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#E6E8EB]">{twin.display_name}</h1>
          <p className="text-xs text-[#9CA3AF]">
            {twin.stretch_id} · {twin.road.lane_config} ({twin.road.carriageway_width_m} m) · {twin.road.terrain} · AADT {twin.conditions.aadt ? Math.round(twin.conditions.aadt).toLocaleString('en-IN') : 'Imputed'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={`/api/stretch/${encodeURIComponent(twin.stretch_id)}/work_order?format=html`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E8B923] px-3 py-1.5 text-xs font-bold text-[#0A0A0A] hover:bg-[#f3c637]"
          >
            <FileText className="h-3.5 w-3.5" /> Printable Work Order
          </a>
          <WhyButton title="Single Source of Truth Twin">
            <p>All views, safe speeds, studs, and costs derive from one canonical JSON twin record per stretch.</p>
            <p>SHAP points are scaled approximately from Hybrid NN+L2 probability contributions.</p>
          </WhyButton>
        </div>
      </div>

      {/* Before / After Road Views (largest area) */}
      <BeforeAfterRoad twin={twin} activeFixIds={activeFixIds} />

      {/* Gauge + Cause Icons + Confidence */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <RiskGauge score={twin.risk.risk_score} prob={twin.risk.risk_prob} />
          <div className="mt-2 flex items-center gap-2 text-xs text-[#9CA3AF]">
            <span>Monsoon: <strong className="text-[#E8B923]">{twin.risk.monsoon_risk_score}/100</strong></span>
            <span>·</span>
            <span>VRU: <strong className="text-[#E6E8EB]">{twin.vru.vru_score}/100</strong></span>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6E8EB]">Primary Hazard Signals</h2>
            <TagChip tag="Measured" />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="flex items-center gap-2 rounded-lg bg-[#1D1D1F] p-2.5">
              <Moon className="h-4 w-4 text-[#E8B923]" />
              <div>
                <div className="font-semibold">{Math.round(twin.conditions.night_share * 100)}% Night</div>
                <div className="text-[11px] text-[#9CA3AF]">{twin.road.street_lit ? 'Street lit' : 'Unlit'}</div>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-[#1D1D1F] p-2.5">
              <CornerUpRight className="h-4 w-4 text-[#E8B923]" />
              <div>
                <div className="font-semibold">{twin.geometry.is_curve ? `R=${Math.round(twin.geometry.effective_radius_m)} m` : 'Straight'}</div>
                <div className="text-[11px] text-[#9CA3AF]">Safe {twin.safe_speed.dry_car.recommended_safe_speed_kmh} km/h</div>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-[#1D1D1F] p-2.5">
              <Gauge className="h-4 w-4 text-[#E5484D]" />
              <div>
                <div className="font-semibold">Limit {twin.road.posted_speed_limit_kmh} km/h</div>
                <div className="text-[11px] text-[#9CA3AF]">
                  {twin.safe_speed.dry_car.safe_speed_violation ? `+${twin.safe_speed.dry_car.exceedance_kmh} km/h over safe` : 'Within safe speed'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-[#1D1D1F] p-2.5">
              <Users className="h-4 w-4 text-[#E8B923]" />
              <div>
                <div className="font-semibold">{twin.road.village_crossing ? 'Village Zone' : 'Rural Corridor'}</div>
                <div className="text-[11px] text-[#9CA3AF]">{twin.road.shoulder_paved ? 'Paved shoulder' : 'Unpaved shoulder'}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Confidence & Follow-up */}
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6E8EB]">Confidence: {twin.risk.confidence.label}</h2>
            <TagChip tag="Calculated" />
          </div>
          <ul className="space-y-1 text-xs text-[#9CA3AF]">
            {twin.risk.confidence.reasons.map((r, i) => (
              <li key={i}>• {r}</li>
            ))}
          </ul>
          {followup && (
            <div className="mt-2 rounded-lg border border-zinc-800 bg-[#101012] p-2.5 text-[11px]">
              <div className="font-semibold text-[#E8B923]">Matched Control Follow-Up Check</div>
              {followup.available ? (
                <p className="mt-1 text-zinc-300">
                  {followup.interpretation} <span className="text-[#9CA3AF]">{followup.caveat}</span>
                </p>
              ) : (
                <p className="mt-1 text-[#9CA3AF]">{followup.message}</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* SHAP Diverging Bar + Tappable Fix Tiles */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6E8EB]">Reasons for Risk (SHAP Feature Contributions)</h2>
            <TagChip tag="Calculated" />
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={shapBars} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                <XAxis type="number" stroke="#9CA3AF" fontSize={11} />
                <YAxis type="category" dataKey="label" width={170} stroke="#E6E8EB" fontSize={11} tickLine={false} />
                <ReferenceLine x={0} stroke="#52525B" />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }} />
                <Bar dataKey="points" radius={[4, 4, 4, 4]}>
                  {shapBars.map((b, i) => (
                    <Cell key={i} fill={b.points >= 0 ? '#E5484D' : '#38BDF8'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{shapData?.reason_text || twin.reasons.reason_text}</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#E6E8EB]">Cause-Matched Low-Cost Fixes (Tap to Preview)</h2>
              <p className="text-xs text-[#9CA3AF]">
                Selected: <strong className="text-[#E8B923]">{formatINR(selectedCost)}</strong> · Est. <strong className="text-[#E8B923]">-{selectedAvoided.toFixed(2)} FS crashes/yr</strong>
              </p>
            </div>
            <TagChip tag="Assumed" />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 max-h-64 overflow-y-auto pr-1">
            {(twin.fixes?.recommended_fixes || []).map((fix) => {
              const active = activeFixIds.includes(fix.id);
              return (
                <button
                  key={fix.id}
                  type="button"
                  onClick={() => toggleFix(fix.id)}
                  aria-pressed={active}
                  className={`rounded-xl border p-2.5 text-left transition-colors ${
                    active ? 'border-[#E8B923] bg-[#221D0E]' : 'border-zinc-800 bg-[#1A1A1D] hover:border-zinc-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-[#E6E8EB]">{fix.short_name}</span>
                    <span className="text-xs font-bold text-[#E8B923]">{formatINR(fix.cost_inr)}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-[#9CA3AF]">{fix.chain}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Three Synchronized Data-Driven Twin Views */}
      <TwinDrawer twin={twin} activeFixIds={activeFixIds} />
    </div>
  );
}
