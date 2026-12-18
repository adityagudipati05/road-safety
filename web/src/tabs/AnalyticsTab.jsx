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

const PIE_VARS = ['var(--gold)', 'var(--blue)', 'var(--orange)', 'var(--teal)', 'var(--violet)', 'var(--slate)'];

export function AnalyticsTab({ stateFilter = 'ALL', roadClassFilter = 'ALL', mode = 'dry' }) {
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
      api.getExplorerChart('crashes_by_hour', opts),
      api.getExplorerChart('severity_by_condition', opts),
      api.getExplorerChart('crash_heatmap', opts),
      api.getExplorerChart('stacked_crashes', opts),
      api.getExplorerChart('road_user_pie', opts),
      api.getExplorerChart('monsoon_shifts', opts),
    ])
      .then(([h, c, hm, st, p, m]) => {
        if (!alive) return;
        setHourly(h);
        setCond(c);
        setHeatmap(hm);
        setStacked(st);
        setPie(p);
        setMonsoon(m);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [stateFilter, roadClassFilter, mode]);

  if (!hourly || !cond || !heatmap || !stacked || !pie || !monsoon) {
    return <div className="p-6 text-sm text-textSecondary">Loading training corpus analytics...</div>;
  }

  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const hmMap = {};
  let maxCell = 1;
  for (const r of heatmap.items || []) {
    hmMap[`${r.day_of_week}-${r.hour}`] = r;
    if (r.fatal_serious > maxCell) maxCell = r.fatal_serious;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-textPrimary">Training Corpus Crash &amp; Seasonal Distributions</h2>
          <p className="text-xs text-textSecondary">Aggregate patterns in the training crash and stretch-year tables.</p>
        </div>
        <TagChip tag="Measured" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <h3 className="mb-2 text-sm font-semibold text-textPrimary">
            Crashes by Hour (Shaded Night 19:00–05:00 &amp; School Peaks)
          </h3>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={hourly.items}>
                <XAxis dataKey="hour" stroke="var(--text-secondary)" fontSize={11} />
                <YAxis stroke="var(--text-secondary)" fontSize={11} />
                <ReferenceArea x1={0} x2={5} fill="var(--amber)" fillOpacity={0.08} />
                <ReferenceArea x1={19} x2={23} fill="var(--amber)" fillOpacity={0.08} />
                <ReferenceArea x1={8} x2={10} fill="var(--blue)" fillOpacity={0.08} />
                <ReferenceArea x1={15} x2={18} fill="var(--blue)" fillOpacity={0.08} />
                <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area type="monotone" dataKey="fatal_serious" name="Fatal / Serious" stroke="var(--red)" fill="var(--red)" fillOpacity={0.25} />
                <Area type="monotone" dataKey="slight" name="Slight / Minor" stroke="var(--slate)" fill="var(--slate)" fillOpacity={0.14} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{hourly.caption}</p>
        </div>

        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <h3 className="mb-2 text-sm font-semibold text-textPrimary">Severity Share by Condition (% Fatal or Serious)</h3>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cond.items}>
                <XAxis dataKey="condition" stroke="var(--text)" fontSize={11} />
                <YAxis stroke="var(--text-secondary)" fontSize={11} unit="%" />
                <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }} />
                <Bar dataKey="fatal_serious_pct" name="Fatal/Serious %" radius={[6, 6, 0, 0]}>
                  {cond.items.map((item, idx) => (
                    <Cell key={idx} fill={item.condition === 'Night' || item.condition === 'Wet' ? 'var(--orange)' : 'var(--blue)'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{cond.caption}</p>
        </div>
      </div>

      <div className="rounded-xl border border-borderTone bg-panel p-4">
        <h3 className="mb-2 text-sm font-semibold text-textPrimary">
          Crash Heatmap (Hour × Day of Week · Fatal/Serious Intensity)
        </h3>
        <div className="overflow-x-auto">
          <div className="min-w-[640px] space-y-1">
            {days.map((dName, dIdx) => (
              <div key={dName} className="flex items-center gap-1">
                <span className="w-9 text-[11px] text-textSecondary">{dName}</span>
                <div className="grid flex-1 gap-0.5" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
                  {Array.from({ length: 24 }, (_, h) => {
                    const cell = hmMap[`${dIdx}-${h}`] || { fatal: 0, serious: 0, slight: 0, fatal_serious: 0 };
                    const alpha = Math.max(0.08, cell.fatal_serious / maxCell);
                    return (
                      <div
                        key={h}
                        title={`${dName} ${String(h).padStart(2, '0')}:00 — Fatal: ${cell.fatal}, Serious: ${cell.serious}, Slight: ${cell.slight}`}
                        className="h-5 rounded-[3px]"
                        style={{ backgroundColor: 'var(--red)', opacity: alpha }}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="caption-hand mt-2">{heatmap.caption}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <h3 className="mb-2 text-sm font-semibold text-textPrimary">Top Crash Archive Stretches</h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stacked.items} layout="vertical" margin={{ left: 20 }}>
                <XAxis type="number" stroke="var(--text-secondary)" fontSize={11} />
                <YAxis type="category" dataKey="display_name" width={145} stroke="var(--text)" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="fatal" stackId="a" fill="var(--red)" name="Fatal" />
                <Bar dataKey="serious" stackId="a" fill="var(--orange)" name="Serious" />
                <Bar dataKey="slight" stackId="a" fill="var(--slate)" name="Slight" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{stacked.caption}</p>
        </div>

        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <h3 className="mb-2 text-sm font-semibold text-textPrimary">Crash Share by Primary Road User</h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={pie.items} dataKey="crashes" nameKey="road_user" innerRadius={50} outerRadius={88} paddingAngle={2}>
                  {pie.items.map((_e, idx) => (
                    <Cell key={idx} fill={PIE_VARS[idx % PIE_VARS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{pie.caption}</p>
        </div>
      </div>

      <div className="rounded-xl border border-borderTone bg-panel p-4">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-textPrimary">Archive Monsoon vs. Dry Shifts</h3>
          <TagChip tag="Assumed" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-borderTone text-textSecondary">
              <tr>
                <th className="py-2">Stretch</th>
                <th className="py-2">Dry Score</th>
                <th className="py-2">Monsoon Score</th>
                <th className="py-2">Rank Jump</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderTone">
              {(monsoon.items || []).slice(0, 8).map((m) => (
                <tr key={m.stretch_id}>
                  <td className="py-1.5 font-semibold text-textPrimary">{m.display_name}</td>
                  <td className="py-1.5">{m.dry_risk_score}</td>
                  <td className="py-1.5 font-bold text-blueGeom-ink">{m.monsoon_risk_score}</td>
                  <td className="py-1.5 font-bold text-orangeAccent-ink">+{m.rank_jump} places</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
