import React, { useState } from 'react';
import { HelpCircle, X } from 'lucide-react';

export function WhyButton({ title = 'How this works', children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-full border border-borderStrong bg-panel px-2.5 py-1 text-xs text-textSecondary hover:border-gold-line hover:text-gold-ink"
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
        Why?
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={title}
          className="absolute right-0 z-30 mt-2 w-80 rounded-xl border border-borderStrong bg-panelRaised p-3.5 text-xs text-textPrimary shadow-2xl"
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-semibold text-gold-ink">{title}</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close explanation"
              className="rounded p-0.5 text-textMuted hover:text-textPrimary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-1.5 leading-relaxed text-textSecondary">{children}</div>
        </div>
      )}
    </div>
  );
}
