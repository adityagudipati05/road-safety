import React from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';

export function NeedMissingNotice({ missing = [], inline = false, title = null }) {
  const list = Array.isArray(missing) && missing.length > 0
    ? missing.map((m) => m.replace(/_/g, ' ')).join(', ')
    : 'road description';

  if (inline) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-borderTone bg-panelInset px-4 py-3 text-xs">
        <div className="flex items-center gap-2 text-textSecondary">
          <Lock className="h-3.5 w-3.5 shrink-0 text-amberAccent-ink" aria-hidden="true" />
          <span>
            <strong className="text-textPrimary">{title ? `${title} locked — ` : ''}Needs:</strong> {list}
          </span>
        </div>
        <span className="rounded-full border border-amberAccent-line bg-amberAccent-soft px-2 py-0.5 text-[11px] font-medium text-amberAccent-ink">
          Awaiting input
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-borderTone bg-panel p-6 text-sm">
      <div className="flex items-center gap-2 font-semibold text-textPrimary">
        <Lock className="h-4 w-4 text-amberAccent-ink" aria-hidden="true" />
        <span>Need: {list}</span>
      </div>
      <p className="mt-1.5 text-xs text-textSecondary">
        Describe a road stretch with the required details in the Assess &amp; Plan tab to unlock this view.
      </p>
      <div className="mt-3">
        <Link
          to="/"
          className="inline-flex items-center rounded-lg border border-gold-line bg-gold-soft px-3 py-1.5 text-xs font-semibold text-gold-ink hover:opacity-90"
        >
          Back to Assess &amp; Plan
        </Link>
      </div>
    </div>
  );
}
