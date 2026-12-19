import React, { useState } from 'react';
import { MessageSquare, Printer } from 'lucide-react';
import { TagChip } from '../components/TagChip.jsx';

export function Scorecard({ spec, proposedFixes = [], onSendToChat, sendingChat }) {
  const [sentNote, setSentNote] = useState('');
  const sm = spec?.reference_run?.summary;
  const curSm = spec?.reference_current?.summary;
  const propSm = spec?.reference_proposed?.summary;
  if (!sm) return null;

  const activeNames = spec?.active_proposed_names || [];
  const hasSelectedFixes = proposedFixes.length > 0;
  const compareRows =
    curSm && propSm
      ? [
          {
            label: 'Time over safe speed',
            cur: curSm.pct_time_over_safe_speed,
            prop: propSm.pct_time_over_safe_speed,
            unit: '%',
            higherIsBetter: false,
          },
          {
            label: 'Max overspeed',
            cur: curSm.max_overspeed_kmh,
            prop: propSm.max_overspeed_kmh,
            unit: ' km/h',
            higherIsBetter: false,
          },
          {
            label: 'Hard brakes',
            cur: curSm.hard_brake_count,
            prop: propSm.hard_brake_count,
            unit: '',
            higherIsBetter: false,
          },
          {
            label: 'Min stopping margin',
            cur: curSm.min_stopping_margin_m,
            prop: propSm.min_stopping_margin_m,
            unit: ' m',
            higherIsBetter: true,
          },
          {
            label: 'Near misses',
            cur: curSm.near_miss_count,
            prop: propSm.near_miss_count,
            unit: '',
            higherIsBetter: false,
          },
          {
            label: 'Curve safe speed',
            cur: spec.curve_safe_speed_current,
            prop: spec.curve_safe_speed_proposed,
            unit: ' km/h',
            higherIsBetter: true,
          },
        ]
      : [];
  const anyDiff = compareRows.some((r) => r.cur != null && r.prop != null && Math.abs(Number(r.prop) - Number(r.cur)) > 1e-6);

  const handleExport = () => {
    const html = `<html><head><title>Simulation Run Scorecard</title></head><body style="font-family:sans-serif;padding:24px;">
      <h2>Simulation Run Report — ${spec.stretch_name}</h2>
      <p>Scenario: ${spec.scenario?.vehicle}, ${spec.scenario?.weather}, hour ${spec.scenario?.hour}:00 (${spec.scenario?.season})</p>
      <ul>
        <li>Distance: ${sm.distance_m} m</li>
        <li>Duration: ${sm.duration_s} s</li>
        <li>Time over safe speed: ${sm.pct_time_over_safe_speed}%</li>
        <li>Max overspeed: ${sm.max_overspeed_kmh} km/h</li>
        <li>Hard brakes: ${sm.hard_brake_count}</li>
        <li>Min stopping margin: ${sm.min_stopping_margin_m} m</li>
        <li>Near misses: ${sm.near_miss_count}</li>
      </ul>
      <p><em>Assumptions: effects and unit costs from config/fixes.yaml &amp; config/sim.yaml (Assumed placeholders).</em></p>
    </body></html>`;
    const w = window.open('', '_blank');
    if (w) {
      w.document.write(html);
      w.document.close();
    }
  };

  const handleChatSend = async () => {
    await onSendToChat();
    setSentNote('Summary posted to Assess chat.');
    setTimeout(() => setSentNote(''), 3000);
  };

  return (
    <div data-testid="sim-F27-scorecard" className="space-y-3 rounded-xl border border-borderTone bg-panel p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-textPrimary">Run Scorecard (Deterministic Integrator)</span>
          <TagChip tag="Calculated" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="sim-F29-chatlink"
            disabled={sendingChat}
            onClick={handleChatSend}
            className="inline-flex items-center gap-1 rounded-lg border border-gold-line bg-gold-soft px-2.5 py-1 font-semibold text-gold-ink hover:opacity-85 disabled:opacity-50"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{sendingChat ? 'Posting...' : 'Send run summary to chat'}</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1 rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1 text-textPrimary hover:border-gold-line"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export run</span>
          </button>
        </div>
      </div>

      {sentNote && <div className="font-semibold text-tealSafe-ink">{sentNote}</div>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {[
          ['Distance', `${sm.distance_m} m`],
          ['Duration', `${sm.duration_s} s`],
          ['Over safe speed', `${sm.pct_time_over_safe_speed}%`],
          ['Max overspeed', `${sm.max_overspeed_kmh} km/h`],
          ['Hard brakes', `${sm.hard_brake_count}`],
          ['Min stop margin', `${sm.min_stopping_margin_m} m`],
          ['Near misses', `${sm.near_miss_count}`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-borderTone bg-panelInset p-2">
            <div className="text-[10px] text-textSecondary">{k}</div>
            <div className="mt-0.5 text-sm font-bold text-textPrimary">{v}</div>
          </div>
        ))}
      </div>

      {compareRows.length > 0 && (
        <div className="space-y-2 border-t border-borderTone pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-textPrimary">
              Before vs After Reference Comparison (Current &rarr; Proposed)
            </span>
            <TagChip tag="Assumed" />
          </div>
          <div className="text-[11px] text-textSecondary">
            {hasSelectedFixes
              ? `Active fixes: ${activeNames.length ? activeNames.join(', ') : proposedFixes.join(', ')}`
              : 'No fixes selected'}
            {hasSelectedFixes && !anyDiff ? ' — No measurable physics difference under this scenario.' : ''}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {compareRows.map((row) => {
              const hasNums = row.cur != null && row.prop != null;
              const delta = hasNums ? Math.round((Number(row.prop) - Number(row.cur)) * 10) / 10 : 0;
              const improved = row.higherIsBetter ? delta > 0 : delta < 0;
              const worsened = row.higherIsBetter ? delta < 0 : delta > 0;
              const deltaClass = improved ? 'text-tealSafe-ink' : worsened ? 'text-redDanger-ink' : 'text-textMuted';
              return (
                <div key={row.label} className="rounded-lg border border-borderTone bg-panelInset p-2">
                  <div className="text-[10px] text-textSecondary">{row.label}</div>
                  <div className="mt-0.5 font-semibold text-textPrimary">
                    {hasNums ? `${row.cur}${row.unit} → ${row.prop}${row.unit}` : 'Straight / n/a'}
                  </div>
                  {hasNums && (
                    <div className={`text-[10px] font-bold ${deltaClass}`}>
                      {delta === 0 ? '0 change' : `${delta > 0 ? '+' : ''}${delta}${row.unit}`}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
