import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { LockedTabGate } from '../components/LockedTabGate.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { buildScatterCaption } from '../utils/captions.js';
import { formatINR, formatLakhs } from '../utils/format.js';

const DONUT_VARS = [
  'var(--gold)',
  'var(--blue)',
  'var(--orange)',
  'var(--violet)',
  'var(--teal)',
  'var(--magenta)',
];

export function BudgetPlannerTab() {
  const { sessionId, cases, activeResult, selectCase, mode, readiness } = useCaseContext();
  const [focus, setFocus] = useState('overall');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  // Derive slider bounds strictly from the session cases' actual fix package cost (§7.8)
  const totalPackageCost = useMemo(() => {
    const defCost = activeResult?.twin?.fixes?.default_bundle?.total_cost_inr || 0;
    const allFixesCost = (activeResult?.twin?.fixes?.recommended_fixes || []).reduce(
      (acc, f) => acc + (f.cost_inr || 0),
      0
    );
    return Math.max(100000, Math.ceil(Math.max(defCost * Math.max(1, cases.length), allFixesCost) / 100000) * 100000);
  }, [activeResult, cases.length]);

  const sliderMax = Math.max(200000, totalPackageCost * 2);
  const sliderStep = Math.max(10000, Math.round(sliderMax / 40 / 5000) * 5000);
  const [budgetInr, setBudgetInr] = useState(null);

  useEffect(() => {
    setBudgetInr((prev) => (prev == null ? totalPackageCost : prev));
  }, [totalPackageCost]);

  const effectiveBudget = budgetInr ?? totalPackageCost;
  const hasAnyScored = Boolean(activeResult?.scored);

  useEffect(() => {
    if (!sessionId || !hasAnyScored) {
      setData(null);
      return;
    }
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      api
        .runSessionBudget(sessionId, {
          budget_inr: effectiveBudget,
          focus,
          mode,
        })
        .then((res) => {
          if (alive) {
            setData(res);
            setLoading(false);
          }
        })
        .catch(() => alive && setLoading(false));
    }, 100);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [sessionId, hasAnyScored, effectiveBudget, focus, mode, cases]);

  if (!sessionId || !hasAnyScored || readiness?.budget?.status === 'locked') {
    return <LockedTabGate tabKey="budget" title="Session Budget Planner" accentClass="text-gold-ink" />;
  }

  const presetValues = [0.25, 0.5, 0.75, 1.0, 1.5].map((mult) =>
    Math.max(sliderStep, Math.round((totalPackageCost * mult) / 10000) * 10000)
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-textPrimary">
            Budget-to-Action Planner ({cases.length} Session Case{cases.length === 1 ? '' : 's'})
          </h1>
          <p className="text-xs text-textSecondary">
            Optimizes treatment bundles across the stretches you described in this session (Greedy + 0/1 Knapsack DP).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <TagChip tag="Suggested" />
          <TagChip tag="Assumed" />
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-gold-line bg-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <label htmlFor="budget-slider" className="text-xs uppercase tracking-wider text-textSecondary">
              Available Safety Budget (derived from computed fix costs)
            </label>
            <div className="text-3xl font-bold text-gold-ink">{formatINR(effectiveBudget)}</div>
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs">
            {presetValues.map((val, idx) => (
              <button
                key={`${val}-${idx}`}
                type="button"
                onClick={() => setBudgetInr(val)}
                className={`rounded-lg border px-2.5 py-1 ${
                  effectiveBudget === val
                    ? 'border-gold bg-gold font-bold text-bg'
                    : 'border-borderStrong text-textSecondary'
                }`}
              >
                {formatLakhs(val)}
              </button>
            ))}
          </div>
        </div>

        <input
          id="budget-slider"
          type="range"
          min={sliderStep}
          max={sliderMax}
          step={sliderStep}
          value={Math.min(sliderMax, effectiveBudget)}
          onChange={(e) => setBudgetInr(Number(e.target.value))}
          className="w-full accent-gold"
        />

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-textSecondary">Optimization Focus:</span>
          {[
            ['overall', 'Overall Efficiency'],
            ['night', 'Night Safety'],
            ['vru', 'VRU / Village'],
            ['monsoon', 'Monsoon Risk'],
          ].map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFocus(k)}
              aria-pressed={focus === k}
              className={`rounded-full border px-3 py-1 ${
                focus === k ? 'border-gold bg-gold font-semibold text-bg' : 'border-borderStrong text-textSecondary'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {loading || !data || data.status === 'locked' ? (
        <div className="p-6 text-sm text-textSecondary">Optimizing session budget allocation...</div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-borderTone bg-panel p-4">
              <div className="text-xs text-textSecondary">Stretches Treated</div>
              <div className="mt-1 text-3xl font-bold text-textPrimary">{data.stretches_treated}</div>
              <div className="text-xs text-textSecondary">Remaining budget: {formatINR(data.remaining_budget_inr)}</div>
            </div>
            <div className="rounded-xl border border-borderTone bg-panel p-4">
              <div className="text-xs text-textSecondary">Allocated Spend</div>
              <div className="mt-1 text-3xl font-bold text-gold-ink">{formatINR(data.total_cost_inr)}</div>
              <div className="text-xs text-textSecondary">Within ₹{data.budget_lakh} lakh cap</div>
            </div>
            <div className="rounded-xl border border-borderTone bg-panel p-4">
              <div className="text-xs text-textSecondary">Est. Fatal/Serious Crashes Avoided / Yr</div>
              <div className="mt-1 text-3xl font-bold text-tealSafe-ink">-{data.estimated_crashes_avoided_yr}</div>
              <div className="text-xs text-textSecondary">Assumed treatment effects (config/fixes.yaml)</div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-borderTone bg-panel p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-textPrimary">Budget Split by Fix Type</h2>
                <TagChip tag="Suggested" />
              </div>
              <div className="relative h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.budget_split || []}
                      dataKey="cost_lakh"
                      nameKey="fix_type"
                      innerRadius={62}
                      outerRadius={92}
                      paddingAngle={2}
                    >
                      {(data.budget_split || []).map((_entry, idx) => (
                        <Cell key={idx} fill={DONUT_VARS[idx % DONUT_VARS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }}
                      formatter={(val, name) => [`₹${val} L`, name]}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-xs text-textSecondary">{data.stretches_treated} stretches</span>
                  <span className="text-lg font-bold text-gold-ink">{formatLakhs(data.budget_inr)}</span>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-textSecondary">
                {(data.budget_split || []).map((b, idx) => (
                  <span key={b.fix_type} className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: DONUT_VARS[idx % DONUT_VARS.length] }} />
                    {b.fix_type}: {b.share_pct}%
                  </span>
                ))}
              </div>
              <p className="caption-hand mt-2">{data.caption}</p>
            </div>

            <div className="rounded-xl border border-borderTone bg-panel p-4">
              <div className="mb-2 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-textPrimary">Cost vs. Estimated Crashes Avoided</h2>
                  <p className="text-[11px] text-textSecondary">Gold dots = chosen within budget · Size = stretch length (m)</p>
                </div>
                <TagChip tag="Assumed" />
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 10, right: 16, bottom: 10, left: 0 }}>
                    <XAxis type="number" dataKey="cost_lakh" name="Cost" unit="L" stroke="var(--text-secondary)" fontSize={11} />
                    <YAxis type="number" dataKey="expected_fs_avoided_yr" name="Avoided/yr" stroke="var(--text-secondary)" fontSize={11} />
                    <ZAxis type="number" dataKey="length_m" range={[35, 220]} />
                    <ReferenceLine x={data.scatter?.median_cost_lakh || 0} stroke="var(--border-strong)" strokeDasharray="4 4" />
                    <ReferenceLine y={data.scatter?.median_avoided_yr || 0} stroke="var(--border-strong)" strokeDasharray="4 4" />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }}
                      formatter={(val, name) => [val, name]}
                      labelFormatter={(_l, payload) => payload?.[0]?.payload?.display_name || ''}
                    />
                    <Scatter name="Session Cases" data={data.scatter?.points || []}>
                      {(data.scatter?.points || []).map((pt, i) => (
                        <Cell
                          key={i}
                          fill={pt.selected ? 'var(--gold)' : 'var(--slate)'}
                          fillOpacity={pt.selected ? 0.95 : 0.45}
                          stroke={pt.selected ? 'var(--gold-ink)' : 'none'}
                        />
                      ))}
                    </Scatter>
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <p className="caption-hand mt-2">{buildScatterCaption(data)}</p>
            </div>
          </div>

          <div className="rounded-xl border border-borderTone bg-panel p-4">
            <h2 className="mb-3 text-sm font-semibold text-textPrimary">
              Selected Work Package ({(data.selected_stretches || []).length} Stretches)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-borderTone text-textSecondary">
                  <tr>
                    <th className="py-2 pr-3">Stretch</th>
                    <th className="py-2 pr-3">Risk</th>
                    <th className="py-2 pr-3">Confidence</th>
                    <th className="py-2 pr-3">Recommended Bundle</th>
                    <th className="py-2 pr-3 text-right">Cost</th>
                    <th className="py-2 pr-3 text-right">Avoided / yr</th>
                    <th className="py-2 text-right">Work Order</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderTone">
                  {(data.selected_stretches || []).map((s) => (
                    <tr key={s.stretch_id} className="hover:bg-panelRaised">
                      <td className="py-2 pr-3">
                        <button
                          type="button"
                          onClick={() => {
                            selectCase(s.stretch_id);
                            navigate('/twin');
                          }}
                          className="text-left font-semibold text-textPrimary hover:text-gold-ink"
                        >
                          {s.display_name}
                        </button>
                      </td>
                      <td className="py-2 pr-3 font-semibold">{s.risk_score}/100</td>
                      <td className="py-2 pr-3">{s.confidence}</td>
                      <td className="py-2 pr-3 text-gold-ink">{(s.fix_names || []).join(' + ')}</td>
                      <td className="py-2 pr-3 text-right font-semibold">{formatINR(s.cost_inr)}</td>
                      <td className="py-2 pr-3 text-right text-tealSafe-ink">-{s.expected_fs_avoided_yr}</td>
                      <td className="py-2 text-right">
                        <a
                          href={`/api/case/${encodeURIComponent(s.stretch_id)}/work_order?format=html`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-borderStrong px-2 py-0.5 text-[11px] text-textPrimary hover:border-gold-line hover:text-gold-ink"
                        >
                          <Download className="h-3 w-3" aria-hidden="true" /> Export
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
