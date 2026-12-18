import React, { useEffect, useState } from 'react';
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { IndianRupee, MapPin, ShieldAlert } from 'lucide-react';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';
import { WhyButton } from '../components/WhyButton.jsx';
import { formatINR, riskColor, riskLevelLabel } from '../utils/format.js';

export function OverviewTab({ stateFilter = 'ALL', roadClassFilter = 'ALL', mode = 'dry', onInspectExplorerStretch }) {
  const [summary, setSummary] = useState(null);
  const [top10, setTop10] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.getExplorerSummary({ state: stateFilter, roadClass: roadClassFilter, mode }),
      api.getExplorerChart('top10_risky', { state: stateFilter, roadClass: roadClassFilter, mode }),
    ])
      .then(([s, t]) => {
        if (!alive) return;
        setSummary(s);
        setTop10(t);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [stateFilter, roadClassFilter, mode]);

  if (error) return <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-4 text-sm text-redDanger-ink">{error}</div>;
  if (!summary || !top10) return <div className="p-6 text-sm text-textSecondary">Loading training corpus overview...</div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-textPrimary">Training Corpus Overview ({summary.as_of_year})</h2>
          <p className="text-xs text-textSecondary">
            Predictive evaluation snapshot for target year {summary.prediction_target_year} · Mode: <strong className="uppercase text-indigoMl-ink">{mode}</strong>
          </p>
        </div>
        <WhyButton title="Training Corpus Explorer">
          <p>These records show the historical/synthetic dataset used to train the 3 model variants.</p>
          <p>High-risk threshold ≥80 is highlighted in red danger tokens.</p>
        </WhyButton>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs text-textSecondary">
              <MapPin className="h-3.5 w-3.5 text-blueGeom-ink" aria-hidden="true" /> Corpus Stretches
            </span>
            <TagChip tag="Measured" />
          </div>
          <div className="mt-2 text-3xl font-bold text-textPrimary">{summary.stretches_scanned.toLocaleString('en-IN')}</div>
          <div className="mt-1 text-xs text-textSecondary">NH, SH &amp; District Roads ({summary.as_of_year})</div>
        </div>

        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs text-textSecondary">
              <ShieldAlert className="h-3.5 w-3.5 text-redDanger-ink" aria-hidden="true" /> Corpus High-Risk (≥80)
            </span>
            <TagChip tag="Model" />
          </div>
          <div className="mt-2 text-3xl font-bold text-redDanger-ink">{summary.high_risk_count.toLocaleString('en-IN')}</div>
          <div className="mt-1 text-xs text-textSecondary">Top risk tier in training archive</div>
        </div>

        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs text-textSecondary">
              <IndianRupee className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" /> Corpus Est. Fix Cost
            </span>
            <TagChip tag="Assumed" />
          </div>
          <div className="mt-2 text-3xl font-bold text-gold-ink">{formatINR(summary.est_cost_to_treat_inr)}</div>
          <div className="mt-1 text-xs text-textSecondary">Placeholder rates across high-risk archive</div>
        </div>
      </div>

      <div className="rounded-xl border border-borderTone bg-panel p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-textPrimary">Corpus Risk Distribution Strip</h3>
          <div className="flex items-center gap-3 text-[11px] text-textSecondary">
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-tealSafe" /> Low (&lt;40)</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-amberAccent" /> Moderate (40–59)</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-orangeAccent" /> High (60–79)</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-redDanger" /> Very High (≥80)</span>
          </div>
        </div>
        <div className="flex h-10 w-full gap-0.5 overflow-hidden rounded-lg border border-borderTone bg-panelInset p-1">
          {summary.risk_strip.map((seg) => (
            <button
              key={seg.stretch_id}
              type="button"
              onClick={() => onInspectExplorerStretch && onInspectExplorerStretch(seg.stretch_id)}
              title={`${seg.display_name} — Risk ${seg.risk_score}/100 (${riskLevelLabel(seg.risk_score)})`}
              aria-label={`Inspect training row ${seg.display_name}`}
              className="h-full flex-1 rounded-[2px] transition-transform hover:scale-y-125"
              style={{ backgroundColor: riskColor(seg.risk_score) }}
            />
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-borderTone bg-panel p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-textPrimary">Top 10 Highest-Risk Training Rows</h3>
            <p className="text-xs text-textSecondary">Archive records for reference; use Assess tab to evaluate your own road.</p>
          </div>
          <TagChip tag="Model" />
        </div>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={top10.items} layout="vertical" margin={{ top: 4, right: 44, left: 20, bottom: 4 }}>
              <XAxis type="number" domain={[0, 100]} stroke="var(--text-secondary)" fontSize={11} />
              <YAxis type="category" dataKey="display_name" width={175} stroke="var(--text)" fontSize={11} tickLine={false} />
              <Tooltip
                cursor={{ fill: 'var(--panel-raised)' }}
                contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }}
                formatter={(val, _name, props) => [`${val}/100 (${(props.payload.risk_prob * 100).toFixed(1)}% prob)`, 'Risk Score']}
              />
              <Bar dataKey="risk_score" radius={[0, 6, 6, 0]}>
                {top10.items.map((entry) => (
                  <Cell key={entry.stretch_id} fill={riskColor(entry.risk_score)} />
                ))}
                <LabelList dataKey="risk_score" position="right" fill="var(--text)" fontSize={11} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="caption-hand mt-2">{top10.caption}</p>
      </div>
    </div>
  );
}
