import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';

export function AboutTab() {
  const [assumptions, setAssumptions] = useState(null);

  useEffect(() => {
    api.getAssumptions().then(setAssumptions).catch(() => {});
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[#E6E8EB]">About, Methodology &amp; Assumptions Ledger</h1>
        <p className="text-xs text-[#9CA3AF]">Every engineering constant, cost, and treatment effect size is surfaced transparently below.</p>
      </div>

      {/* Tag Glossary */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-2">
        <h2 className="text-sm font-semibold text-[#E6E8EB]">Data Provenance Tag Glossary</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-lg bg-[#1A1A1D] p-3 space-y-1">
            <TagChip tag="Measured" />
            <p className="text-[#9CA3AF]">Observed directly from the stretch-year or crash CSV tables (synthetic in this PoC; iRAD/eDAR in deployment).</p>
          </div>
          <div className="rounded-lg bg-[#1A1A1D] p-3 space-y-1">
            <TagChip tag="Calculated" />
            <p className="text-[#9CA3AF]">Derived deterministically via physics formulas (V_safe, stopping distance) or calibrated ML outputs.</p>
          </div>
          <div className="rounded-lg bg-[#1A1A1D] p-3 space-y-1">
            <TagChip tag="Assumed" />
            <p className="text-[#9CA3AF]">Config/IRC placeholders (unit costs, treatment % reductions, wet f=0.10, 6 m curve stud spacing).</p>
          </div>
          <div className="rounded-lg bg-[#1A1A1D] p-3 space-y-1">
            <TagChip tag="Suggested" />
            <p className="text-[#9CA3AF]">Rule-engine or budget-optimizer proposal (fix packages, surface shortlist, speed-step ladder).</p>
          </div>
        </div>
      </div>

      {/* LLM Governance Hierarchy */}
      {assumptions?.llm_status && (
        <div className="rounded-xl border border-[#E8B923]/40 bg-[#151515] p-4 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#E6E8EB]">LLM Governance Hierarchy (Rules Decide, Groq Phrases, Validator Gates)</h2>
            <TagChip tag="Assumed" />
          </div>
          <div className="flex flex-wrap gap-3 text-zinc-300">
            <span>Provider: <strong className="text-[#E8B923] uppercase">{assumptions.llm_status.provider}</strong></span>
            <span>·</span>
            <span>Model: <strong className="text-[#E6E8EB]">{assumptions.llm_status.model_name}</strong></span>
            <span>·</span>
            <span>API Key (<code>{assumptions.llm_status.api_key_env}</code>): <strong className={assumptions.llm_status.key_configured ? 'text-emerald-400' : 'text-[#9CA3AF]'}>{assumptions.llm_status.key_configured ? 'Configured' : 'Not set (template fallback)'}</strong></span>
          </div>
          <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 pt-1">
            {assumptions.llm_status.hierarchy.map((step, i) => (
              <li key={i} className="rounded-lg bg-[#1A1A1D] p-2.5 text-zinc-300">{step}</li>
            ))}
          </ol>
        </div>
      )}

      {/* Full Config Assumptions Table */}
      {assumptions && (
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 overflow-x-auto">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6E8EB]">Treatment Catalogue &amp; Assumed Effect Sizes (<code>config/fixes.yaml</code>)</h2>
            <TagChip tag="Assumed" />
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 text-[#9CA3AF]">
              <tr>
                <th className="py-2 pr-3">Fix</th>
                <th className="py-2 pr-3">Unit</th>
                <th className="py-2 pr-3">Unit Cost (₹)</th>
                <th className="py-2 pr-3">Assumed Reduction</th>
                <th className="py-2 pr-3">Target</th>
                <th className="py-2">Evidence / Source Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {assumptions.fixes.map((f) => (
                <tr key={f.id}>
                  <td className="py-2 pr-3 font-semibold text-[#E6E8EB]">{f.name}</td>
                  <td className="py-2 pr-3 text-[#9CA3AF]">{f.unit}</td>
                  <td className="py-2 pr-3 font-semibold text-[#E8B923]">₹{Number(f.unit_cost_inr).toLocaleString('en-IN')}</td>
                  <td className="py-2 pr-3">-{Math.round(f.crash_reduction_pct * 100)}%</td>
                  <td className="py-2 pr-3 text-[#9CA3AF]">{f.targets}</td>
                  <td className="py-2 text-[#9CA3AF]">{f.evidence_note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Deployment Caveats */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 text-xs space-y-1.5 text-[#9CA3AF]">
        <h2 className="text-sm font-semibold text-[#E6E8EB]">Real-World Deployment Path (PWD / NHAI / iRAD)</h2>
        <p>• Replace <code>data_raw/</code> with state iRAD / eDAR stretch &amp; crash exports using <code>docs/COLUMN_MAPPING.md</code>.</p>
        <p>• Replace placeholder costs in <code>config/fixes.yaml</code> with local PWD Schedule of Rates (SOR) and supplier quotes.</p>
        <p>• Replace assumed crash reduction factors with IRC / MoRTH / iRAP published CMFs (Crash Modification Factors).</p>
      </div>
    </div>
  );
}
