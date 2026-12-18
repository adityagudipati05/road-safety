import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR, riskColor, riskLevelLabel } from '../utils/format.js';

export function PriorityListTab({ stateFilter = 'ALL', roadClassFilter = 'ALL', mode = 'dry', onInspectExplorerStretch }) {
  const [sort, setSort] = useState('risk');
  const [search, setSearch] = useState('');
  const [vruOnly, setVruOnly] = useState(false);
  const [fogOnly, setFogOnly] = useState(false);
  const [monsoonTrapsOnly, setMonsoonTrapsOnly] = useState(false);
  const [data, setData] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .getExplorerStretches({
        state: stateFilter,
        roadClass: roadClassFilter,
        mode,
        sort,
        search,
        vruOnly,
        fogOnly,
        monsoonTrapsOnly,
        limit: 60,
      })
      .then((res) => {
        if (alive) {
          setData(res);
          setLoading(false);
        }
      })
      .catch(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [stateFilter, roadClassFilter, mode, sort, search, vruOnly, fogOnly, monsoonTrapsOnly]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-textPrimary">Training Archive Stretch Table</h2>
          <p className="text-xs text-textSecondary">
            Showing top {data.items.length} of {data.total.toLocaleString('en-IN')} archive records
          </p>
        </div>
        <div className="flex items-center gap-2">
          <TagChip tag="Model" />
          <TagChip tag="Assumed" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-borderTone bg-panel p-3 text-xs">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-textMuted" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search archive ID, state, class..."
            aria-label="Search training stretches"
            className="w-full rounded-lg border border-borderStrong bg-panelInset py-1.5 pl-8 pr-3 text-textPrimary"
          />
        </div>

        <label className="flex items-center gap-1.5 text-textSecondary">
          Rank by:
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1.5 text-textPrimary"
          >
            <option value="risk">Overall Risk ({mode})</option>
            <option value="vru">VRU Conflict Score</option>
            <option value="monsoon_jump">Monsoon Rank Jump</option>
            <option value="night_priority">Night Risk / Stud Cost</option>
            <option value="cost_efficiency">Crashes Avoided / ₹</option>
          </select>
        </label>

        <button
          type="button"
          onClick={() => setVruOnly((v) => !v)}
          aria-pressed={vruOnly}
          className={`rounded-lg border px-2.5 py-1.5 ${
            vruOnly ? 'border-indigoMl bg-indigoMl font-semibold text-bg' : 'border-borderStrong text-textSecondary'
          }`}
        >
          VRU Focus
        </button>
        <button
          type="button"
          onClick={() => setFogOnly((v) => !v)}
          aria-pressed={fogOnly}
          className={`rounded-lg border px-2.5 py-1.5 ${
            fogOnly ? 'border-indigoMl bg-indigoMl font-semibold text-bg' : 'border-borderStrong text-textSecondary'
          }`}
        >
          Fog/Dust
        </button>
        <button
          type="button"
          onClick={() => setMonsoonTrapsOnly((v) => !v)}
          aria-pressed={monsoonTrapsOnly}
          className={`rounded-lg border px-2.5 py-1.5 ${
            monsoonTrapsOnly ? 'border-indigoMl bg-indigoMl font-semibold text-bg' : 'border-borderStrong text-textSecondary'
          }`}
        >
          Monsoon Traps
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-borderTone bg-panel">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-borderTone bg-panelInset text-textSecondary">
            <tr>
              <th className="px-3 py-2.5">#</th>
              <th className="px-3 py-2.5">Archive Stretch</th>
              <th className="px-3 py-2.5">Risk ({mode})</th>
              <th className="px-3 py-2.5">VRU</th>
              <th className="px-3 py-2.5">Monsoon Δ</th>
              <th className="px-3 py-2.5">Suggested Fixes</th>
              <th className="px-3 py-2.5 text-right">Est. Cost</th>
              <th className="px-3 py-2.5">Top Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borderTone">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-textSecondary">
                  Loading archive records...
                </td>
              </tr>
            ) : (
              data.items.map((item, idx) => (
                <tr
                  key={item.stretch_id}
                  onClick={() => onInspectExplorerStretch && onInspectExplorerStretch(item.stretch_id)}
                  className="cursor-pointer transition-colors hover:bg-panelRaised"
                >
                  <td className="px-3 py-2.5 text-textMuted">{idx + 1}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-textPrimary">{item.display_name}</div>
                    <div className="text-[11px] text-textSecondary">
                      {item.stretch_id} · {item.terrain} · {item.posted_speed_limit_kmh} km/h
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="font-bold" style={{ color: riskColor(item.risk_score) }}>
                      {item.risk_score}/100
                    </span>
                    <div className="text-[11px] text-textSecondary">
                      {(item.risk_prob * 100).toFixed(1)}% · {riskLevelLabel(item.risk_score)}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-medium text-textPrimary">{item.vru_score}/100</td>
                  <td className="px-3 py-2.5 text-textSecondary">
                    {item.monsoon_rank_jump >= 0 ? `+${item.monsoon_rank_jump}` : item.monsoon_rank_jump}
                  </td>
                  <td className="px-3 py-2.5 text-gold-ink">{(item.recommended_fixes || []).join(' + ') || '—'}</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-textPrimary">{formatINR(item.bundle_cost_inr)}</td>
                  <td className="max-w-xs truncate px-3 py-2.5 text-textSecondary" title={item.reason_text}>
                    {item.reason_text}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
