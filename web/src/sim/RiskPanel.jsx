import React from 'react';
import { TagChip } from '../components/TagChip.jsx';

export function RiskPanel({ spec, onJumpSection }) {
  if (!spec) return null;
  const rk = spec.risk || {};
  const sev = spec.severity || {};
  const glare = spec.visibility?.glare_zones || [];
  const reasons = rk.reasons || [];

  return (
    <div className="space-y-3 rounded-xl border border-borderTone bg-panel p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-bold text-textPrimary">Risk &amp; Scenario Severity</span>
        <div className="flex items-center gap-1.5">
          <TagChip tag="Model" />
          <span className="rounded-full border border-indigoMl-line bg-indigoMl-soft px-2.5 py-0.5 font-semibold text-indigoMl-ink">
            FS Risk: {Math.round(Number(rk.risk_prob || 0) * 1000) / 10}% (Score {rk.score ?? '--'}/100, p10–p90 {rk.interval?.[0]}–{rk.interval?.[1]}%)
          </span>
        </div>
      </div>

      {/* SHAP Reason callouts with Jump-to-Hazard buttons */}
      {reasons.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {reasons.map((r, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onJumpSection(r.anchor_section)}
              className="rounded-lg border border-gold-line bg-gold-soft px-2.5 py-1 text-[11px] font-medium text-gold-ink hover:opacity-85"
            >
              {r.label} (+{r.pts} pts) &rarr; Jump
            </button>
          ))}
        </div>
      )}

      {/* Scenario Conditional Severity (F23) & Glare/Crest prescription (F15) */}
      <div data-testid="sim-F23-severity" className="rounded-lg border border-borderTone bg-panelInset p-2.5">
        <div className="font-semibold text-textPrimary">
          Scenario Severity P(Fatal/Serious | crash):{' '}
          <span className="text-orangeAccent-ink">
            {sev.prob_fatal_or_serious != null ? `${(Number(sev.prob_fatal_or_serious) * 100).toFixed(1)}%` : '--'}
          </span>{' '}
          <span className="text-textMuted">(n={sev.matched_n ?? '--'})</span>
        </div>
        {sev.marginalization_note && <div className="mt-0.5 text-[11px] text-textSecondary">{sev.marginalization_note}</div>}
      </div>

      {glare.length > 0 && (
        <div data-testid="sim-F15-glare" className="rounded-lg border border-amberAccent-line bg-amberAccent-soft p-2.5 text-[11px] text-amberAccent-ink">
          Blind-crest night glare zone active: recommended anti-glare screen, raised delineators &amp; staggered solar studs.
        </div>
      )}
    </div>
  );
}
