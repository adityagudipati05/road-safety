import React, { useEffect, useState } from 'react';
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
import { TagChip } from '../components/TagChip.jsx';
import { buildScatterCaption } from '../utils/captions.js';
import { formatINR, formatLakhs } from '../utils/format.js';

const DONUT_COLORS = ['#E8B923', '#38BDF8', '#F97316', '#A855F7', '#22C55E', '#9CA3AF'];

export function BudgetPlannerTab({ stateFilter, roadClassFilter, mode, onSelectStretch }) {
  const [budgetInr, setBudgetInr] = useState(1000000); // Default ₹10 lakh
  const [focus, setFocus] = useState('overall');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      api
        .runBudget({
          budget_inr: budgetInr,
          state: stateFilter,
          road_class: roadClassFilter,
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
    }, 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [budgetInr, stateFilter, roadClassFilter, focus, mode]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#E6E8EB]">Budget-to-Action Planner (Greedy + 0/1 Knapsack DP)</h1>
          <p className="text-xs text-[#9CA3AF]">Enter any budget to get which stretches to treat, with what fixes, at what cost, and estimated crashes avoided.</p>
        </div>
        <div className="flex items-center gap-2">
          <TagChip tag="Suggested" />
          <TagChip tag="Assumed" />
        </div>
      </div>

      {/* Large Rupee Slider & Focus */}
      <div className="rounded-xl border border-[#E8B923]/40 bg-[#151515] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <label htmlFor="budget-slider" className="text-xs uppercase tracking-wider text-[#9CA3AF]">
              Available Safety Budget
            </label>
            <div className="text-3xl font-bold text-[#E8B923]">{formatINR(budgetInr)}</div>
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs">
            {[
              [500000, '₹5 L'],
              [1000000, '₹10 L'],
              [2500000, '₹25 L'],
              [5000000, '₹50 L'],
              [10000000, '₹1 Cr'],
            ].map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setBudgetInr(val)}
                className={`rounded-lg border px-2.5 py-1 ${budgetInr === val ? 'border-[#E8B923] bg-[#E8B923] text-[#0A0A0A] font-bold' : 'border-zinc-700 text-zinc-300'}`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <input
          id="budget-slider"
          type="range"
          min={100000}
          max={10000000}
          step={100000}
          value={budgetInr}
          onChange={(e) => setBudgetInr(Number(e.target.value))}
          className="w-full accent-[#E8B923]"
        />

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#9CA3AF]">Optimization Focus:</span>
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
              className={`rounded-full border px-3 py-1 ${focus === k ? 'border-[#E8B923] bg-[#E8B923] text-[#0A0A0A] font-semibold' : 'border-zinc-700 text-zinc-300'}`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {loading || !data ? (
        <div className="p-6 text-sm text-[#9CA3AF]">Optimizing budget allocation...</div>
      ) : (
        <>
          {/* Headline KPI Row */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
              <div className="text-xs text-[#9CA3AF]">Stretches Treated</div>
              <div className="mt-1 text-3xl font-bold text-[#E6E8EB]">{data.stretches_treated}</div>
              <div className="text-xs text-[#9CA3AF]">Remaining budget: {formatINR(data.remaining_budget_inr)}</div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
              <div className="text-xs text-[#9CA3AF]">Allocated Spend</div>
              <div className="mt-1 text-3xl font-bold text-[#E8B923]">{formatINR(data.total_cost_inr)}</div>
              <div className="text-xs text-[#9CA3AF]">Never exceeds ₹{data.budget_lakh} lakh cap</div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
              <div className="text-xs text-[#9CA3AF]">Est. Fatal/Serious Crashes Avoided / Yr</div>
              <div className="mt-1 text-3xl font-bold text-emerald-400">-{data.estimated_crashes_avoided_yr}</div>
              <div className="text-xs text-[#9CA3AF]">Assumed treatment effects (config/fixes.yaml)</div>
            </div>
          </div>

          {/* Donut + Scatter Charts */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Budget Split Donut */}
            <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#E6E8EB]">Budget Split by Fix Type</h2>
                <TagChip tag="Suggested" />
              </div>
              <div className="relative h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.budget_split}
                      dataKey="cost_lakh"
                      nameKey="fix_type"
                      innerRadius={62}
                      outerRadius={92}
                      paddingAngle={2}
                    >
                      {data.budget_split.map((_entry, idx) => (
                        <Cell key={idx} fill={DONUT_COLORS[idx % DONUT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }}
                      formatter={(val, name) => [`₹${val} L`, name]}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-xs text-[#9CA3AF]">{data.stretches_treated} stretches</span>
                  <span className="text-lg font-bold text-[#E8B923]">{formatLakhs(data.budget_inr)}</span>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-[#9CA3AF]">
                {data.budget_split.map((b, idx) => (
                  <span key={b.fix_type} className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }} />
                    {b.fix_type}: {b.share_pct}%
                  </span>
                ))}
              </div>
              <p className="caption-hand mt-2">{data.caption}</p>
            </div>

            {/* Cost vs Risk Reduction Bubble/Scatter */}
            <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
              <div className="mb-2 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#E6E8EB]">Cost vs. Estimated Crashes Avoided ("Quick Wins" Top-Left)</h2>
                  <p className="text-[11px] text-[#9CA3AF]">Gold glowing dots = chosen within budget · Size = stretch length (m)</p>
                </div>
                <TagChip tag="Assumed" />
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 10, right: 16, bottom: 10, left: 0 }}>
                    <XAxis type="number" dataKey="cost_lakh" name="Cost" unit="L" stroke="#9CA3AF" fontSize={11} />
                    <YAxis type="number" dataKey="expected_fs_avoided_yr" name="Avoided/yr" stroke="#9CA3AF" fontSize={11} />
                    <ZAxis type="number" dataKey="length_m" range={[35, 220]} />
                    <ReferenceLine x={data.scatter.median_cost_lakh} stroke="#3F3F46" strokeDasharray="4 4" />
                    <ReferenceLine y={data.scatter.median_avoided_yr} stroke="#3F3F46" strokeDasharray="4 4" />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }}
                      formatter={(val, name) => [val, name]}
                      labelFormatter={(_l, payload) => payload?.[0]?.payload?.display_name || ''}
                    />
                    <Scatter name="Candidates" data={data.scatter.points}>
                      {data.scatter.points.map((pt, i) => (
                        <Cell
                          key={i}
                          fill={pt.selected ? '#E8B923' : '#52525B'}
                          fillOpacity={pt.selected ? 0.95 : 0.45}
                          stroke={pt.selected ? '#FFFBEB' : 'none'}
                        />
                      ))}
                    </Scatter>
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <p className="caption-hand mt-2">{buildScatterCaption(data)}</p>
            </div>
          </div>

          {/* Selected Stretches + Export Work Orders */}
          <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
            <h2 className="mb-3 text-sm font-semibold text-[#E6E8EB]">Selected Work Package ({data.selected_stretches.length} Stretches)</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 text-[#9CA3AF]">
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
                <tbody className="divide-y divide-zinc-800/60">
                  {data.selected_stretches.map((s) => (
                    <tr key={s.stretch_id} className="hover:bg-zinc-800/50">
                      <td className="py-2 pr-3">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectStretch(s.stretch_id);
                            navigate('/twin');
                          }}
                          className="text-left font-semibold text-[#E6E8EB] hover:text-[#E8B923]"
                        >
                          {s.display_name}
                        </button>
                      </td>
                      <td className="py-2 pr-3 font-semibold">{s.risk_score}/100</td>
                      <td className="py-2 pr-3">{s.confidence}</td>
                      <td className="py-2 pr-3 text-[#E8B923]">{s.fix_names.join(' + ')}</td>
                      <td className="py-2 pr-3 text-right font-semibold">{formatINR(s.cost_inr)}</td>
                      <td className="py-2 pr-3 text-right text-emerald-400">-{s.expected_fs_avoided_yr}</td>
                      <td className="py-2 text-right">
                        <a
                          href={`/api/stretch/${encodeURIComponent(s.stretch_id)}/work_order?format=html`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-200 hover:border-[#E8B923] hover:text-[#E8B923]"
                        >
                          <Download className="h-3 w-3" /> Export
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
