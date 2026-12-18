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
import { Database, RefreshCw } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { OverviewTab } from './OverviewTab.jsx';
import { PriorityListTab } from './PriorityListTab.jsx';
import { AnalyticsTab } from './AnalyticsTab.jsx';

export function ModelLabTab() {
  const { health } = useCaseContext();
  const [subTab, setSubTab] = useState('benchmarks'); // 'benchmarks' | 'overview' | 'priority' | 'analytics'
  const [comp, setComp] = useState(null);
  const [curve, setCurve] = useState(null);
  const [shapG, setShapG] = useState(null);
  const [retraining, setRetraining] = useState(false);
  const [retrainMsg, setRetrainMsg] = useState('');
  const [inspectedArchiveId, setInspectedArchiveId] = useState(null);
  const [inspectedStretch, setInspectedStretch] = useState(null);

  const loadAll = () => {
    Promise.all([
      api.getModelComparison(),
      api.getTrainingCurve(),
      api.getShapGlobal(),
    ])
      .then(([c, tc, sg]) => {
        setComp(c);
        setCurve(tc);
        setShapG(sg);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!inspectedArchiveId) {
      setInspectedStretch(null);
      return;
    }
    api.getExplorerStretch(inspectedArchiveId).then(setInspectedStretch).catch(() => {});
  }, [inspectedArchiveId]);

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

  if (!comp || !curve || !shapG) {
    return <div className="p-6 text-sm text-textSecondary">Loading Model Lab &amp; 3-Variant Ablation metrics...</div>;
  }

  const barData = (comp.table || []).map((m) => ({
    model: m.model,
    AP: m.test_ap,
    Recall10: m.test_recall_top10,
  }));

  const ablationRows = comp.registry?.ablation || [];
  const hybridCal = (comp.table || []).find((m) => m.model === 'Hybrid NN+L2')?.calibration_curve || [];
  const hybridPr = (comp.table || []).find((m) => m.model === 'Hybrid NN+L2')?.pr_curve || [];
  const prov = health?.data_provenance || comp.registry?.data_provenance;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-textPrimary">
            Model Lab &amp; Training Data Explorer
          </h1>
          <p className="text-xs text-textSecondary">
            Version: <strong className="text-indigoMl-ink">{comp.registry?.model_version}</strong> · Data through:{' '}
            {comp.registry?.data_through_year} · Test positive rate: {(comp.positive_rate_test * 100).toFixed(2)}%
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-borderStrong bg-panel p-1 text-xs">
            {[
              ['benchmarks', 'Models & Ablation'],
              ['overview', 'Explorer: Overview'],
              ['priority', 'Explorer: Archive Table'],
              ['analytics', 'Explorer: Crash Analytics'],
            ].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSubTab(k)}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  subTab === k ? 'bg-indigoMl font-semibold text-bg' : 'text-textSecondary hover:text-textPrimary'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={retraining}
            onClick={handleRetrain}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-3.5 py-2 text-xs font-bold text-bg disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${retraining ? 'animate-spin' : ''}`} aria-hidden="true" />
            {retraining ? 'Retraining...' : 'Trigger Expanding-Window Retrain'}
          </button>
        </div>
      </div>

      {retrainMsg && (
        <div className="rounded-lg border border-gold-line bg-gold-soft px-3 py-2 text-xs text-gold-ink">{retrainMsg}</div>
      )}

      {subTab !== 'benchmarks' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigoMl-line bg-indigoMl-soft p-3 text-xs text-indigoMl-ink">
            <span className="flex items-center gap-2 font-semibold">
              <Database className="h-4 w-4" aria-hidden="true" />
              These are the records the models were trained on, not your road. (Source: {(prov?.source_names || []).join(', ')})
            </span>
            <TagChip tag={prov?.is_simulated ? 'Assumed' : 'Measured'} />
          </div>

          {inspectedStretch && (
            <div className="rounded-xl border border-borderStrong bg-panelRaised p-3 text-xs">
              <div className="flex items-center justify-between">
                <strong className="text-textPrimary">Archive Record Preview: {inspectedStretch.display_name}</strong>
                <button
                  type="button"
                  onClick={() => setInspectedArchiveId(null)}
                  className="text-textMuted hover:text-textPrimary"
                >
                  Close
                </button>
              </div>
              <div className="mt-1 text-textSecondary">
                Archive Risk: {inspectedStretch.risk?.risk_score}/100 · Speed Limit: {inspectedStretch.road?.posted_speed_limit_kmh} km/h · Read-only training row.
              </div>
            </div>
          )}

          {subTab === 'overview' && <OverviewTab onInspectExplorerStretch={setInspectedArchiveId} />}
          {subTab === 'priority' && <PriorityListTab onInspectExplorerStretch={setInspectedArchiveId} />}
          {subTab === 'analytics' && <AnalyticsTab />}
        </div>
      ) : (
        <>
          {/* 3-Variant Ablation Table (struct -> counts -> full) */}
          {ablationRows.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-indigoMl-line bg-panel p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-textPrimary">
                  3-Variant Input Routing &amp; No-History Ablation (Temporal Test 2023–2024)
                </h2>
                <TagChip tag="Model" />
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-borderTone text-textSecondary">
                  <tr>
                    <th className="py-2">Variant Route</th>
                    <th className="py-2">Champion Model</th>
                    <th className="py-2">Features (D)</th>
                    <th className="py-2">Champion AP (95% CI)</th>
                    <th className="py-2">Recall@Top-10%</th>
                    <th className="py-2">Brier</th>
                    <th className="py-2">Hybrid AP / Brier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderTone">
                  {ablationRows.map((r) => (
                    <tr key={r.variant}>
                      <td className="py-2 font-bold text-indigoMl-ink">M-{r.variant}</td>
                      <td className="py-2 font-semibold text-textPrimary">{r.champion}</td>
                      <td className="py-2">{r.n_features}</td>
                      <td className="py-2 font-semibold text-gold-ink">
                        {Number(r.test_ap).toFixed(4)} [{r.test_ap_ci95?.[0]}, {r.test_ap_ci95?.[1]}]
                      </td>
                      <td className="py-2">{Number(r.recall_top10).toFixed(4)}</td>
                      <td className="py-2">{Number(r.brier).toFixed(4)}</td>
                      <td className="py-2 text-textSecondary">
                        {Number(r.hybrid_ap).toFixed(4)} / {Number(r.hybrid_brier).toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Model Comparison Bar + Training Curve */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-borderTone bg-panel p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-textPrimary">M-full Test Set Comparison (AP &amp; Recall@Top-10%)</h2>
                <TagChip tag="Model" />
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barData}>
                    <XAxis dataKey="model" stroke="var(--text)" fontSize={10} />
                    <YAxis stroke="var(--text-secondary)" fontSize={11} domain={[0, 0.75]} />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="AP" name="Average Precision (PR-AUC)" fill="var(--indigo)" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Recall10" name="Recall@Top-10%" fill="var(--blue)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="caption-hand mt-2">{comp.caption}</p>
            </div>

            <div className="rounded-xl border border-borderTone bg-panel p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-textPrimary">
                  PyTorch MLP Training vs. Validation Loss (Early Stop @ Epoch {curve.early_stopping_epoch})
                </h2>
                <TagChip tag="Model" />
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={curve.epochs}>
                    <XAxis dataKey="epoch" stroke="var(--text-secondary)" fontSize={11} />
                    <YAxis stroke="var(--text-secondary)" fontSize={11} />
                    <ReferenceLine
                      x={curve.early_stopping_epoch}
                      stroke="var(--gold)"
                      strokeDasharray="4 4"
                      label={{ value: 'Early Stop', fill: 'var(--gold-ink)', fontSize: 10 }}
                    />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="train_loss" name="Train Loss" stroke="var(--blue)" dot={false} />
                    <Line type="monotone" dataKey="val_loss" name="Validation Loss" stroke="var(--orange)" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="caption-hand mt-2">{curve.caption}</p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-borderTone bg-panel p-4">
            <h2 className="mb-2 text-sm font-semibold text-textPrimary">
              Temporal Test (2023–2024) Metrics &amp; 1,000-Stretch Bootstrap 95% CIs
            </h2>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-borderTone text-textSecondary">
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
              <tbody className="divide-y divide-borderTone">
                {comp.table.map((m) => (
                  <tr key={m.model} className={m.model === comp.winner_by_test_ap ? 'bg-indigoMl-soft' : ''}>
                    <td className="py-2 font-semibold text-textPrimary">{m.model}</td>
                    <td className="py-2 font-semibold text-indigoMl-ink">
                      {m.test_ap.toFixed(4)} [{m.test_ap_ci95[0]}, {m.test_ap_ci95[1]}]
                    </td>
                    <td className="py-2">{m.test_roc_auc.toFixed(4)}</td>
                    <td className="py-2">
                      {m.test_recall_top10.toFixed(4)} [{m.test_r10_ci95[0]}, {m.test_r10_ci95[1]}]
                    </td>
                    <td className="py-2">{m.test_recall_top5.toFixed(4)}</td>
                    <td className="py-2">{m.test_precision_top10.toFixed(4)}</td>
                    <td className="py-2">{m.test_brier.toFixed(4)}</td>
                    <td className="py-2">{m.test_log_loss.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-borderTone bg-panel p-4">
              <h2 className="mb-2 text-sm font-semibold text-textPrimary">Global SHAP Top Drivers</h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={(shapG.top_features || []).slice(0, 8)} layout="vertical" margin={{ left: 10 }}>
                    <XAxis type="number" stroke="var(--text-secondary)" fontSize={10} />
                    <YAxis type="category" dataKey="label" width={140} stroke="var(--text)" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 11, color: 'var(--text)' }} />
                    <Bar dataKey="mean_abs_shap" fill="var(--indigo)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="caption-hand mt-2">{shapG.caption}</p>
            </div>

            <div className="rounded-xl border border-borderTone bg-panel p-4">
              <h2 className="mb-2 text-sm font-semibold text-textPrimary">Hybrid Calibration Curve</h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={hybridCal}>
                    <XAxis dataKey="mean_pred" stroke="var(--text-secondary)" fontSize={10} domain={[0, 1]} />
                    <YAxis stroke="var(--text-secondary)" fontSize={10} domain={[0, 1]} />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 11, color: 'var(--text)' }} />
                    <Line type="monotone" dataKey="fraction_pos" name="Observed FS Rate" stroke="var(--indigo)" strokeWidth={2} />
                    <Line type="monotone" dataKey="mean_pred" name="Ideal Diagonal" stroke="var(--slate)" strokeDasharray="4 4" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-borderTone bg-panel p-4">
              <h2 className="mb-2 text-sm font-semibold text-textPrimary">Hybrid Precision-Recall Curve</h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={hybridPr}>
                    <XAxis dataKey="recall" stroke="var(--text-secondary)" fontSize={10} domain={[0, 1]} />
                    <YAxis stroke="var(--text-secondary)" fontSize={10} domain={[0, 1]} />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 11, color: 'var(--text)' }} />
                    <Line type="monotone" dataKey="precision" name="Precision" stroke="var(--blue)" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border border-amberAccent-line bg-amberAccent-soft p-4 text-xs text-textPrimary">
            <h2 className="text-sm font-bold text-amberAccent-ink">Honest Reporting &amp; Scope Limitations</h2>
            <p>• <strong>Champion selection per variant:</strong> Serving selects the highest validation AP model (XGBoost or Hybrid), while always reporting the Hybrid probability &amp; model disagreement.</p>
            <p>• <strong>Transfer warning:</strong> A model trained on simulated data or UK STATS19 does not generalize blindly to Indian rural mixed traffic without local iRAD/eDAR re-training.</p>
            <p>• <strong>Assumed treatment effect sizes:</strong> All reductions in <code>config/fixes.yaml</code> remain tagged Assumed until published studies or PWD SOR sheets are attached.</p>
          </div>
        </>
      )}
    </div>
  );
}
