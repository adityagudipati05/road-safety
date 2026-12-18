import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR, riskColor, riskLevelLabel } from '../utils/format.js';

export function PriorityListTab({ stateFilter, roadClassFilter, mode, onSelectStretch }) {
  const [sort, setSort] = useState('risk');
  const [search, setSearch] = useState('');
  const [vruOnly, setVruOnly] = useState(false);
  const [fogOnly, setFogOnly] = useState(false);
  const [monsoonTrapsOnly, setMonsoonTrapsOnly] = useState(false);
  const [data, setData] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .getStretches({
        state: stateFilter,
        roadClass: roadClassFilter,
        mode,
        sort,
        search,
        vruOnly,
        fogOnly,
        monsoonTrapsOnly,
        limit: 80,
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
          <h1 className="text-xl font-bold text-[#E6E8EB]">Ranked Priority Stretch List</h1>
          <p className="text-xs text-[#9CA3AF]">Showing top {data.items.length} of {data.total.toLocaleString('en-IN')} matching stretches · Click any row to open Digital Twin</p>
        </div>
        <div className="flex items-center gap-2">
          <TagChip tag="Calculated" />
          <TagChip tag="Assumed" />
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-zinc-800 bg-[#151515] p-3 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#9CA3AF]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search stretch ID, state, class..."
            aria-label="Search stretches"
            className="w-full rounded-lg border border-zinc-700 bg-[#0A0A0A] py-1.5 pl-8 pr-3 text-[#E6E8EB]"
          />
        </div>

        <label className="flex items-center gap-1.5 text-[#9CA3AF]">
          Rank by:
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-[#0A0A0A] px-2.5 py-1.5 text-[#E6E8EB]"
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
          className={`rounded-lg border px-2.5 py-1.5 ${vruOnly ? 'border-[#E8B923] bg-[#E8B923] text-[#0A0A0A] font-semibold' : 'border-zinc-700 text-zinc-300'}`}
        >
          VRU Focus
        </button>
        <button
          type="button"
          onClick={() => setFogOnly((v) => !v)}
          aria-pressed={fogOnly}
          className={`rounded-lg border px-2.5 py-1.5 ${fogOnly ? 'border-[#E8B923] bg-[#E8B923] text-[#0A0A0A] font-semibold' : 'border-zinc-700 text-zinc-300'}`}
        >
          Fog/Dust Corridors
        </button>
        <button
          type="button"
          onClick={() => setMonsoonTrapsOnly((v) => !v)}
          aria-pressed={monsoonTrapsOnly}
          className={`rounded-lg border px-2.5 py-1.5 ${monsoonTrapsOnly ? 'border-[#E8B923] bg-[#E8B923] text-[#0A0A0A] font-semibold' : 'border-zinc-700 text-zinc-300'}`}
        >
          Monsoon Traps (≥200 jump)
        </button>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-[#151515]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-800 bg-[#111113] text-[#9CA3AF]">
            <tr>
              <th className="px-3 py-2.5">#</th>
              <th className="px-3 py-2.5">Stretch</th>
              <th className="px-3 py-2.5">Risk ({mode})</th>
              <th className="px-3 py-2.5">VRU</th>
              <th className="px-3 py-2.5">Monsoon Δ</th>
              <th className="px-3 py-2.5">Confidence</th>
              <th className="px-3 py-2.5">Suggested Low-Cost Fixes</th>
              <th className="px-3 py-2.5 text-right">Est. Cost</th>
              <th className="px-3 py-2.5">Top Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {loading ? (
              <tr><td colSpan={9} className="px-4 py-6 text-center text-[#9CA3AF]">Loading stretches...</td></tr>
            ) : (
              data.items.map((item, idx) => (
                <tr
                  key={item.stretch_id}
                  onClick={() => {
                    onSelectStretch(item.stretch_id);
                    navigate('/twin');
                  }}
                  className="cursor-pointer transition-colors hover:bg-zinc-800/60"
                >
                  <td className="px-3 py-2.5 text-[#9CA3AF]">{idx + 1}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-[#E6E8EB]">{item.display_name}</div>
                    <div className="text-[11px] text-[#9CA3AF]">
                      {item.stretch_id} · {item.terrain} · {item.posted_speed_limit_kmh} km/h
                      {item.is_curve ? ' · Curve' : ''}
                      {item.village_crossing ? ' · Village' : ''}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="font-bold" style={{ color: riskColor(item.risk_score) }}>
                      {item.risk_score}/100
                    </span>
                    <div className="text-[11px] text-[#9CA3AF]">
                      {(item.risk_prob * 100).toFixed(1)}% · {riskLevelLabel(item.risk_score)}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-medium text-[#E6E8EB]">{item.vru_score}/100</td>
                  <td className="px-3 py-2.5">
                    <span className={item.monsoon_rank_jump >= 200 ? 'text-[#E8B923] font-semibold' : 'text-[#9CA3AF]'}>
                      {item.monsoon_rank_jump >= 0 ? `+${item.monsoon_rank_jump}` : item.monsoon_rank_jump}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-200">{item.confidence}</span>
                  </td>
                  <td className="px-3 py-2.5 text-[#E8B923]">{item.recommended_fixes.join(' + ') || '—'}</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-[#E6E8EB]">{formatINR(item.bundle_cost_inr)}</td>
                  <td className="max-w-xs truncate px-3 py-2.5 text-[#9CA3AF]" title={item.reason_text}>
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
