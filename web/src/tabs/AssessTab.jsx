import React, { useMemo, useState } from 'react';
import { SlidersHorizontal, Send, Sparkles } from 'lucide-react';
import { useCaseContext } from '../context/CaseContext.jsx';
import { Card, Disclosure, Drawer, KpiTile, SectionHeader } from '../components/ui.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { EXAMPLE_PROMPTS } from '../data/examplePrompts.js';
import { useChat } from '../hooks/useChat.js';
import { formatINR, riskBand } from '../utils/format.js';

function bandLabel(score) {
  const b = riskBand(score).band;
  return b === 'very_high' ? 'critical' : b;
}

function buildWhySentence(result) {
  const summary = result?.shap_explanation?.summary_text || result?.twin?.reasons?.reason_text;
  if (summary && summary.trim()) return summary.trim();
  const top = (result?.shap_explanation?.top_features || result?.twin?.reasons?.top_positive || [])
    .filter((f) => Number(f.points ?? f.shap_pts ?? 0) > 0)
    .slice(0, 3);
  if (top.length === 0) {
    return 'Risk estimate reflects the combined road geometry, lighting, traffic, and crash-history factors from the trained model.';
  }
  const parts = top.map((f) => {
    const pts = Math.round(Number(f.points ?? f.shap_pts ?? 0));
    return `${f.label || f.feature} (+${pts} pts)`;
  });
  return `Driven mainly by ${parts.join(', ')}.`;
}

function buildSummaryChips(activeCase) {
  const f = activeCase?.fields || {};
  const val = (k) => f[k]?.value;
  const chips = [];
  if (val('road_class')) chips.push(String(val('road_class')).toUpperCase());
  if (val('length_km') != null) chips.push(`${val('length_km')} km`);
  if (val('lane_config')) chips.push(String(val('lane_config')).replace(/_/g, ' '));
  if (val('min_curve_radius_m') != null) chips.push(`bend R${Math.round(Number(val('min_curve_radius_m')))} m`);
  else if (val('is_curve') === 0) chips.push('straight');
  if (val('posted_speed_limit_kmh') != null) chips.push(`limit ${val('posted_speed_limit_kmh')} km/h`);
  if (val('street_lit') === 0) chips.push('unlit');
  else if (val('street_lit') === 1) chips.push('street lit');
  if (val('village_crossing') === 1) chips.push('village');
  if (val('crashes_total') != null) chips.push(`${val('crashes_total')} crash(es)`);
  return chips.slice(0, 7);
}

export function AssessTab() {
  const {
    health,
    activeCase,
    activeResult,
    messages,
    nextQuestions,
    warnings,
    draftPrompt,
    setDraftPrompt,
  } = useCaseContext();

  const { sendMessage, sending, error: chatError } = useChat();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!draftPrompt.trim() || sending) return;
    const text = draftPrompt;
    setDraftPrompt('');
    await sendMessage(text);
  };

  const handleMarkUnknown = async (fieldName) => {
    await sendMessage(`don't know ${fieldName.replace(/_/g, ' ')}`, { useLlm: false });
  };

  const twin = activeResult?.twin;
  const risk = twin?.risk;
  const scored = Boolean(activeResult?.scored && risk);
  const unc = activeResult?.uncertainty || risk?.uncertainty;
  const conf = activeResult?.confidence || risk?.confidence;
  const ood = activeResult?.ood || risk?.ood;
  const sev = activeResult?.severity;
  const monsoon = twin?.monsoon || risk;
  const missingArtifact = health && health.loaded === false;
  const bandKey = risk ? bandLabel(risk.risk_score) : null;
  const bandInfo = risk ? riskBand(risk.risk_score) : null;
  const defectFlags = twin?.defects?.flags || [];

  const summaryChips = useMemo(() => buildSummaryChips(activeCase), [activeCase]);

  const extractedList = useMemo(() => {
    const entries = Object.entries(activeCase?.fields || {});
    return entries.filter(([, meta]) => meta && meta.value !== null && meta.value !== undefined && meta.value !== '');
  }, [activeCase]);

  const bundleSummary = useMemo(() => {
    const rec = twin?.fixes?.recommended_fixes || [];
    const totalCost = rec.reduce((acc, fx) => acc + Number(fx.cost_inr || 0), 0);
    const totalAvoided = rec.reduce((acc, fx) => acc + Number(fx.expected_fs_avoided_yr || 0), 0);
    return { count: rec.length, totalCost, totalAvoided };
  }, [twin]);

  const ssRoot = twin?.safe_speed || {};
  const ss = ssRoot.dry_car || ssRoot.monsoon_car || ssRoot;
  const rawSafeSpeed =
    ss.curve_safe_speed_kmh ??
    ss.recommended_safe_speed_kmh ??
    ss.straight_safe_speed_kmh ??
    null;
  const curveSafe = rawSafeSpeed != null ? Math.round(Number(rawSafeSpeed)) : null;
  const postedLimit =
    ss.posted_speed_limit_kmh ??
    twin?.road?.posted_speed_limit_kmh ??
    activeCase?.fields?.posted_speed_limit_kmh?.value ??
    null;
  const exceedance =
    ss.exceedance_kmh ??
    (curveSafe != null && postedLimit != null ? Math.round(Number(postedLimit) - curveSafe) : 0);
  const limitViolation = Boolean(ss.safe_speed_violation) || (curveSafe != null && postedLimit != null && exceedance > 0);

  const chatForm = (
    <div className="space-y-4">
      {warnings.length > 0 && (
        <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-3 text-caption text-redDanger-ink">
          {warnings.map((w, i) => (
            <div key={i}>&bull; {w}</div>
          ))}
        </div>
      )}

      {messages.length > 0 && (
        <div
          role="log"
          aria-live="polite"
          className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-borderTone bg-panelInset p-3"
        >
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-lg px-3 py-2 text-caption ${
                m.role === 'user'
                  ? 'ml-4 border border-gold-line bg-gold-soft text-textPrimary'
                  : 'mr-4 border border-borderStrong bg-panelRaised text-textPrimary'
              }`}
            >
              <span className="font-semibold text-gold-ink">{m.role === 'user' ? 'You: ' : 'Twin: '}</span>
              <span className="whitespace-pre-wrap">{String(m.text || '').replace(/\*\*/g, '')}</span>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-2.5">
        <label htmlFor="road-chat-input" className="sr-only">Describe road stretch</label>
        <textarea
          id="road-chat-input"
          rows={3}
          value={draftPrompt}
          onChange={(e) => setDraftPrompt(e.target.value)}
          placeholder="Describe road class, length, lane width, curve radius, speed limit, lighting, potholes, or crashes..."
          className="w-full resize-none rounded-xl border border-borderStrong bg-panelInset px-3 py-2.5 text-body text-textPrimary placeholder:text-textMuted"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              handleSubmit(e);
            }
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-caption text-textMuted">English, Hindi or Telugu &middot; Enter to score</span>
          <button
            type="submit"
            disabled={sending || !draftPrompt.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2 text-body font-semibold text-bg disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{sending ? 'Scoring...' : 'Assess'}</span>
          </button>
        </div>
      </form>
      {chatError && <div className="text-caption text-redDanger-ink">{chatError}</div>}

      {/* Compact Example Prompts (click fills input only) */}
      <div className="space-y-2 border-t border-borderTone pt-3">
        <div className="text-caption font-semibold text-textSecondary">Example descriptions (click fills input)</div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => setDraftPrompt(ex.text)}
              className="rounded-lg border border-borderTone bg-panelInset px-2.5 py-1.5 text-left text-caption text-textSecondary hover:border-gold-line hover:text-textPrimary"
            >
              {ex.label}
            </button>
          ))}
        </div>
      </div>

      {/* Next questions inside Drawer when scored */}
      {scored && nextQuestions.length > 0 && (
        <div className="space-y-2 border-t border-borderTone pt-3">
          <div className="text-caption font-semibold text-gold-ink">
            Next questions (top inputs changing the estimate)
          </div>
          <div className="space-y-2">
            {nextQuestions.slice(0, 3).map((q) => (
              <div key={q.field} className="rounded-lg border border-borderTone bg-panelInset p-2.5 text-caption text-textPrimary">
                <div>{q.question}</div>
                <div className="mt-1.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDraftPrompt(`${q.field.replace(/_/g, ' ')}: `)}
                    className="rounded border border-gold-line bg-panel px-2 py-0.5 text-caption font-semibold text-gold-ink hover:bg-panelRaised"
                  >
                    Answer
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMarkUnknown(q.field)}
                    className="rounded border border-borderStrong bg-panel px-2 py-0.5 text-caption text-textMuted hover:text-textPrimary"
                  >
                    Don&apos;t know
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Extracted fields editor */}
      {scored && extractedList.length > 0 && (
        <div className="space-y-2 border-t border-borderTone pt-3">
          <div className="text-caption font-semibold text-textSecondary">
            Extracted fields ({extractedList.length}) &mdash; click to update
          </div>
          <div className="flex flex-wrap gap-1.5">
            {extractedList.map(([key, meta]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDraftPrompt(`${key.replace(/_/g, ' ')}: ${meta.value}`)}
                className="inline-flex items-center gap-1 rounded-lg border border-borderTone bg-panelInset px-2 py-1 text-caption text-textPrimary hover:border-gold-line"
              >
                <span className="text-textMuted">{key.replace(/_/g, ' ')}:</span>
                <span className="font-semibold">{String(meta.value)}</span>
                <TagChip tag={meta.tag || 'Stated'} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  // ── EMPTY STATE: One centered "Describe your road" box, nothing else competing ──
  if (!scored) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        {missingArtifact && (
          <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-3 text-caption text-redDanger-ink">
            Trained model artifacts are not loaded on the backend. Run <code>make train-simulated</code> before scoring.
          </div>
        )}
        <Card highlight className="space-y-4 p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-line bg-gold-soft text-gold-ink">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-title font-bold text-textPrimary">1. Describe your road</h1>
              <p className="text-body text-textSecondary">
                Enter road class, length, curve radius, speed limit, lighting, surface defects, or recent crashes to get fatal + serious risk, ranked fixes, and budget action plan.
              </p>
            </div>
          </div>
          {chatForm}
        </Card>
      </div>
    );
  }

  // ── SCORED STATE: Answer-First Layout ──
  const topDrivers = (activeResult?.shap_explanation?.top_features || twin?.reasons?.top_positive || []).slice(0, 6);
  const comparables = twin?.reasons?.comparables || [];

  return (
    <div className="space-y-6">
      {missingArtifact && (
        <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-3 text-caption text-redDanger-ink">
          Trained model artifacts are not loaded on the backend.
        </div>
      )}

      {/* Section 1: Compact Road Summary Bar (intake collapses here after scoring) */}
      <section id="sec-describe" aria-label="Road summary" className="scroll-mt-20">
        <Card className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-md border border-gold-line bg-gold-soft px-1.5 text-caption font-bold text-gold-ink">
              1
            </span>
            <span className="text-body font-bold text-textPrimary">Describe</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {summaryChips.map((chip) => (
                <span
                  key={chip}
                  className="rounded-md border border-borderTone bg-panelInset px-2 py-0.5 text-caption font-medium text-textPrimary"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {nextQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1 text-caption font-medium text-gold-ink hover:border-gold-line"
              >
                {nextQuestions.slice(0, 3).length} follow-up question(s)
              </button>
            )}
            <button
              type="button"
              data-testid="edit-road-drawer-btn"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gold-line bg-panelInset px-3 py-1.5 text-caption font-semibold text-gold-ink hover:bg-panelRaised"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit road &amp; chat</span>
            </button>
          </div>
        </Card>
      </section>

      {/* Section 2: Risk — First Fixation Full-Width Verdict Row */}
      <section id="sec-risk" aria-label="Risk verdict" className="scroll-mt-20">
        <Card highlight className="space-y-4">
          <SectionHeader
            number={2}
            title="Risk"
            subtitle="Next-year fatal or serious crash risk and what the recommended low-cost fixes do"
          />

          {/* 4 Equal KPI Tiles: 2x2 on <md, 4 across on lg */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiTile
              label="Risk score"
              testId="fs-risk-pct"
              value={`${(Number(risk.risk_prob || 0) * 100).toFixed(1)}%`}
              tag="Model"
              tone={bandKey === 'critical' || bandKey === 'high' ? 'red' : bandKey === 'moderate' ? 'gold' : 'teal'}
              extra={
                <span
                  data-testid="fs-risk-band"
                  className={`rounded-full border px-2 py-0.5 text-caption font-semibold uppercase ${bandInfo.softClass}`}
                >
                  {bandKey}
                </span>
              }
              sub={`Score ${risk.risk_score}/100 · ${conf?.label || 'Medium'} conf${
                unc?.p10 != null && unc?.p90 != null
                  ? ` · p10–p90 ${(Number(unc.p10) * 100).toFixed(1)}–${(Number(unc.p90) * 100).toFixed(1)}%`
                  : ''
              }`}
            />

            <KpiTile
              label="Safe speed vs limit"
              value={curveSafe != null ? `${curveSafe} km/h` : '-- km/h'}
              tag="Calculated"
              tone={limitViolation ? 'red' : curveSafe != null ? 'teal' : 'neutral'}
              sub={
                postedLimit != null
                  ? `Posted limit ${postedLimit} km/h${limitViolation ? ` (+${exceedance} over)` : ' (within limit)'}`
                  : 'Posted limit not stated'
              }
            />

            <KpiTile
              label="Suggested fix bundle cost"
              value={bundleSummary.count > 0 ? formatINR(bundleSummary.totalCost) : '₹0'}
              tag="Assumed"
              tone="gold"
              sub={`${bundleSummary.count} recommended fix(es) from config/fixes.yaml`}
            />

            <KpiTile
              label="Estimated crashes avoided"
              value={bundleSummary.count > 0 ? `-${bundleSummary.totalAvoided.toFixed(2)} FS/yr` : '0.00 FS/yr'}
              tag="Assumed"
              tone="teal"
              sub="Additive effect-size estimate across recommended fixes"
            />
          </div>

          {/* One-sentence Why */}
          <div className="rounded-xl border border-borderTone bg-panelInset px-4 py-3 text-body text-textPrimary">
            <span className="font-semibold text-gold-ink">Why: </span>
            <span data-testid="shap-why-sentence">{buildWhySentence(activeResult)}</span>
          </div>

          {/* Technical details closed by default */}
          <Disclosure title="Details: model route, SHAP drivers, comparables & provenance" defaultOpen={false}>
            <div className="space-y-4 text-caption">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-borderTone bg-panel p-2.5">
                  <div className="text-textMuted">Model route</div>
                  <div data-testid="model-route-badge" className="mt-0.5 font-semibold text-textPrimary">
                    M-{activeResult.variant_used}
                  </div>
                </div>
                <div className="rounded-lg border border-borderTone bg-panel p-2.5">
                  <div className="text-textMuted">Monsoon FS prob</div>
                  <div className="mt-0.5 font-semibold text-textPrimary">
                    {monsoon?.monsoon_prob_p50 != null
                      ? `${(Number(monsoon.monsoon_prob_p50) * 100).toFixed(1)}%`
                      : risk?.monsoon_prob != null
                      ? `${(Number(risk.monsoon_prob) * 100).toFixed(1)}%`
                      : '--'}
                  </div>
                </div>
                <div className="rounded-lg border border-borderTone bg-panel p-2.5">
                  <div className="text-textMuted">P(FS | crash)</div>
                  <div className="mt-0.5 font-semibold text-textPrimary">
                    {sev?.prob_fatal_or_serious != null
                      ? `${(Number(sev.prob_fatal_or_serious) * 100).toFixed(1)}%`
                      : '--'}
                  </div>
                </div>
                <div className="rounded-lg border border-borderTone bg-panel p-2.5">
                  <div className="text-textMuted">OOD &amp; defects</div>
                  <div className="mt-0.5 font-semibold text-textPrimary">
                    {ood?.is_ood ? 'OOD Flagged' : defectFlags.length > 0 ? `${defectFlags.length} defect flag(s)` : 'In-range'}
                  </div>
                </div>
              </div>

              {topDrivers.length > 0 && (
                <div>
                  <div className="mb-1.5 font-semibold text-textPrimary">Top SHAP drivers</div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {topDrivers.map((d, i) => {
                      const pts = Number(d.points ?? d.shap_pts ?? 0);
                      return (
                        <div key={i} className="flex items-center justify-between rounded-lg border border-borderTone bg-panel px-3 py-1.5">
                          <span className="text-textSecondary">{d.label || d.feature}</span>
                          <span className={pts > 0 ? 'font-semibold text-redDanger-ink' : 'font-semibold text-tealSafe-ink'}>
                            {pts > 0 ? '+' : ''}{pts.toFixed(1)} pts
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {comparables.length > 0 && (
                <div>
                  <div className="mb-1.5 font-semibold text-textPrimary">Nearest training stretches</div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    {comparables.slice(0, 3).map((c, idx) => (
                      <div key={idx} className="rounded-lg border border-borderTone bg-panel px-3 py-2 text-textSecondary">
                        <div className="font-semibold text-textPrimary">{c.stretch_id || `Match ${idx + 1}`}</div>
                        <div>FS/yr: {c.fatal_serious_crashes ?? '--'} &middot; Distance {c.distance ?? '--'}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Disclosure>
        </Card>
      </section>

      {/* Slide-out Drawer for Editing Road, Chat, Follow-ups, and Extracted Fields */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="1. Describe & Edit Road"
        subtitle="Update details in plain language or inspect extracted fields."
      >
        {chatForm}
      </Drawer>
    </div>
  );
}
