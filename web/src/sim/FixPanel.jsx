import React from 'react';
import { Link } from 'react-router-dom';
import { Check, Download, Lock } from 'lucide-react';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';

export function FixPanel({ spec, proposedFixes, onToggleFix }) {
  if (!spec) return null;
  const installed = spec.furniture?.installed || [];
  const proposed = spec.furniture?.proposed || [];
  const wi = spec.whatif || {};
  const wo = spec.work_order_feed || {};
  const budgetCap = spec.budget?.budget_inr;

  const selectedList = proposed.filter((p) => proposedFixes.includes(p.id));
  const selectedCost = selectedList.reduce((acc, p) => acc + (p.cost_inr || 0), 0);
  const selectedAvoided = selectedList.reduce((acc, p) => acc + Number(p.expected_fs_avoided_yr || 0), 0);

  return (
    <div data-testid="sim-F24-compare" className="space-y-3 rounded-xl border border-borderTone bg-panel p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-sm font-bold text-textPrimary">Current vs Proposed Fixes</span>
          <p className="text-[11px] text-textSecondary">Toggle proposed treatments to update scene physics, cost ticker &amp; Estimated risk.</p>
        </div>
        <div data-testid="sim-F14-furniture" className="flex flex-wrap items-center gap-2">
          <TagChip tag="Assumed" />
          <span className="font-bold text-gold-ink">Selected Cost: {formatINR(selectedCost)}</span>
          <span className="font-semibold text-tealSafe-ink">-{selectedAvoided.toFixed(2)} FS/yr</span>
        </div>
      </div>

      {/* What-If Before -> After delta */}
      {wi.after_config_authoritative && (
        <div className="grid grid-cols-3 gap-2 rounded-lg border border-violetSim-line bg-violetSim-soft p-2.5 text-[11px]">
          <div>
            <div className="text-textSecondary">Before Risk</div>
            <div className="font-bold text-textPrimary">{Math.round(Number(wi.before?.risk_prob || 0) * 1000) / 10}%</div>
          </div>
          <div>
            <div className="text-textSecondary">After Config (Estimated)</div>
            <div className="font-bold text-violetSim-ink">{Math.round(Number(wi.after_config_authoritative?.risk_prob || 0) * 1000) / 10}%</div>
          </div>
          <div>
            <div className="text-textSecondary">Model Re-Score</div>
            <div className="font-bold text-textPrimary">{Math.round(Number(wi.after_model_rescore?.risk_prob || 0) * 1000) / 10}%</div>
          </div>
        </div>
      )}

      {/* Installed (locked on) + Toggleable proposed tiles */}
      <div className="flex flex-wrap gap-1.5">
        {installed.map((inst) => (
          <span
            key={inst}
            className="inline-flex items-center gap-1 rounded-lg border border-tealSafe-line bg-tealSafe-soft px-2.5 py-1 text-[11px] font-semibold text-tealSafe-ink"
          >
            <Lock className="h-3 w-3" aria-hidden="true" /> {inst.replace(/^has_/, '').replace(/_/g, ' ')} (Installed)
          </span>
        ))}
        {proposed.map((fx) => {
          const active = proposedFixes.includes(fx.id);
          return (
            <button
              key={fx.id}
              type="button"
              onClick={() => onToggleFix(fx.id)}
              aria-pressed={active}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                active ? 'border-gold bg-gold font-semibold text-bg' : 'border-borderStrong bg-panelInset text-textPrimary hover:border-gold-line'
              }`}
            >
              {active && <Check className="h-3 w-3" aria-hidden="true" />}
              <span>{fx.name}</span>
              <span className={active ? 'text-bg' : 'text-gold-ink'}>{formatINR(fx.cost_inr)}</span>
            </button>
          );
        })}
      </div>

      {/* Budget cap bar (F25) */}
      {budgetCap != null && (
        <div data-testid="sim-F25-budget" className="rounded-lg border border-borderTone bg-panelInset p-2 text-[11px]">
          <div className="flex justify-between">
            <span className="text-textSecondary">Stated Budget: {formatINR(budgetCap)}</span>
            <span className={selectedCost > budgetCap ? 'font-bold text-redDanger-ink' : 'font-semibold text-tealSafe-ink'}>
              {selectedCost <= budgetCap ? `Remaining ${formatINR(budgetCap - selectedCost)}` : `Over budget by ${formatINR(selectedCost - budgetCap)}`}
            </span>
          </div>
        </div>
      )}

      {/* Work-Order Feed (F26) */}
      <div data-testid="sim-F26-workorder" className="flex flex-wrap items-center justify-between gap-2 border-t border-borderTone pt-2 text-[11px] text-textSecondary">
        <span>
          Work order feed: {wo.sign_plates ?? 0} sign plates &middot; {wo.rumble_sets ?? 0} rumble sets &middot; {wo.studs ?? 0} studs &middot; {wo.chevrons ?? 0} chevrons &middot; {wo.patching_m2 ?? 0} m&sup2; patching
        </span>
        <div className="flex items-center gap-2">
          <Link to="/fixes" className="text-gold-ink underline">Open Fixes Tab</Link>
          <a
            href={`/api/case/${encodeURIComponent(spec.case_id)}/work_order?format=html`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded border border-borderStrong px-2 py-0.5 text-textPrimary hover:border-gold-line"
          >
            <Download className="h-3 w-3" aria-hidden="true" /> Work Order
          </a>
        </div>
      </div>
    </div>
  );
}
