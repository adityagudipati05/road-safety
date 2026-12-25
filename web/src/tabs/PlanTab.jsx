import React, { useEffect, useState } from 'react';
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { NeedMissingNotice } from '../components/NeedMissingNotice.jsx';
import { Card, SectionHeader } from '../components/ui.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';

export function PlanTab({ embedded = false }) {
  const { sessionId, activeCaseId, activeCase, activeResult, whatifEdits, mode, readiness } = useCaseContext();
  const [edits, setEdits] = useState(null);
  const [wiResult, setWiResult] = useState(null);
  const [budgetInput, setBudgetInput] = useState(500000);
  const [rankByLifecycle, setRankByLifecycle] = useState(false);
  const [budgetData, setBudgetData] = useState(null);
  const [budgetLoading, setBudgetLoading] = useState(false);

  const scored = Boolean(activeResult?.scored);
  const twin = activeResult?.twin;
  const statedBudget = activeCase?.fields?.budget_inr?.value;

  useEffect(() => {
    if (statedBudget && Number(statedBudget) > 0) {
      setBudgetInput(Number(statedBudget));
    }
  }, [activeCaseId, statedBudget]);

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
        .runSessionBudget(sessionId, {
          budget_inr: Math.max(10000, Number(budgetInput) || 500000),
          focus: 'overall',
          mode,
          rank_by_lifecycle: rankByLifecycle,
        })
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
  }, [sessionId, scored, budgetInput, mode, rankByLifecycle]);

  if (!activeCaseId || !scored) {
    return (
      <NeedMissingNotice
        missing={readiness?.whatif?.missing_hard || ['road details']}
        inline={embedded}
        title={embedded ? '5. Plan' : null}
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
    <Card className="space-y-4">
      <SectionHeader
        number={5}
        title="Plan"
        subtitle={`${twin?.display_name || 'Active corridor'} · Test what-if treatments and allocate budget across stretches`}
        right={
          <a
            href={`/api/case/${encodeURIComponent(activeCaseId)}/work_order?format=html`}
            target="_blank"
            rel="noreferrer"
            data-testid="download-work-order-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-3.5 py-2 text-caption font-bold text-bg hover:opacity-90"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download work order</span>
          </a>
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 xl:items-start">
        {/* LEFT: WHAT-IF SIMULATOR */}
        <section
          aria-label="What-if simulator"
          className="space-y-3 rounded-xl border border-borderTone bg-panelInset p-4 xl:col-span-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-body font-semibold text-textPrimary">What-If Simulator</h3>
            {wiResult && (
              <div className="flex items-center gap-2 text-caption font-semibold text-gold-ink">
                <span>Added Cost: {formatINR(wiResult.estimated_cost_inr)}</span>
                <TagChip tag="Assumed" />
              </div>
            )}
          </div>

          {edits && (
            <div className="space-y-4">
              <div className="space-y-3 text-caption">
                <div>
                  <div className="flex justify-between">
                    <span className="text-textSecondary">Posted Speed Limit</span>
                    <strong className="num-tabular text-gold-ink">{edits.posted_speed_limit_kmh ?? '--'} km/h</strong>
                  </div>
                  <input
                    type="range"
                    aria-label="What-if posted speed limit"
                    min={30}
                    max={100}
                    step={5}
                    value={edits.posted_speed_limit_kmh ?? 50}
                    onChange={(e) => setEdits({ ...edits, posted_speed_limit_kmh: Number(e.target.value) })}
                    className="mt-1 w-full accent-gold"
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
                          ? 'border-gold-line bg-gold-soft text-gold-ink'
                          : 'border-borderStrong bg-panel text-textSecondary'
                      }`}
                    >
                      {lbl}: {edits[key] ? 'ON' : 'OFF'}
                    </button>
                  ))}
                </div>
              </div>

              {wiResult && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2.5 text-caption">
                    <div className="rounded-lg border border-borderTone bg-panel p-3">
                      <div className="text-textSecondary">Current FS Risk</div>
                      <div data-testid="whatif-before-pct" className="num-tabular text-xl font-bold text-textPrimary">
                        {beforeProb.toFixed(1)}%
                      </div>
                    </div>
                    <div className="rounded-lg border border-gold-line bg-panel p-3">
                      <div className="text-textSecondary">After Edits</div>
                      <div data-testid="whatif-after-pct" className="num-tabular text-xl font-bold text-gold-ink">
                        {afterProb.toFixed(1)}%
                      </div>
                    </div>
                    <div className="rounded-lg border border-borderTone bg-panel p-3">
                      <div className="text-textSecondary">FS Risk Change</div>
                      <div
                        data-testid="whatif-delta-pct"
                        className={`num-tabular text-xl font-bold ${
                          afterProb - beforeProb < 0 ? 'text-tealSafe-ink' : 'text-textPrimary'
                        }`}
                      >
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
                        <Bar dataKey="After" fill="var(--gold)" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="text-caption text-textMuted">{wiResult.caption}</p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* RIGHT: BUDGET WORK ORDER */}
        <section
          aria-label="Budget work order"
          className="space-y-3 rounded-xl border border-borderTone bg-panelInset p-4 xl:col-span-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-body font-semibold text-textPrimary">Budget Work Order</h3>
            <div className="flex flex-wrap items-center gap-2 text-caption">
              <label htmlFor="budget-inr-input" className="text-textSecondary">Budget (₹):</label>
              <input
                id="budget-inr-input"
                type="number"
                min={10000}
                step={50000}
                value={budgetInput}
                onChange={(e) => setBudgetInput(Number(e.target.value))}
                className="num-tabular w-28 rounded-lg border border-borderStrong bg-panel px-2.5 py-1 font-semibold text-textPrimary"
              />
              {[200000, 500000, 1000000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setBudgetInput(preset)}
                  className={`rounded-lg border px-2 py-1 ${
                    budgetInput === preset
                      ? 'border-gold bg-gold-soft font-semibold text-gold-ink'
                      : 'border-borderStrong text-textSecondary'
                  }`}
                >
                  {formatINR(preset)}
                </button>
              ))}
              <button
                type="button"
                data-testid="plan-lifecycle-rank-toggle"
                onClick={() => setRankByLifecycle((v) => !v)}
                aria-pressed={rankByLifecycle}
                className={`rounded-lg border px-2 py-1 font-medium ${
                  rankByLifecycle ? 'border-gold bg-gold-soft text-gold-ink' : 'border-borderStrong text-textSecondary'
                }`}
              >
                Rank by life-cycle value
              </button>
            </div>
          </div>

          {budgetLoading || !budgetData ? (
            <div className="text-caption text-textSecondary">Optimizing work order...</div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2.5 text-caption sm:grid-cols-3">
                <div className="rounded-lg border border-borderTone bg-panel p-3">
                  <div className="text-textSecondary">Allocated Cost</div>
                  <div data-testid="budget-total-cost" className="num-tabular text-xl font-bold text-gold-ink">
                    {formatINR(budgetData.total_cost_inr)}
                  </div>
                  <div className="text-textMuted">Remaining: {formatINR(budgetData.remaining_budget_inr)}</div>
                </div>
                <div className="rounded-lg border border-borderTone bg-panel p-3">
                  <div className="text-textSecondary">FS Avoided / yr</div>
                  <div className="num-tabular text-xl font-bold text-tealSafe-ink">
                    -{budgetData.estimated_crashes_avoided_yr} FS/yr
                  </div>
                  <div className="text-textMuted">Assumed config/fixes.yaml effects</div>
                </div>
                <div className="rounded-lg border border-borderTone bg-panel p-3">
                  <div className="text-textSecondary">Stretches Selected</div>
                  <div className="num-tabular text-xl font-bold text-textPrimary">{budgetData.stretches_treated}</div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table data-testid="budget-workorder-table" className="w-full text-left text-caption">
                  <thead className="border-b border-borderTone text-textSecondary">
                    <tr>
                      <th className="py-2 pr-3">Stretch</th>
                      <th className="py-2 pr-3">Selected Package</th>
                      <th className="py-2 pr-3 text-right">Cost (₹)</th>
                      <th className="py-2 pr-3 text-right">Annualised / yr</th>
                      <th className="py-2 pr-3 text-right">FS Avoided / yr</th>
                      <th className="py-2 text-right">Export</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borderTone">
                    {(budgetData.selected_stretches || []).map((s) => (
                      <tr key={s.stretch_id}>
                        <td className="py-2 pr-3 font-semibold text-textPrimary">{s.display_name}</td>
                        <td className="py-2 pr-3 text-gold-ink">{(s.fix_names || []).join(' + ')}</td>
                        <td className="num-tabular py-2 pr-3 text-right font-semibold">{formatINR(s.cost_inr)}</td>
                        <td className="num-tabular py-2 pr-3 text-right text-textSecondary">
                          {s.annualised_cost_inr != null ? `${formatINR(s.annualised_cost_inr)}/yr` : '--'}
                        </td>
                        <td className="num-tabular py-2 pr-3 text-right font-semibold text-tealSafe-ink">-{s.expected_fs_avoided_yr} FS/yr</td>
                        <td className="py-2 text-right">
                          <a
                            href={`/api/case/${encodeURIComponent(s.stretch_id)}/work_order?format=html`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-borderStrong px-2 py-0.5 text-caption text-textSecondary hover:border-gold-line hover:text-textPrimary"
                          >
                            <Download className="h-3 w-3" aria-hidden="true" /> HTML
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(budgetData.vehicle_side_items || []).length > 0 && (
                <div data-testid="budget-vehicle-side-section" className="rounded-lg border border-gold-line bg-gold-soft p-3 text-caption">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-gold-ink">Vehicle-Side Conspicuity Kits</span>
                    <TagChip tag="Suggested" />
                  </div>
                  <div className="mt-1.5 space-y-1.5">
                    {budgetData.vehicle_side_items.map((vs) => (
                      <div key={vs.stretch_id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-borderTone bg-panel px-2.5 py-1.5">
                        <div>
                          <span className="font-semibold text-textPrimary">{vs.name}</span>{' '}
                          <span className="rounded bg-panelInset px-1.5 py-0.5 text-[11px] text-gold-ink">{vs.label}</span>
                          <div className="text-textSecondary">{vs.display_name}</div>
                        </div>
                        <div className="text-right font-semibold">
                          {vs.cost_inr != null ? (
                            <span className="num-tabular text-gold-ink">{formatINR(vs.cost_inr)}</span>
                          ) : (
                            <span className="text-redDanger-ink">Needs input: village count</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </Card>
  );
}
