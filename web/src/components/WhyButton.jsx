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
        className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-[#151515] px-2.5 py-1 text-xs text-zinc-300 hover:border-[#E8B923] hover:text-[#E8B923]"
      >
        <HelpCircle className="h-3.5 w-3.5" />
        Why?
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={title}
          className="absolute right-0 z-30 mt-2 w-80 rounded-xl border border-zinc-700 bg-[#1A1A1D] p-3.5 text-xs text-zinc-200 shadow-2xl"
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-semibold text-[#E8B923]">{title}</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close explanation"
              className="rounded p-0.5 text-zinc-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-1.5 leading-relaxed text-zinc-300">{children}</div>
        </div>
      )}
    </div>
  );
}
