import React, { useEffect } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { TagChip } from './TagChip.jsx';

export function Card({ children, className = '', highlight = false, ...rest }) {
  return (
    <div
      className={`rounded-2xl border p-4 ${
        highlight ? 'border-gold-line bg-panel' : 'border-borderTone bg-panel'
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export function SectionHeader({ number, title, subtitle = null, right = null, badge = null }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-borderTone pb-3">
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          {number != null && (
            <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-md border border-gold-line bg-gold-soft px-1.5 text-caption font-bold text-gold-ink">
              {number}
            </span>
          )}
          <h2 className="text-title font-bold text-textPrimary">{title}</h2>
          {badge}
        </div>
        {subtitle && <p className="text-caption text-textSecondary">{subtitle}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

const TONE_MAP = {
  neutral: 'border-borderTone bg-panelInset text-textPrimary',
  gold: 'border-gold-line bg-panelInset text-gold-ink',
  teal: 'border-tealSafe-line bg-tealSafe-soft text-tealSafe-ink',
  red: 'border-redDanger-line bg-redDanger-soft text-redDanger-ink',
};

export function KpiTile({ label, value, sub = null, tag = null, tone = 'neutral', testId = null, extra = null }) {
  const boxCls = TONE_MAP[tone] || TONE_MAP.neutral;
  const valCls =
    tone === 'red'
      ? 'text-redDanger-ink'
      : tone === 'teal'
      ? 'text-tealSafe-ink'
      : tone === 'gold'
      ? 'text-gold-ink'
      : 'text-textPrimary';

  return (
    <div className={`flex flex-col justify-between rounded-xl border p-3.5 sm:p-4 ${boxCls}`}>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-caption font-medium text-textSecondary">{label}</span>
        {tag && <TagChip tag={tag} />}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-2">
        <span data-testid={testId || undefined} className={`num-tabular text-2xl font-bold leading-tight ${valCls}`}>
          {value}
        </span>
        {extra}
      </div>
      {sub && <div className="mt-1.5 text-caption text-textSecondary">{sub}</div>}
    </div>
  );
}

export function Disclosure({ title, summaryRight = null, defaultOpen = false, children, className = '' }) {
  return (
    <details
      open={defaultOpen || undefined}
      className={`group rounded-xl border border-borderTone bg-panelInset ${className}`}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-caption font-semibold text-textSecondary hover:text-textPrimary">
        <span className="inline-flex items-center gap-1.5">
          <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
          <span>{title}</span>
        </span>
        {summaryRight && <span className="text-textMuted">{summaryRight}</span>}
      </summary>
      <div className="border-t border-borderTone p-4 text-body">{children}</div>
    </details>
  );
}

export function Drawer({ open, onClose, title, subtitle = null, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="fixed inset-0 bg-bg/75 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 flex h-full w-full flex-col border-l border-borderStrong bg-panel md:w-[460px] md:max-w-[92vw]">
        <div className="flex items-start justify-between gap-3 border-b border-borderTone px-4 py-3">
          <div>
            <h2 className="text-title font-bold text-textPrimary">{title}</h2>
            {subtitle && <p className="text-caption text-textSecondary">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="rounded-lg border border-borderStrong bg-panelInset p-1.5 text-textSecondary hover:border-gold-line hover:text-textPrimary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-4">{children}</div>
      </aside>
    </div>
  );
}
