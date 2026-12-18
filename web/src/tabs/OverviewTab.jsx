import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, IndianRupee, MapPin, ShieldAlert } from 'lucide-react';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';
import { WhyButton } from '../components/WhyButton.jsx';
import { formatINR, riskColor, riskLevelLabel } from '../utils/format.js';

export function OverviewTab({ stateFilter, roadClassFilter, mode, onSelectStretch }) {
  const [summary, setSummary] = useState(null);
  const [top10, setTop10] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.getSummary({ state: stateFilter, roadClass: roadClassFilter, mode }),
      api.getChart('top10_risky', { state: stateFilter, roadClass: roadClassFilter, mode }),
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

  if (error) return <div className="rounded-xl border border-[#E5484D] bg-[#151515] p-4 text-sm text-[#FCA5A5]">{error}</div>;
  if (!summary || !top10) return <div className="p-6 text-sm text-[#9CA3AF]">Loading risk overview...</div>;

  const openStretch = (id) => {
    onSelectStretch(id);
    navigate('/twin');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#E6E8EB]">Rural Highway Risk &amp; Budget Action Overview</h1>
          <p className="text-xs text-[#9CA3AF]">
            As-of year {summary.as_of_year} predicting fatal/serious crash risk in {summary.prediction_target_year} · Mode: <strong className="text-[#E8B923] uppercase">{mode}</strong>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/budget')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E8B923] px-3.5 py-2 text-xs font-bold text-[#0A0A0A] hover:bg-[#f3c637]"
          >
            Plan ₹10 Lakh Budget <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <WhyButton title="From Black-Spot List to Budget Action">
            <p>Each of the 9,000 simulated stretches is scored by a calibrated Hybrid NN + L2 Logistic model trained strictly on earlier years (2016–2021).</p>
            <p>High-risk stretches (score ≥ 80) are matched to low-cost fixes from <code>config/fixes.yaml</code> (tagged <strong>Assumed</strong>).</p>
          </WhyButton>
        </div>
      </div>

      {/* Three Big KPI Numbers */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#9CA3AF] flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-[#E8B923]" /> Stretches Scanned</span>
            <TagChip tag="Measured" />
          </div>
          <div className="mt-2 text-3xl font-bold text-[#E6E8EB]">{summary.stretches_scanned.toLocaleString('en-IN')}</div>
          <div className="mt-1 text-xs text-[#9CA3AF]">NH, SH &amp; District Roads ({summary.as_of_year})</div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#9CA3AF] flex items-center gap-1.5"><ShieldAlert className="h-3.5 w-3.5 text-[#E5484D]" /> High-Risk Stretches (≥80)</span>
            <TagChip tag="Calculated" />
          </div>
          <div className="mt-2 text-3xl font-bold text-[#E5484D]">{summary.high_risk_count.toLocaleString('en-IN')}</div>
          <div className="mt-1 text-xs text-[#9CA3AF]">Top risk tier for {summary.prediction_target_year}</div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#9CA3AF] flex items-center gap-1.5"><IndianRupee className="h-3.5 w-3.5 text-[#E8B923]" /> Est. Cost to Treat High-Risk</span>
            <TagChip tag="Assumed" />
          </div>
          <div className="mt-2 text-3xl font-bold text-[#E8B923]">{formatINR(summary.est_cost_to_treat_inr)}</div>
          <div className="mt-1 text-xs text-[#9CA3AF]">Est. -{summary.est_fs_avoided_yr} fatal/serious crashes/yr if all treated</div>
        </div>
      </div>

      {/* Interactive Risk Road Strip */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#E6E8EB]">Network Risk Road Strip (Click Any Segment to Inspect Twin)</h2>
          <div className="flex items-center gap-3 text-[11px] text-[#9CA3AF]">
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#9CA3AF]" /> Moderate (&lt;55)</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#E8B923]" /> Elevated (55–79)</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#E5484D]" /> High Risk (≥80)</span>
          </div>
        </div>
        <div className="flex h-10 w-full overflow-hidden rounded-lg border border-zinc-800 bg-[#0A0A0A] p-1 gap-0.5">
          {summary.risk_strip.map((seg) => (
            <button
              key={seg.stretch_id}
              type="button"
              onClick={() => openStretch(seg.stretch_id)}
              title={`${seg.display_name} — Risk ${seg.risk_score}/100 (${riskLevelLabel(seg.risk_score)})`}
              aria-label={`Open ${seg.display_name}, risk ${seg.risk_score}`}
              className="h-full flex-1 rounded-[2px] transition-transform hover:scale-y-125"
              style={{ backgroundColor: riskColor(seg.risk_score) }}
            />
          ))}
        </div>
        <p className="caption-hand mt-2">
          Sampled corridor view across {summary.stretches_scanned.toLocaleString('en-IN')} stretches; red segments flag ≥80/100 risk.
        </p>
      </div>

      {/* Top-10 Risky Stretches Horizontal Bar */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#E6E8EB]">Top 10 Risky Stretches (Click a Bar to Open Digital Twin)</h2>
            <p className="text-xs text-[#9CA3AF]">Y-axis: Stretch name · X-axis: Risk score (0–100)</p>
          </div>
          <TagChip tag="Calculated" />
        </div>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={top10.items} layout="vertical" margin={{ top: 4, right: 44, left: 20, bottom: 4 }}>
              <XAxis type="number" domain={[0, 100]} stroke="#9CA3AF" fontSize={11} />
              <YAxis type="category" dataKey="display_name" width={175} stroke="#E6E8EB" fontSize={11} tickLine={false} />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }}
                formatter={(val, _name, props) => [`${val}/100 (${(props.payload.risk_prob * 100).toFixed(1)}% prob)`, 'Risk Score']}
              />
              <Bar
                dataKey="risk_score"
                radius={[0, 6, 6, 0]}
                className="cursor-pointer"
                onClick={(data) => data?.stretch_id && openStretch(data.stretch_id)}
              >
                {top10.items.map((entry) => (
                  <Cell key={entry.stretch_id} fill={riskColor(entry.risk_score)} />
                ))}
                <LabelList dataKey="risk_score" position="right" fill="#E6E8EB" fontSize={11} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="caption-hand mt-2">{top10.caption}</p>
      </div>
    </div>
  );
}
