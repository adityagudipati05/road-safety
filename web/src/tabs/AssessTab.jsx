import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudRain, Gauge, Send, Sparkles } from 'lucide-react';
import { useCaseContext } from '../context/CaseContext.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { useChat } from '../hooks/useChat.js';
import { EXAMPLE_PROMPTS } from '../data/examplePrompts.js';
import { riskBand } from '../utils/format.js';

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

export function AssessTab() {
  const {
    health,
    registry,
    activeCaseId,
    activeCase,
    activeResult,
    messages,
    nextQuestions,
    warnings,
    draftPrompt,
    setDraftPrompt,
    patchCaseField,
  } = useCaseContext();

  const { sendMessage, sending, error: chatError } = useChat();
  const [editingField, setEditingField] = useState(null);
  const [editValue, setEditValue] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!draftPrompt.trim() || sending) return;
    const text = draftPrompt;
    setDraftPrompt('');
    await sendMessage(text);
  };

  const handleChipSave = async (fieldName) => {
    if (!activeCaseId) return;
    const meta = (registry?.fields || []).find((f) => f.name === fieldName);
    let parsed = editValue;
    if (meta && ['float', 'int', 'binary'].includes(meta.type) && editValue !== '') {
      parsed = Number(editValue);
    }
    await patchCaseField({ [fieldName]: editValue === '' ? null : parsed });
    setEditingField(null);
  };

  const handleMarkUnknown = async (fieldName) => {
    await sendMessage(`don't know ${fieldName.replace(/_/g, ' ')}`, { useLlm: false });
  };

  const twin = activeResult?.twin;
  const risk = twin?.risk;
  const unc = activeResult?.uncertainty || risk?.uncertainty;
  const conf = activeResult?.confidence || risk?.confidence;
  const ood = activeResult?.ood || risk?.ood;
  const sev = activeResult?.severity;
  const monsoon = twin?.monsoon || risk;
  const missingArtifact = health && health.loaded === false;
  const fieldUnit = (name) => (registry?.fields || []).find((f) => f.name === name)?.unit || '';
  const visibleFields = Object.entries(activeCase?.fields || {}).filter(
    ([k, obj]) => obj?.value !== undefined && obj?.value !== null && k !== 'stretch_label'
  );
  const bandKey = risk ? bandLabel(risk.risk_score) : null;
  const bandInfo = risk ? riskBand(risk.risk_score) : null;
  const defectFlags = twin?.defects?.flags || [];

  return (
    <div className="space-y-4">
      {missingArtifact && (
        <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-3 text-xs text-redDanger-ink">
          Trained model artifacts are not loaded on the backend. Run <code>make train-simulated</code> before scoring.
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* LEFT COLUMN (5 cols): Chat Intake & Ready-Made Example Roads */}
        <section
          aria-label="Road description chat"
          className="space-y-3 rounded-2xl border border-borderTone bg-panel p-4 lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-textPrimary">1. Road Intake &amp; Chat</h2>
              <p className="text-[11px] text-textSecondary">
                Describe the corridor in English, Hindi, or Telugu.
              </p>
            </div>
            <TagChip tag="Stated" />
          </div>

          {messages.length > 0 && (
            <div
              role="log"
              aria-live="polite"
              className="max-h-52 space-y-2 overflow-y-auto rounded-xl border border-borderTone bg-panelInset p-3"
            >
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`rounded-lg px-3 py-2 text-xs ${
                    m.role === 'user'
                      ? 'ml-6 border border-gold-line bg-gold-soft text-textPrimary'
                      : 'mr-4 border border-borderStrong bg-panelRaised text-textPrimary'
                  }`}
                >
                  <span className="font-semibold text-gold-ink">{m.role === 'user' ? 'You: ' : 'Twin: '}</span>
                  <span className="whitespace-pre-wrap">{String(m.text || '').replace(/\*\*/g, '')}</span>
                </div>
              ))}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-lg border border-redDanger-line bg-redDanger-soft p-2.5 text-xs text-redDanger-ink">
              {warnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-2">
            <label htmlFor="road-chat-input" className="sr-only">Describe road stretch</label>
            <textarea
              id="road-chat-input"
              rows={3}
              value={draftPrompt}
              onChange={(e) => setDraftPrompt(e.target.value)}
              placeholder="Describe road class, length, lane width, curve radius, speed limit, lighting, potholes, or crashes..."
              className="w-full resize-none rounded-xl border border-borderStrong bg-panelInset px-3 py-2 text-sm text-textPrimary placeholder:text-textMuted"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  handleSubmit(e);
                }
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-textMuted">Press Enter to score, Shift+Enter for new line</span>
              <button
                type="submit"
                disabled={sending || !draftPrompt.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2 text-xs font-semibold text-bg disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{sending ? 'Scoring...' : 'Assess'}</span>
              </button>
            </div>
          </form>
          {chatError && <div className="text-xs text-redDanger-ink">{chatError}</div>}

          <div className="border-t border-borderTone pt-3">
            <div className="mb-2 text-[11px] font-medium text-textMuted">
              Ready-made example roads (click fills input — press Assess):
            </div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {EXAMPLE_PROMPTS.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => setDraftPrompt(ex.text)}
                  className="w-full rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1.5 text-left text-xs text-textSecondary transition-colors hover:border-gold-line hover:text-gold-ink"
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN (7 cols): Assessment Result, Intelligence Strip, Questions & Extracted Fields */}
        <div className="space-y-4 lg:col-span-7">
          {activeResult?.scored && risk ? (
            <section aria-label="Assessment result" className="space-y-3">
              {/* Headline Risk Card */}
              <div className="rounded-2xl border border-gold-line bg-panel p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-textSecondary">
                      Fatal or serious crash risk next year
                    </div>
                    <div className="flex flex-wrap items-baseline gap-3">
                      <span data-testid="fs-risk-pct" className="text-3xl font-bold text-textPrimary">
                        {(Number(risk.risk_prob || 0) * 100).toFixed(1)}%
                      </span>
                      <span
                        data-testid="fs-risk-band"
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase ${bandInfo.softClass}`}
                      >
                        {bandKey}
                      </span>
                      <span className="text-xs text-textSecondary">
                        Score {risk.risk_score}/100
                      </span>
                    </div>
                    {unc?.p10 != null && unc?.p90 != null && (
                      <div className="text-xs text-textSecondary">
                        Range (p10–p90): {(Number(unc.p10) * 100).toFixed(1)}% – {(Number(unc.p90) * 100).toFixed(1)}% FS prob
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <TagChip tag="Model" />
                    <span
                      data-testid="model-route-badge"
                      className="rounded-full border border-borderStrong bg-panelInset px-2.5 py-0.5 text-xs font-semibold text-textPrimary"
                    >
                      Route: M-{activeResult.variant_used}
                    </span>
                  </div>
                </div>

                {/* Secondary Intelligence Pills */}
                <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-borderTone pt-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-borderTone bg-panelInset p-2.5 text-xs">
                    <div className="flex items-center gap-1 text-[11px] text-textMuted">
                      <CheckCircle2 className="h-3 w-3 text-tealSafe-ink" aria-hidden="true" />
                      <span>Confidence</span>
                    </div>
                    <div className="mt-0.5 font-semibold text-textPrimary">
                      {conf?.label || 'Medium'} {conf?.score != null ? `(${conf.score}/100)` : ''}
                    </div>
                  </div>

                  <div className="rounded-xl border border-borderTone bg-panelInset p-2.5 text-xs">
                    <div className="flex items-center gap-1 text-[11px] text-textMuted">
                      <CloudRain className="h-3 w-3 text-blueGeom-ink" aria-hidden="true" />
                      <span>Monsoon Risk</span>
                    </div>
                    <div className="mt-0.5 font-semibold text-blueGeom-ink">
                      {monsoon?.monsoon_prob_p50 != null
                        ? `${(Number(monsoon.monsoon_prob_p50) * 100).toFixed(1)}%`
                        : risk?.monsoon_prob != null
                          ? `${(Number(risk.monsoon_prob) * 100).toFixed(1)}%`
                          : '--'}
                    </div>
                  </div>

                  <div className="rounded-xl border border-borderTone bg-panelInset p-2.5 text-xs">
                    <div className="flex items-center gap-1 text-[11px] text-textMuted">
                      <Gauge className="h-3 w-3 text-orangeAccent-ink" aria-hidden="true" />
                      <span>P(FS | crash)</span>
                    </div>
                    <div className="mt-0.5 font-semibold text-orangeAccent-ink">
                      {sev?.prob_fatal_or_serious != null
                        ? `${(Number(sev.prob_fatal_or_serious) * 100).toFixed(1)}%`
                        : '--'}
                    </div>
                  </div>

                  <div className="rounded-xl border border-borderTone bg-panelInset p-2.5 text-xs">
                    <div className="flex items-center gap-1 text-[11px] text-textMuted">
                      <AlertTriangle
                        className={`h-3 w-3 ${ood?.is_ood || defectFlags.length > 0 ? 'text-amberAccent-ink' : 'text-tealSafe-ink'}`}
                        aria-hidden="true"
                      />
                      <span>Alerts / OOD</span>
                    </div>
                    <div className="mt-0.5 font-semibold text-textPrimary">
                      {ood?.is_ood ? 'OOD Flagged' : defectFlags.length > 0 ? `${defectFlags.length} Defect flag(s)` : 'In-range'}
                    </div>
                  </div>
                </div>
              </div>

              {/* One-sentence Why */}
              <div className="rounded-xl border border-borderTone bg-panel px-4 py-3 text-xs text-textPrimary">
                <span className="font-semibold text-gold-ink">Why: </span>
                <span data-testid="shap-why-sentence">{buildWhySentence(activeResult)}</span>
              </div>

              {/* Still needed (top <=3 questions) */}
              {nextQuestions.length > 0 && (
                <div className="rounded-xl border border-borderTone bg-panel px-4 py-3">
                  <div className="mb-2 text-xs font-semibold text-gold-ink">
                    Still needed (top inputs changing the estimate)
                  </div>
                  <div className="space-y-1.5">
                    {nextQuestions.slice(0, 3).map((q) => (
                      <div key={q.field} className="flex flex-wrap items-center justify-between gap-2 text-xs text-textPrimary">
                        <span>{q.question}</span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDraftPrompt(`${q.field.replace(/_/g, ' ')}: `)}
                            className="rounded border border-gold-line bg-panelInset px-2 py-0.5 text-xs text-gold-ink hover:bg-panelRaised"
                          >
                            Answer
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMarkUnknown(q.field)}
                            className="rounded border border-borderStrong bg-panelInset px-2 py-0.5 text-xs text-textMuted hover:text-textPrimary"
                          >
                            Don&apos;t know
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          ) : (
            <section className="rounded-2xl border border-borderTone bg-panel p-6">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-gold-line bg-gold-soft text-gold-ink">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-textPrimary">Describe a road to begin</h1>
                  <p className="mt-1 text-xs text-textSecondary">
                    Enter road class, length, lane width, curve radius, speed limit, lighting, surface defects, or last year&apos;s crashes — or pick an example road on the left and press <strong>Assess</strong>.
                  </p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {[
                  ['ML Risk & SHAP Drivers', 'Predicts next-year fatal/serious risk (p10–p90) with M-struct, M-counts, or M-full.'],
                  ['Fixes & Work Order', 'Before/After road diagram, ranked cost-efficiency fixes, surface & stud plans.'],
                  ['Safe Speed & Ladder', 'Dry/Monsoon curve & straight safe speeds with approach deceleration cues.'],
                  ['What-If & Budget', 'Live treatment toggles, ₹ knapsack budget optimizer, and Simulation tab unlock.'],
                ].map(([title, desc]) => (
                  <div key={title} className="rounded-xl border border-borderTone bg-panelInset p-3 text-xs">
                    <div className="font-semibold text-textPrimary">{title}</div>
                    <div className="mt-0.5 text-[11px] text-textSecondary">{desc}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Extracted Fields Chips (editable) */}
          {visibleFields.length > 0 && (
            <section aria-label="Extracted road fields" className="rounded-2xl border border-borderTone bg-panel p-4">
              <div className="mb-2 text-xs font-semibold text-textSecondary">
                Extracted fields ({visibleFields.length}) — click any value to edit
              </div>
              <div className="flex flex-wrap gap-2">
                {visibleFields.map(([fname, fobj]) => {
                  const unit = fieldUnit(fname);
                  const isEditing = editingField === fname;
                  return (
                    <div key={fname} className="inline-flex items-center gap-1.5 rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1 text-xs">
                      <span className="text-textSecondary">{fname.replace(/_/g, ' ')}:</span>
                      {isEditing ? (
                        <>
                          <input
                            type="text"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            className="w-20 rounded border border-gold-line bg-panel px-1.5 py-0.5 text-xs text-textPrimary"
                          />
                          <button
                            type="button"
                            onClick={() => handleChipSave(fname)}
                            className="rounded bg-gold px-1.5 py-0.5 text-xs font-semibold text-bg"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingField(null)}
                            className="text-xs text-textMuted"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingField(fname);
                            setEditValue(String(fobj.value));
                          }}
                          className="font-semibold text-textPrimary hover:text-gold-ink"
                        >
                          {String(fobj.value)}
                          {unit && unit !== 'binary' && unit !== 'enum' ? ` ${unit}` : ''}
                        </button>
                      )}
                      <TagChip tag={fobj.source || 'Stated'} />
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
