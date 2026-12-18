import React, { useEffect, useState } from 'react';
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { NeedMissingNotice } from '../components/NeedMissingNotice.jsx';
import { formatINR } from '../utils/format.js';

export function PlanTab({ embedded = false }) {
  const { sessionId, activeCaseId, activeCase, activeResult, whatifEdits, mode, readiness } = useCaseContext();
  const [edits, setEdits] = useState(null);
  const [wiResult, setWiResult] = useState(null);
  const [budgetInput, setBudgetInput] = useState(500000);
  const [budgetData, setBudgetData] = useState(null);
  const [budgetLoading, setBudgetLoading] = useState(false);

  const scored = Boolean(activeResult?.scored);
  const twin = activeResult?.twin;
  const statedBudget = activeCase?.fields?.budget_inr?.value;

  // Prefill budget from user prompt (e.g. Prompt #9 = 500000)
  useEffect(() => {
    if (statedBudget && Number(statedBudget) > 0) {
      setBudgetInput(Number(statedBudget));
    }
  }, [activeCaseId, statedBudget]);

  // Prefill What-If edits from active road + whatifEdits from chat (Prompt #8)
  useEffect(() => {
    if (!activeCaseId || !scored || !twin) {
      setEdits(null);
      setWiResult(null);
      return;
    }
    const baseEdits = {
      posted_speed_limit_kmh: twin.road?.posted_speed_limit_kmh ?? null,
      street_lit: twin.road?.street_lit ? 1 : 0,
      shoulder_paved: twin.road?.shoulder_paved ? 1 : 0,
      has_solar_studs: twin.treatments?.has_solar_studs ? 1 : 0,
      has_chevrons: twin.treatments?.has_chevrons ? 1 : 0,
      has_rumble_strips: twin.treatments?.has_rumble_strips ? 1 : 0,
      has_speed_signs: twin.treatments?.has_speed_signs ? 1 : 0,
    };
    const merged = whatifEdits ? { ...baseEdits, ...whatifEdits } : baseEdits;
    setEdits(merged);
  }, [activeCaseId, scored, twin, whatifEdits]);

  useEffect(() => {
    if (!activeCaseId || !edits || !scored) return;
    let alive = true;
    api
      .runCaseWhatIf(activeCaseId, { ...edits, mode })
      .then((res) => alive && setWiResult(res))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [activeCaseId, edits, mode, scored]);

  useEffect(() => {
    if (!sessionId || !scored) {
      setBudgetData(null);
      return;
    }
    let alive = true;
    setBudgetLoading(true);
    const t = setTimeout(() => {
      api
        .runSessionBudget(sessionId, { budget_inr: Math.max(10000, Number(budgetInput) || 500000), focus: 'overall', mode })
        .then((res) => {
          if (alive) {
            setBudgetData(res);
            setBudgetLoading(false);
          }
        })
        .catch(() => alive && setBudgetLoading(false));
    }, 80);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [sessionId, scored, budgetInput, mode]);

  if (!activeCaseId || !scored) {
    return (
      <NeedMissingNotice
        missing={readiness?.whatif?.missing_hard || ['road details']}
        inline={embedded}
        title={embedded ? 'What-If Simulator & Budget Work Order' : null}
      />
    );
  }

  const beforeProb = wiResult ? Number(wiResult.before.risk_prob || 0) * 100 : null;
  const afterProb = wiResult ? Number(wiResult.after_config_authoritative.risk_prob || 0) * 100 : null;
  const chartData = wiResult
    ? [
        { metric: 'FS Prob (%)', Before: Number(beforeProb.toFixed(1)), After: Number(afterProb.toFixed(1)) },
        { metric: 'Risk Score', Before: wiResult.before.risk_score, After: wiResult.after_config_authoritative.risk_score },
      ]
    : [];

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 xl:items-start">
      {/* LEFT / TOP: WHAT-IF SIMULATOR */}
      <section
        aria-label="What-if simulator"
        className="space-y-3 rounded-2xl border border-borderTone bg-panel p-4 xl:col-span-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-textPrimary">4A. What-If Simulator — {twin?.display_name}</h2>
            <p className="text-xs text-textSecondary">Toggle treatments or lower speed limit to estimate FS crash reduction.</p>
          </div>
          {wiResult && (
            <div className="text-xs font-semibold text-violetSim-ink">
              Added Cost: {formatINR(wiResult.estimated_cost_inr)}
            </div>
          )}
        </div>

        {edits && (
          <div className="space-y-4">
            <div className="space-y-3 text-xs">
              <div>
                <div className="flex justify-between">
                  <span className="text-textSecondary">Posted Speed Limit</span>
                  <strong className="text-violetSim-ink">{edits.posted_speed_limit_kmh ?? '--'} km/h</strong>
                </div>
                <input
                  type="range"
                  aria-label="What-if posted speed limit"
                  min={30}
                  max={100}
                  step={5}
                  value={edits.posted_speed_limit_kmh ?? 50}
                  onChange={(e) => setEdits({ ...edits, posted_speed_limit_kmh: Number(e.target.value) })}
                  className="mt-1 w-full accent-violetSim"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[
                  ['street_lit', 'Street Lights'],
                  ['has_chevrons', 'Chevrons'],
                  ['has_solar_studs', 'Solar Studs'],
                  ['has_speed_signs', 'Speed Signs'],
                  ['has_rumble_strips', 'Rumble Strips'],
                  ['shoulder_paved', 'Paved Shoulder'],
                ].map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={Boolean(edits[key])}
                    onClick={() => setEdits({ ...edits, [key]: edits[key] ? 0 : 1 })}
                    className={`rounded-lg border px-2.5 py-1.5 text-left font-medium ${
                      edits[key]
                        ? 'border-violetSim bg-violetSim-soft text-violetSim-ink'
                        : 'border-borderStrong bg-panelInset text-textSecondary'
                    }`}
                  >
                    {lbl}: {edits[key] ? 'ON' : 'OFF'}
                  </button>
                ))}
              </div>
            </div>

            {wiResult && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  <div className="rounded-lg border border-borderTone bg-panelInset p-3">
                    <div className="text-textSecondary">Current FS Risk</div>
                    <div data-testid="whatif-before-pct" className="text-xl font-bold text-textPrimary sm:text-2xl">
                      {beforeProb.toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-violetSim-line bg-violetSim-soft p-3">
                    <div className="text-textSecondary">After Edits</div>
                    <div data-testid="whatif-after-pct" className="text-xl font-bold text-violetSim-ink sm:text-2xl">
                      {afterProb.toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-borderTone bg-panelInset p-3">
                    <div className="text-textSecondary">FS Risk Change</div>
                    <div data-testid="whatif-delta-pct" className="text-xl font-bold text-violetSim-ink sm:text-2xl">
                      {(afterProb - beforeProb).toFixed(1)}% pts
                    </div>
                  </div>
                </div>

                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 6, right: 16, left: 0, bottom: 2 }}>
                      <XAxis dataKey="metric" stroke="var(--text)" fontSize={11} />
                      <YAxis stroke="var(--text-secondary)" fontSize={11} />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Before" fill="var(--slate)" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="After" fill="var(--violet)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-xs text-textMuted">{wiResult.caption}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* RIGHT / BOTTOM: BUDGET WORK ORDER */}
      <section
        aria-label="Budget work order"
        className="space-y-3 rounded-2xl border border-borderTone bg-panel p-4 xl:col-span-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-textPrimary">4B. Budget Work Order</h2>
            <p className="text-xs text-textSecondary">Enter budget in ₹ to select the package maximizing FS crashes avoided.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="budget-inr-input" className="text-textSecondary">Budget (₹):</label>
            <input
              id="budget-inr-input"
              type="number"
              min={10000}
              step={50000}
              value={budgetInput}
              onChange={(e) => setBudgetInput(Number(e.target.value))}
              className="w-32 rounded-lg border border-violetSim-line bg-panelInset px-2.5 py-1.5 font-semibold text-textPrimary"
            />
            {[200000, 500000, 1000000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setBudgetInput(preset)}
                className={`rounded-lg border px-2.5 py-1 ${
                  budgetInput === preset
                    ? 'border-violetSim bg-violetSim font-semibold text-bg'
                    : 'border-borderStrong text-textSecondary'
                }`}
              >
                {formatINR(preset)}
              </button>
            ))}
          </div>
        </div>

        {budgetLoading || !budgetData ? (
          <div className="text-xs text-textSecondary">Optimizing work order...</div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-3">
              <div className="rounded-lg border border-borderTone bg-panelInset p-3">
                <div className="text-textSecondary">Allocated Cost</div>
                <div data-testid="budget-total-cost" className="text-xl font-bold text-violetSim-ink sm:text-2xl">
                  {formatINR(budgetData.total_cost_inr)}
                </div>
                <div className="text-textMuted">Remaining: {formatINR(budgetData.remaining_budget_inr)}</div>
              </div>
              <div className="rounded-lg border border-borderTone bg-panelInset p-3">
                <div className="text-textSecondary">FS Avoided / yr</div>
                <div className="text-xl font-bold text-textPrimary sm:text-2xl">
                  -{budgetData.estimated_crashes_avoided_yr} FS/yr
                </div>
                <div className="text-textMuted">Assumed config/fixes.yaml effects</div>
              </div>
              <div className="rounded-lg border border-borderTone bg-panelInset p-3">
                <div className="text-textSecondary">Stretches Selected</div>
                <div className="text-xl font-bold text-textPrimary sm:text-2xl">{budgetData.stretches_treated}</div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table data-testid="budget-workorder-table" className="w-full text-left text-xs">
                <thead className="border-b border-borderTone text-textSecondary">
                  <tr>
                    <th className="py-2 pr-3">Stretch</th>
                    <th className="py-2 pr-3">Selected Package</th>
                    <th className="py-2 pr-3 text-right">Cost (₹)</th>
                    <th className="py-2 pr-3 text-right">FS Avoided / yr</th>
                    <th className="py-2 text-right">Export</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderTone">
                  {(budgetData.selected_stretches || []).map((s) => (
                    <tr key={s.stretch_id}>
                      <td className="py-2 pr-3 font-semibold text-textPrimary">{s.display_name}</td>
                      <td className="py-2 pr-3 text-violetSim-ink">{(s.fix_names || []).join(' + ')}</td>
                      <td className="py-2 pr-3 text-right font-semibold">{formatINR(s.cost_inr)}</td>
                      <td className="py-2 pr-3 text-right font-semibold">-{s.expected_fs_avoided_yr} FS/yr</td>
                      <td className="py-2 text-right">
                        <a
                          href={`/api/case/${encodeURIComponent(s.stretch_id)}/work_order?format=html`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-borderStrong px-2 py-0.5 text-xs text-textPrimary hover:border-violetSim-line"
                        >
                          <Download className="h-3 w-3" aria-hidden="true" /> Work Order
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
