import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { TagChip } from '../components/TagChip.jsx';

export function AssumptionsDrawer({ spec }) {
  const [open, setOpen] = useState(false);
  if (!spec) return null;
  const unknowns = spec.unknowns || [];
  const assumptions = spec.assumptions_used || [];

  return (
    <div data-testid="sim-F28-assumptions" className="space-y-2 rounded-xl border border-borderTone bg-panel p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-textPrimary">Provenance &amp; Assumptions Used</span>
          <TagChip tag="Assumed" />
          <span className="text-textSecondary">{spec.world?.layout_note}</span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1 font-medium text-textPrimary hover:border-gold-line"
        >
          {open ? 'Hide assumptions' : `Assumptions used (${assumptions.length})`}
        </button>
      </div>

      {unknowns.length > 0 && (
        <div className="rounded-lg border border-amberAccent-line bg-amberAccent-soft px-3 py-2 text-[11px] text-amberAccent-ink">
          <strong>Not stated / Unknown in this case:</strong> {unknowns.join(', ')}.{' '}
          <Link to="/" className="font-semibold underline">Update on Assess</Link>
        </div>
      )}

      {open && (
        <div className="grid grid-cols-1 gap-2 border-t border-borderTone pt-2 sm:grid-cols-2 lg:grid-cols-4">
          {assumptions.map((a, i) => (
            <div key={i} className="rounded-lg border border-borderTone bg-panelInset p-2">
              <div className="text-[11px] text-textSecondary">{a.name}</div>
              <div className="font-semibold text-textPrimary">{String(a.value)}</div>
              <div className="text-[10px] text-gold-ink">{a.source_type}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
