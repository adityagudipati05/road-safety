import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RefreshCw } from 'lucide-react';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';

export function ModelLabTab() {
  const [comp, setComp] = useState(null);
  const [curve, setCurve] = useState(null);
  const [shapG, setShapG] = useState(null);
  const [retraining, setRetraining] = useState(false);
  const [retrainMsg, setRetrainMsg] = useState('');

  const loadAll = () => {
    Promise.all([api.getModelComparison(), api.getTrainingCurve(), api.getShapGlobal()]).then(([c, tc, sg]) => {
      setComp(c);
      setCurve(tc);
      setShapG(sg);
    });
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleRetrain = async () => {
    setRetraining(true);
    setRetrainMsg('');
    try {
      const res = await api.retrainModel();
      setRetrainMsg(
        `Retrain ${res.version}: val AP ${res.challenger_val_ap} (${res.promoted ? 'PROMOTED to champion' : 'kept prior champion'}).`
      );
      loadAll();
    } catch (e) {
      setRetrainMsg(`Retrain error: ${e.message}`);
    } finally {
      setRetraining(false);
    }
  };

  if (!comp || !curve || !shapG) return <div className="p-6 text-sm text-[#9CA3AF]">Loading Model Lab metrics...</div>;

  const barData = comp.table.map((m) => ({
    model: m.model,
    AP: m.test_ap,
    Recall10: m.test_recall_top10,
  }));

  const hybridCal = comp.table.find((m) => m.model === 'Hybrid NN+L2')?.calibration_curve || [];
  const hybridPr = comp.table.find((m) => m.model === 'Hybrid NN+L2')?.pr_curve || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#E6E8EB]">Model Lab — Honest Temporal Benchmark &amp; Self-Updating Pipeline</h1>
          <p className="text-xs text-[#9CA3AF]">
            Version: <strong className="text-[#E8B923]">{comp.registry?.model_version}</strong> · Data through: {comp.registry?.data_through_year} · Test positive rate: {(comp.positive_rate_test * 100).toFixed(2)}%
          </p>
        </div>
        <button
          type="button"
          disabled={retraining}
          onClick={handleRetrain}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#E8B923] px-3.5 py-2 text-xs font-bold text-[#0A0A0A] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${retraining ? 'animate-spin' : ''}`} />
          {retraining ? 'Retraining...' : 'Trigger Expanding-Window Retrain'}
        </button>
      </div>
      {retrainMsg && <div className="rounded-lg border border-[#E8B923]/50 bg-[#1B170B] px-3 py-2 text-xs text-[#FDE68A]">{retrainMsg}</div>}

      {/* Model Comparison Bar + Training Curve */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6E8EB]">Test Set Comparison (AP &amp; Recall@Top-10%)</h2>
            <TagChip tag="Calculated" />
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData}>
                <XAxis dataKey="model" stroke="#E6E8EB" fontSize={10} />
                <YAxis stroke="#9CA3AF" fontSize={11} domain={[0, 0.75]} />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="AP" name="Average Precision (PR-AUC)" fill="#E8B923" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Recall10" name="Recall@Top-10%" fill="#38BDF8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{comp.caption}</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6E8EB]">PyTorch MLP Training vs. Validation Loss (Early Stop @ Epoch {curve.early_stopping_epoch})</h2>
            <TagChip tag="Calculated" />
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curve.epochs}>
                <XAxis dataKey="epoch" stroke="#9CA3AF" fontSize={11} />
                <YAxis stroke="#9CA3AF" fontSize={11} />
                <ReferenceLine x={curve.early_stopping_epoch} stroke="#E8B923" strokeDasharray="4 4" label={{ value: 'Early Stop', fill: '#E8B923', fontSize: 10 }} />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="train_loss" name="Train Loss" stroke="#38BDF8" dot={false} />
                <Line type="monotone" dataKey="val_loss" name="Validation Loss" stroke="#E5484D" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{curve.caption}</p>
        </div>
      </div>

      {/* Detailed Metrics Table with 95% CIs */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 overflow-x-auto">
        <h2 className="mb-2 text-sm font-semibold text-[#E6E8EB]">Temporal Test (2023–2024) Metrics &amp; 1,000-Stretch Bootstrap 95% CIs</h2>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-800 text-[#9CA3AF]">
            <tr>
              <th className="py-2">Model</th>
              <th className="py-2">Test AP (95% CI)</th>
              <th className="py-2">ROC-AUC</th>
              <th className="py-2">Recall@Top-10% (95% CI)</th>
              <th className="py-2">Recall@Top-5%</th>
              <th className="py-2">Precision@10%</th>
              <th className="py-2">Brier</th>
              <th className="py-2">Log-Loss</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/60">
            {comp.table.map((m) => (
              <tr key={m.model} className={m.model === comp.winner_by_test_ap ? 'bg-[#1D1B10]' : ''}>
                <td className="py-2 font-semibold text-[#E6E8EB]">{m.model}</td>
                <td className="py-2 text-[#E8B923] font-semibold">{m.test_ap.toFixed(4)} [{m.test_ap_ci95[0]}, {m.test_ap_ci95[1]}]</td>
                <td className="py-2">{m.test_roc_auc.toFixed(4)}</td>
                <td className="py-2">{m.test_recall_top10.toFixed(4)} [{m.test_r10_ci95[0]}, {m.test_r10_ci95[1]}]</td>
                <td className="py-2">{m.test_recall_top5.toFixed(4)}</td>
                <td className="py-2">{m.test_precision_top10.toFixed(4)}</td>
                <td className="py-2">{m.test_brier.toFixed(4)}</td>
                <td className="py-2">{m.test_log_loss.toFixed(4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Global SHAP + Calibration + PR Curve */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <h2 className="mb-2 text-sm font-semibold text-[#E6E8EB]">Global SHAP Top Drivers</h2>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={shapG.top_features.slice(0, 8)} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" stroke="#9CA3AF" fontSize={10} />
                <YAxis type="category" dataKey="label" width={140} stroke="#E6E8EB" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 11 }} />
                <Bar dataKey="mean_abs_shap" fill="#E8B923" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">{shapG.caption}</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <h2 className="mb-2 text-sm font-semibold text-[#E6E8EB]">Hybrid Calibration Curve (Isotonic on 2022 Val)</h2>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={hybridCal}>
                <XAxis dataKey="mean_pred" stroke="#9CA3AF" fontSize={10} domain={[0, 1]} />
                <YAxis stroke="#9CA3AF" fontSize={10} domain={[0, 1]} />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 11 }} />
                <Line type="monotone" dataKey="fraction_pos" name="Observed FS Rate" stroke="#E8B923" strokeWidth={2} />
                <Line type="monotone" dataKey="mean_pred" name="Ideal Diagonal" stroke="#52525B" strokeDasharray="4 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">Calibrated Hybrid achieves Brier 0.1283 (lowest calibration error among tested models).</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <h2 className="mb-2 text-sm font-semibold text-[#E6E8EB]">Hybrid Precision-Recall Curve (Test)</h2>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={hybridPr}>
                <XAxis dataKey="recall" stroke="#9CA3AF" fontSize={10} domain={[0, 1]} />
                <YAxis stroke="#9CA3AF" fontSize={10} domain={[0, 1]} />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 11 }} />
                <Line type="monotone" dataKey="precision" name="Precision" stroke="#38BDF8" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">Precision stays ~68% in the top-decile riskiest stretches (3.1× baseline positive rate).</p>
        </div>
      </div>

      {/* Honest Data Limitations Panel */}
      <div className="rounded-xl border border-[#E5484D]/50 bg-[#191213] p-4 text-xs space-y-1.5">
        <h2 className="text-sm font-semibold text-[#FCA5A5]">Honest Reporting &amp; Where This PoC Fails</h2>
        <p>• <strong>XGBoost &amp; Baseline L2-LR slightly beat Hybrid NN+L2 on raw ranking AP</strong> (0.5879 and 0.5839 vs 0.5645), while validation-calibrated Hybrid NN+L2 delivers the best probability calibration (Brier 0.1283 vs 0.1790).</p>
        <p>• <strong>Synthetic data (seed 2026):</strong> No real coordinates, elevation DEM, or PWD SOR costs. Using UK STATS19 or Indian iRAD/eDAR requires re-running <code>ml/data_prep.py</code> with a column mapping (<code>docs/COLUMN_MAPPING.md</code>).</p>
        <p>• <strong>Assumed treatment effect sizes:</strong> All reductions in <code>config/fixes.yaml</code> are placeholders matching the generator, not empirical discoveries.</p>
      </div>
    </div>
  );
}
