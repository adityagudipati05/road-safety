import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';

const PIE_COLORS = ['#E8B923', '#38BDF8', '#E5484D', '#22C55E', '#A855F7', '#9CA3AF'];

export function AnalyticsTab({ stateFilter, roadClassFilter, mode }) {
  const [hourly, setHourly] = useState(null);
  const [cond, setCond] = useState(null);
  const [heatmap, setHeatmap] = useState(null);
  const [stacked, setStacked] = useState(null);
  const [pie, setPie] = useState(null);
  const [monsoon, setMonsoon] = useState(null);

  useEffect(() => {
    let alive = true;
    const opts = { state: stateFilter, roadClass: roadClassFilter, mode };
    Promise.all([
      api.getChart('crashes_by_hour', opts),
      api.getChart('severity_by_condition', opts),
      api.getChart('crash_heatmap', opts),
      api.getChart('stacked_crashes', opts),
      api.getChart('road_user_pie', opts),
      api.getChart('monsoon_shifts', opts),
    ]).then(([h, c, hm, st, p, m]) => {
      if (!alive) return;
      setHourly(h);
      setCond(c);
      setHeatmap(hm);
      setStacked(st);
      setPie(p);
      setMonsoon(m);
    });
    return () => {
      alive = false;
    };
  }, [stateFilter, roadClassFilter, mode]);

  if (!hourly || !cond || !heatmap || !stacked || !pie || !monsoon) {
    return <div className="p-6 text-sm text-[#9CA3AF]">Loading crash analytics...</div>;
  }

  // Group heatmap rows by day 0..6
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const hmMap = {};
  let maxCell = 1;
  for (const r of heatmap.items) {
    hmMap[`${r.day_of_week}-${r.hour}`] = r;
    if (r.fatal_serious > maxCell) maxCell = r.fatal_serious;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#E6E8EB]">Corridor Crash &amp; Seasonal Analytics</h1>
          <p className="text-xs text-[#9CA3AF]">54,014 simulated crash records (2013–2025) and 9,000 stretches (2024).</p>
        </div>
        <TagChip tag="Measured" />
      </div>

      {/* Crashes by Hour + Severity by Condition */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <h2 className="mb-2 text-sm font-semibold text-[#E6E8EB]">Crashes by Hour (Shaded Night 19:00–05:00 &amp; School Peaks)</h2>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={hourly.items}>
                <XAxis dataKey="hour" stroke="#9CA3AF" fontSize={11} />
                <YAxis stroke="#9CA3AF" fontSize={11} />
                <ReferenceArea x1={0} x2={5} fill="#E8B923" fillOpacity={0.07} />
                <ReferenceArea x1={19} x2={23} fill="#E8B923" fillOpacity={0.07} />
                <ReferenceArea x1={8} x2={10} fill="#38BDF8" fillOpacity={0.07} />
                <ReferenceArea x1={15} x2={18} fill="#38BDF8" fillOpacity={0.07} />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area type="monotone" dataKey="fatal_serious" name="Fatal / Serious" stroke="#E5484D" fill="#E5484D" fillOpacity={0.25} />
                <Area type="monotone" dataKey="slight" name="Slight / Minor" stroke="#9CA3AF" fill="#9CA3AF" fillOpacity={0.12} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{hourly.caption}</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <h2 className="mb-2 text-sm font-semibold text-[#E6E8EB]">Severity Share by Condition (% Fatal or Serious)</h2>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cond.items}>
                <XAxis dataKey="condition" stroke="#E6E8EB" fontSize={11} />
                <YAxis stroke="#9CA3AF" fontSize={11} unit="%" />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }} />
                <Bar dataKey="fatal_serious_pct" name="Fatal/Serious %" radius={[6, 6, 0, 0]}>
                  {cond.items.map((item, idx) => (
                    <Cell key={idx} fill={item.condition === 'Night' || item.condition === 'Wet' ? '#E5484D' : '#E8B923'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{cond.caption}</p>
        </div>
      </div>

      {/* 2D Crash Heatmap */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
        <h2 className="mb-2 text-sm font-semibold text-[#E6E8EB]">Crash Heatmap (Hour × Day of Week · Fatal/Serious Intensity)</h2>
        <div className="overflow-x-auto">
          <div className="min-w-[640px] space-y-1">
            {days.map((dName, dIdx) => (
              <div key={dName} className="flex items-center gap-1">
                <span className="w-9 text-[11px] text-[#9CA3AF]">{dName}</span>
                <div className="grid flex-1 grid-cols-24 gap-0.5" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
                  {Array.from({ length: 24 }, (_, h) => {
                    const cell = hmMap[`${dIdx}-${h}`] || { fatal: 0, serious: 0, slight: 0, fatal_serious: 0 };
                    const alpha = Math.max(0.08, cell.fatal_serious / maxCell);
                    return (
                      <div
                        key={h}
                        title={`${dName} ${String(h).padStart(2, '0')}:00 — Fatal: ${cell.fatal}, Serious: ${cell.serious}, Slight: ${cell.slight}`}
                        className="h-5 rounded-[3px]"
                        style={{ backgroundColor: `rgba(229, 72, 77, ${alpha.toFixed(2)})` }}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="flex items-center gap-1 pt-1">
              <span className="w-9" />
              <div className="flex flex-1 justify-between text-[10px] text-[#9CA3AF]">
                <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>23:00</span>
              </div>
            </div>
          </div>
        </div>
        <p className="caption-hand mt-2">{heatmap.caption}</p>
      </div>

      {/* Stacked Bar + Road User Pie */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <h2 className="mb-2 text-sm font-semibold text-[#E6E8EB]">Top Crash Stretches (Fatal / Serious / Slight)</h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stacked.items} layout="vertical" margin={{ left: 20 }}>
                <XAxis type="number" stroke="#9CA3AF" fontSize={11} />
                <YAxis type="category" dataKey="display_name" width={145} stroke="#E6E8EB" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="fatal" stackId="a" fill="#E5484D" name="Fatal" />
                <Bar dataKey="serious" stackId="a" fill="#E8B923" name="Serious" />
                <Bar dataKey="slight" stackId="a" fill="#6B7280" name="Slight" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{stacked.caption}</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <h2 className="mb-2 text-sm font-semibold text-[#E6E8EB]">Crash Share by Primary Road User</h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={pie.items} dataKey="crashes" nameKey="road_user" innerRadius={50} outerRadius={88} paddingAngle={2}>
                  {pie.items.map((_e, idx) => (
                    <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{pie.caption}</p>
        </div>
      </div>

      {/* Monsoon Traps Table */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#E6E8EB]">Monsoon vs. Dry Rank Shifts ("Monsoon Traps" for Pre-Monsoon HFST / Drainage)</h2>
          <TagChip tag="Assumed" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 text-[#9CA3AF]">
              <tr>
                <th className="py-2">Stretch</th>
                <th className="py-2">Dry Score</th>
                <th className="py-2">Monsoon Score</th>
                <th className="py-2">Rank Jump</th>
                <th className="py-2">Wet Crashes</th>
                <th className="py-2">Poor Drainage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {monsoon.items.slice(0, 10).map((m) => (
                <tr key={m.stretch_id}>
                  <td className="py-1.5 font-semibold text-[#E6E8EB]">{m.display_name}</td>
                  <td className="py-1.5">{m.dry_risk_score}</td>
                  <td className="py-1.5 font-bold text-[#E8B923]">{m.monsoon_risk_score}</td>
                  <td className="py-1.5 font-bold text-[#E5484D]">+{m.rank_jump} places</td>
                  <td className="py-1.5">{m.wet_crashes}</td>
                  <td className="py-1.5">{m.drainage_poor ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="caption-hand mt-2">{monsoon.caption}</p>
      </div>
    </div>
  );
}
