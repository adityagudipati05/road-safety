import React, { useEffect, useState } from 'react';
import { AlertTriangle, Layers } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { LockedTabGate, PartialReadinessBanner } from '../components/LockedTabGate.jsx';
import { TagChip } from '../components/TagChip.jsx';

export function SurfaceTab() {
  const { activeCaseId, activeCase, readiness } = useCaseContext();
  const [budgetTier, setBudgetTier] = useState('moderate');
  const [useLlm, setUseLlm] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const gateStatus = readiness?.surface_defects?.status || 'locked';

  useEffect(() => {
    if (!activeCaseId || gateStatus === 'locked') {
      setData(null);
      return;
    }
    let alive = true;
    api
      .getCaseSurface(activeCaseId, budgetTier, useLlm)
      .then((res) => {
        if (!alive) return;
        setData(res);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [activeCaseId, activeCase, gateStatus, budgetTier, useLlm]);

  if (!activeCaseId || gateStatus === 'locked') {
    return <LockedTabGate tabKey="surface_defects" title="Surface, Materials & Pothole Advisory" accentClass="text-magentaSurface-ink" />;
  }
  if (error) return <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-4 text-sm text-redDanger-ink">{error}</div>;
  if (!data || !data.recommended_surface) return <div className="p-6 text-sm text-textSecondary">Loading surface rules...</div>;

  const defects = data.defects || {};

  return (
    <div className="space-y-5">
      <PartialReadinessBanner tabKey="surface_defects" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-textPrimary">Surface, Materials &amp; Pothole Defect Advisory</h1>
          <p className="text-xs text-textSecondary">
            Deterministic IRC-inspired &amp; defect-bridge rules decide; LLM narration strictly quotes input values &amp; rules fired.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setUseLlm((v) => !v)}
            aria-pressed={useLlm}
            className={`rounded-lg border px-3 py-1.5 font-medium ${
              useLlm ? 'border-gold bg-gold text-bg font-semibold' : 'border-borderStrong bg-panel text-textPrimary'
            }`}
          >
            {useLlm ? 'Groq LLM Phrasing: ON (Verified)' : 'Phrase with Groq LLM'}
          </button>
          <div className="flex gap-1.5 rounded-lg border border-borderStrong bg-panel p-1">
            {[
              ['tight', 'Tight Budget'],
              ['moderate', 'Moderate'],
              ['long_life', 'Long-Life Priority'],
            ].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setBudgetTier(k)}
                aria-pressed={budgetTier === k}
                className={`rounded-md px-2.5 py-1 ${budgetTier === k ? 'bg-gold text-bg font-semibold' : 'text-textSecondary'}`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Pothole & Surface Defect Advisory Banner (Magenta Rule Input) */}
      {((defects.flags || []).length > 0 || defects.derived_surface_bridge) && (
        <div className="space-y-2 rounded-xl border border-magentaSurface-line bg-magentaSurface-soft p-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-bold text-magentaSurface-ink">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Engineering Defect Bridge &amp; Maintenance Trigger
            </span>
            <TagChip tag="Assumed" />
          </div>
          {defects.derived_surface_bridge && (
            <p className="text-textPrimary">
              Rule-derived effective condition: <strong>{defects.derived_surface_bridge[0]}</strong> ({defects.derived_surface_bridge[1]})
            </p>
          )}
          {(defects.flags || []).length > 0 && (
            <ul className="space-y-1 text-textPrimary">
              {defects.flags.map((flg) => (
                <li key={flg.id}>• {flg.title} ({flg.rule})</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Top Ranked Surface Recommendation */}
      <div className="space-y-2 rounded-xl border border-magentaSurface-line bg-panelRaised p-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-magentaSurface-ink">
            <Layers className="h-4 w-4" aria-hidden="true" /> Top Ranked: {data.recommended_surface.name}
          </span>
          <TagChip tag="Suggested" />
        </div>
        <p className="text-sm leading-relaxed text-textPrimary">{data.explanation}</p>
        <p className="text-[11px] text-textSecondary">
          Source: {data.explanation_source} · {data.disclaimer}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-2.5 rounded-xl border border-borderTone bg-panel p-4">
          <h2 className="text-sm font-semibold text-textPrimary">Ranked Surface Shortlist</h2>
          {(data.shortlist || []).map((s, idx) => (
            <div key={s.id} className="rounded-lg border border-borderTone bg-panelRaised p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-textPrimary">
                  #{idx + 1} {s.name}
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-magentaSurface-ink">Score {s.rule_score}</span>
                  <TagChip tag={s.tag || 'Suggested'} />
                </div>
              </div>
              <div className="mt-1 text-xs text-textSecondary">
                {s.irc_reference} · Capex: {s.relative_capex}
              </div>
              <div className="mt-1 text-xs text-textPrimary">{s.design_life_note}</div>
            </div>
          ))}
        </div>

        <div className="space-y-3 rounded-xl border border-borderTone bg-panel p-4">
          <h2 className="text-sm font-semibold text-textPrimary">Rules Fired</h2>
          <ul className="space-y-1.5 text-xs text-textPrimary">
            {(data.rules_fired || []).map((r, i) => (
              <li key={i} className="rounded-lg bg-panelRaised px-3 py-2">
                • {r}
              </li>
            ))}
          </ul>
          <h3 className="pt-2 text-xs font-semibold uppercase text-textSecondary">Case / Derived Inputs</h3>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded bg-panelInset p-2">
              Heavy share:{' '}
              <strong>
                {data.inputs?.heavy_vehicle_share != null ? `${Math.round(data.inputs.heavy_vehicle_share * 100)}%` : 'Unstated'}
              </strong>
            </div>
            <div className="rounded bg-panelInset p-2">
              Rainfall:{' '}
              <strong>
                {data.inputs?.annual_rainfall_mm != null ? `${Math.round(data.inputs.annual_rainfall_mm)} mm` : 'Unstated'}
              </strong>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
