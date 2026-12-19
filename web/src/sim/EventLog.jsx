import React, { useState } from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function EventLog({ events = [], onSeek }) {
  const [filter, setFilter] = useState('ALL');
  const types = ['ALL', ...Array.from(new Set(events.map((e) => e.type)))];
  const visible = filter === 'ALL' ? events : events.filter((e) => e.type === filter);

  return (
    <div data-testid="sim-F06-defects" className="space-y-2.5 rounded-xl border border-borderTone bg-panel p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-sm font-bold text-textPrimary">Simulation Event Log ({visible.length})</span>
          <span className="ml-2 text-[11px] text-textMuted">Click an event to seek camera &amp; scrubber (defects placed Illustratively)</span>
        </div>
        <select
          aria-label="Filter simulation events"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="rounded-lg border border-borderStrong bg-panelInset px-2 py-1 text-textPrimary"
        >
          {types.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>

      <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
        {visible.length === 0 ? (
          <div className="text-textSecondary">No hazard events recorded under these conditions.</div>
        ) : (
          visible.slice(0, 60).map((ev, i) => (
            <button
              key={`${ev.type}-${ev.s_m}-${i}`}
              type="button"
              onClick={() => onSeek(Math.max(0, Math.round(ev.s_m) - 20))}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-borderTone bg-panelInset px-2.5 py-1.5 text-left hover:border-gold-line"
            >
              <div>
                <span className={`font-semibold ${ev.severity === 'danger' ? 'text-redDanger-ink' : 'text-amberAccent-ink'}`}>
                  [{ev.type}]
                </span>{' '}
                <span className="text-textPrimary">{ev.message}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-textSecondary">
                <span>{ev.t_s}s &middot; {Math.round(ev.s_m)} m</span>
                <TagChip tag={ev.tag || 'Calculated'} />
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
