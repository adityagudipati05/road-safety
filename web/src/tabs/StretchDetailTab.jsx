import React, { useEffect, useState } from 'react';
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CornerUpRight, FileText, Gauge, Moon, Users } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { BeforeAfterRoad } from '../components/BeforeAfterRoad.jsx';
import { LockedTabGate, PartialReadinessBanner } from '../components/LockedTabGate.jsx';
import { RiskGauge } from '../components/RiskGauge.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { WhyButton } from '../components/WhyButton.jsx';
import { TwinDrawer } from '../twin/TwinDrawer.jsx';
import { formatINR } from '../utils/format.js';

export function StretchDetailTab() {
  const { activeCaseId, activeCase, readiness, health } = useCaseContext();
  const [twin, setTwin] = useState(null);
  const [shapData, setShapData] = useState(null);
  const [activeFixIds, setActiveFixIds] = useState([]);
  const [error, setError] = useState('');

  const gateStatus = readiness?.twin?.status || 'locked';

  useEffect(() => {
    if (!activeCaseId || gateStatus === 'locked') {
      setTwin(null);
      setShapData(null);
      return;
    }
    let alive = true;
    Promise.all([
      api.getCaseTwin(activeCaseId),
      api.getCaseShap(activeCaseId).catch(() => null),
    ])
      .then(([twRes, shRes]) => {
        if (!alive) return;
        const tw = twRes.twin;
        setTwin(tw);
        setShapData(shRes);
        setActiveFixIds(tw?.fixes?.default_bundle?.fix_ids || []);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [activeCaseId, activeCase, gateStatus]);

  if (!activeCaseId || gateStatus === 'locked') {
    return <LockedTabGate tabKey="twin" title="Case Twin & Fixes" accentClass="text-blueGeom-ink" />;
  }

  if (error) {
    return <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-4 text-sm text-redDanger-ink">{error}</div>;
  }
  if (!twin) {
    return <div className="p-6 text-sm text-textSecondary">Loading case twin for {activeCase?.label || activeCaseId}...</div>;
  }

  const toggleFix = (id) => {
    setActiveFixIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const shapBars = (shapData?.top_features || []).slice(0, 8).map((f) => ({
    label: f.label,
    points: f.points ?? f.shap_pts ?? 0,
  }));

  const selectedFixes = (twin.fixes?.recommended_fixes || []).filter((f) => activeFixIds.includes(f.id));
  const selectedCost = selectedFixes.reduce((acc, f) => acc + (f.cost_inr || 0), 0);
  const selectedAvoided = Math.min(
    (twin.fixes?.baseline_expected_fs_yr || 0) * 0.6,
    selectedFixes.reduce((acc, f) => acc + (f.expected_fs_avoided_yr || 0), 0)
  );

  return (
    <div className="space-y-5">
      <PartialReadinessBanner tabKey="twin" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-textPrimary">{twin.display_name}</h1>
          <p className="text-xs text-textSecondary">
            {twin.stretch_id} · {twin.road?.lane_config || 'Lane unstated'} ({twin.road?.carriageway_width_m ?? '?'} m) · {twin.road?.terrain || 'Terrain unstated'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {readiness?.fixes_cost?.status !== 'locked' && (
            <a
              href={`/api/case/${encodeURIComponent(activeCaseId)}/work_order?format=html`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-3 py-1.5 text-xs font-bold text-bg"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Printable Work Order
            </a>
          )}
          <WhyButton title="Single Source of Truth Twin">
            <p>All views, safe speeds, studs, and costs derive from one canonical JSON twin computed for your active case.</p>
            <p>Imputed inputs use k=200 nearest comparable training rows; intervals show p10–p90 spread.</p>
          </WhyButton>
        </div>
      </div>

      <BeforeAfterRoad twin={twin} activeFixIds={activeFixIds} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex flex-col items-center justify-center rounded-xl border border-borderTone bg-panel p-4">
          <RiskGauge
            score={twin.risk?.risk_score}
            prob={twin.risk?.risk_prob}
            p10={twin.risk?.uncertainty?.p10}
            p90={twin.risk?.uncertainty?.p90}
            thresholds={health?.thresholds}
          />
          <div className="mt-2 flex items-center gap-2 text-xs text-textSecondary">
            <span>Monsoon: <strong className="text-blueGeom-ink">{twin.risk?.monsoon_risk_score ?? '—'}/100</strong></span>
            <span>·</span>
            <span>VRU: <strong className="text-textPrimary">{twin.vru?.vru_score ?? '—'}/100</strong></span>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-textPrimary">Primary Hazard Signals</h2>
            <TagChip tag="Calculated" />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="flex items-center gap-2 rounded-lg bg-panelRaised p-2.5">
              <Moon className="h-4 w-4 text-amberAccent-ink" aria-hidden="true" />
              <div>
                <div className="font-semibold text-textPrimary">
                  {twin.conditions?.night_share != null ? `${Math.round(twin.conditions.night_share * 100)}% Night` : 'Night unstated'}
                </div>
                <div className="text-[11px] text-textSecondary">{twin.road?.street_lit ? 'Street lit' : 'Unlit'}</div>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-panelRaised p-2.5">
              <CornerUpRight className="h-4 w-4 text-blueGeom-ink" aria-hidden="true" />
              <div>
                <div className="font-semibold text-textPrimary">
                  {twin.geometry?.is_curve
                    ? twin.geometry?.effective_radius_m != null
                      ? `R=${Math.round(twin.geometry.effective_radius_m)} m`
                      : 'Curve'
                    : 'Straight'}
                </div>
                <div className="text-[11px] text-textSecondary">
                  Safe {twin.safe_speed?.dry_car?.recommended_safe_speed_kmh ?? '—'} km/h
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-panelRaised p-2.5">
              <Gauge className="h-4 w-4 text-redDanger-ink" aria-hidden="true" />
              <div>
                <div className="font-semibold text-textPrimary">Limit {twin.road?.posted_speed_limit_kmh ?? '—'} km/h</div>
                <div className="text-[11px] text-textSecondary">
                  {twin.safe_speed?.dry_car?.safe_speed_violation
                    ? `+${twin.safe_speed.dry_car.exceedance_kmh} km/h over safe`
                    : 'Within safe speed'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-panelRaised p-2.5">
              <Users className="h-4 w-4 text-gold-ink" aria-hidden="true" />
              <div>
                <div className="font-semibold text-textPrimary">{twin.road?.village_crossing ? 'Village Zone' : 'Rural Corridor'}</div>
                <div className="text-[11px] text-textSecondary">{twin.road?.shoulder_paved ? 'Paved shoulder' : 'Unpaved shoulder'}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-textPrimary">Confidence: {twin.risk?.confidence?.label || '—'}</h2>
            <TagChip tag="Model" />
          </div>
          <ul className="space-y-1 text-xs text-textSecondary">
            {(twin.risk?.confidence?.reasons || []).map((r, i) => (
              <li key={i}>• {r}</li>
            ))}
          </ul>
          {twin.risk?.comparables && (
            <div className="mt-2 rounded-lg border border-indigoMl-line bg-indigoMl-soft p-2.5 text-[11px]">
              <div className="font-semibold text-indigoMl-ink">Training Comparables (n={twin.risk.comparables.n})</div>
              <p className="mt-1 text-textPrimary">
                Observed FS rate {(twin.risk.comparables.observed_fs_rate * 100).toFixed(1)}% (95% CI{' '}
                {(twin.risk.comparables.ci95[0] * 100).toFixed(1)}%–{(twin.risk.comparables.ci95[1] * 100).toFixed(1)}%).
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-textPrimary">Reasons for Risk (SHAP Feature Contributions)</h2>
            <TagChip tag="Model" />
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={shapBars} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                <XAxis type="number" stroke="var(--text-secondary)" fontSize={11} />
                <YAxis type="category" dataKey="label" width={170} stroke="var(--text)" fontSize={11} tickLine={false} />
                <ReferenceLine x={0} stroke="var(--border-strong)" />
                <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }} />
                <Bar dataKey="points" radius={[4, 4, 4, 4]}>
                  {shapBars.map((b, i) => (
                    <Cell key={i} fill={b.points >= 0 ? 'var(--orange)' : 'var(--teal)'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{shapData?.reason_text || twin.reasons?.reason_text}</p>
        </div>

        <div className="space-y-3 rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-textPrimary">Cause-Matched Low-Cost Fixes (Tap to Preview)</h2>
              <p className="text-xs text-textSecondary">
                Selected: <strong className="text-gold-ink">{formatINR(selectedCost)}</strong> · Est.{' '}
                <strong className="text-tealSafe-ink">-{selectedAvoided.toFixed(2)} FS crashes/yr</strong>
              </p>
            </div>
            <TagChip tag="Assumed" />
          </div>

          <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {(twin.fixes?.recommended_fixes || []).map((fix) => {
              const active = activeFixIds.includes(fix.id);
              return (
                <button
                  key={fix.id}
                  type="button"
                  onClick={() => toggleFix(fix.id)}
                  aria-pressed={active}
                  className={`rounded-xl border p-2.5 text-left transition-colors ${
                    active ? 'border-gold bg-gold-soft' : 'border-borderTone bg-panelRaised hover:border-borderStrong'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-textPrimary">{fix.short_name || fix.name}</span>
                    <span className="text-xs font-bold text-gold-ink">{formatINR(fix.cost_inr)}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-textSecondary">{fix.chain}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <TwinDrawer twin={twin} activeFixIds={activeFixIds} />
    </div>
  );
}
