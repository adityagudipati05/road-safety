import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { ColorLegend } from '../components/ColorLegend.jsx';
import { TagChip } from '../components/TagChip.jsx';

export function AboutTab() {
  const [assumptions, setAssumptions] = useState(null);

  useEffect(() => {
    api.getAssumptions().then(setAssumptions).catch(() => {});
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-textPrimary">About, Methodology, Colour Guide &amp; Assumptions Ledger</h1>
        <p className="text-xs text-textSecondary">
          Strict separation between Trained ML outputs, Deterministic Physics/IRC Rules, and LLM phrasing.
        </p>
      </div>

      {/* ML vs Rules vs LLM Role Table (§17) */}
      <div className="overflow-x-auto rounded-xl border border-borderTone bg-panel p-4">
        <h2 className="mb-2 text-sm font-semibold text-textPrimary">What Is Trained vs. Rule-Based vs. LLM</h2>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-borderTone text-textSecondary">
            <tr>
              <th className="py-2 pr-3">Component</th>
              <th className="py-2 pr-3">Mechanism</th>
              <th className="py-2">Verification &amp; Constraint</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borderTone text-textPrimary">
            <tr>
              <td className="py-2 pr-3 font-semibold text-indigoMl-ink">Risk Score &amp; Variants (M-struct / M-counts / M-full)</td>
              <td className="py-2 pr-3">Trained ML (L2-LR, XGBoost, 3-seed PyTorch MLP+L2)</td>
              <td className="py-2">Temporal split, k=200 Gower imputation intervals, OOD kNN check</td>
            </tr>
            <tr>
              <td className="py-2 pr-3 font-semibold text-orangeAccent-ink">Severity &amp; Monsoon Models</td>
              <td className="py-2 pr-3">Trained on crash &amp; wet-season covariates</td>
              <td className="py-2">Unstated severity conditions empirically marginalised over matching crashes</td>
            </tr>
            <tr>
              <td className="py-2 pr-3 font-semibold text-blueGeom-ink">Safe Speed, Decel Ladder, Stud Plan</td>
              <td className="py-2 pr-3">Deterministic Physics / IRC Equations</td>
              <td className="py-2">Locked if required inputs (speed limit, curve radius, length) are unstated</td>
            </tr>
            <tr>
              <td className="py-2 pr-3 font-semibold text-magentaSurface-ink">Pothole Bridge &amp; Surface Selection</td>
              <td className="py-2 pr-3">Rule Engine (config/defect_rules.yaml, surfaces.yaml)</td>
              <td className="py-2">Rule-derived condition bridges defects cleanly; never alters trained ML columns</td>
            </tr>
            <tr>
              <td className="py-2 pr-3 font-semibold text-gold-ink">LLM Extractor &amp; Narrator (Groq)</td>
              <td className="py-2 pr-3">NLP Text ↔ JSON + Prose Phrasing</td>
              <td className="py-2">Quote-verified extraction; number-verified narration with template fallback</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Color & Provenance Legend */}
      <div className="rounded-xl border border-borderTone bg-panel p-4">
        <h2 className="mb-3 text-sm font-semibold text-textPrimary">Part 3 Colour System &amp; Provenance Legend</h2>
        <ColorLegend />
      </div>

      {/* LLM Governance Hierarchy */}
      {assumptions?.llm_status && (
        <div className="space-y-2 rounded-xl border border-gold-line bg-panel p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-textPrimary">
              LLM Governance Hierarchy (Rules Decide, Groq Phrases, Validator Gates)
            </h2>
            <TagChip tag="Assumed" />
          </div>
          <div className="flex flex-wrap gap-3 text-textSecondary">
            <span>Provider: <strong className="uppercase text-gold-ink">{assumptions.llm_status.provider}</strong></span>
            <span>·</span>
            <span>Model: <strong className="text-textPrimary">{assumptions.llm_status.model_name}</strong></span>
            <span>·</span>
            <span>
              API Key (<code>{assumptions.llm_status.api_key_env}</code>):{' '}
              <strong className={assumptions.llm_status.key_configured ? 'text-tealSafe-ink' : 'text-textMuted'}>
                {assumptions.llm_status.key_configured ? 'Configured' : 'Not set (template fallback)'}
              </strong>
            </span>
          </div>
          <ol className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2 lg:grid-cols-4">
            {assumptions.llm_status.hierarchy.map((step, i) => (
              <li key={i} className="rounded-lg bg-panelRaised p-2.5 text-textPrimary">{step}</li>
            ))}
          </ol>
        </div>
      )}

      {/* Full Config Assumptions Table */}
      {assumptions && (
        <div className="overflow-x-auto rounded-xl border border-borderTone bg-panel p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-textPrimary">
              Treatment Catalogue &amp; Cost Sources (<code>config/fixes.yaml</code> / <code>config/sor_costs.csv</code>)
            </h2>
            <TagChip tag="Assumed" />
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-borderTone text-textSecondary">
              <tr>
                <th className="py-2 pr-3">Fix</th>
                <th className="py-2 pr-3">Unit</th>
                <th className="py-2 pr-3">Unit Cost (₹)</th>
                <th className="py-2 pr-3">Assumed Reduction</th>
                <th className="py-2 pr-3">Source Type</th>
                <th className="py-2">Evidence / Citation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderTone">
              {assumptions.fixes.map((f) => (
                <tr key={f.id}>
                  <td className="py-2 pr-3 font-semibold text-textPrimary">{f.name}</td>
                  <td className="py-2 pr-3 text-textSecondary">{f.unit}</td>
                  <td className="py-2 pr-3 font-semibold text-gold-ink">₹{Number(f.unit_cost_inr).toLocaleString('en-IN')}</td>
                  <td className="py-2 pr-3">-{Math.round(f.crash_reduction_pct * 100)}%</td>
                  <td className="py-2 pr-3 text-textSecondary">{f.source_type || 'assumed'}</td>
                  <td className="py-2 text-textSecondary">{f.citation || f.evidence_note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
