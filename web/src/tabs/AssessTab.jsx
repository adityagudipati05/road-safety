import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Edit3,
  Layers,
  Mic,
  MicOff,
  Plus,
  Send,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useCaseContext } from '../context/CaseContext.jsx';
import { useChat } from '../hooks/useChat.js';
import { RiskGauge } from '../components/RiskGauge.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';
import { api } from '../api/client.js';

const EXAMPLE_PROMPTS = [
  {
    label: 'NH sharp bend near Nalgonda (counts)',
    text: 'NH stretch near Nalgonda, about 4 km, plain terrain, two-lane 7 m, sharp bend with radius around 150 m, no street lights, village crossing with a school, limit is 80, lots of trucks, heavy rain area, last year 3 crashes, 1 fatal, mostly at night.',
  },
  {
    label: 'Hilly single-lane cold start (struct)',
    text: 'Hilly state highway, single lane, no lights, 60 km/h, lots of tractors, steep downhill bend, no crash history.',
  },
  {
    label: 'Full breakdown + potholes',
    text: 'DR stretch 5 km, intermediate 5.5 m, fair bitumen, many potholes and edge drop, village crossing, 50 km/h, 4 crashes last year (2 fatal, 3 at night, 2 in rain, 2 two-wheeler).',
  },
];

export function AssessTab() {
  const {
    health,
    registry,
    sessionId,
    cases,
    activeCaseId,
    activeCase,
    activeResult,
    messages,
    readiness,
    intake,
    lastDiff,
    nextQuestions,
    warnings,
    draftPrompt,
    setDraftPrompt,
    patchCaseField,
    applyChatResponse,
    selectCase,
  } = useCaseContext();

  const { sendMessage, sending, error: chatError } = useChat();
  const [inputMode, setInputMode] = useState('chat'); // 'chat' | 'guide'
  const [language, setLanguage] = useState('en');
  const [useLlm, setUseLlm] = useState(true);
  const [listening, setListening] = useState(false);
  const [editingField, setEditingField] = useState(null);
  const [editValue, setEditValue] = useState('');
  const [guideValues, setGuideValues] = useState({});
  const [guideSection, setGuideSection] = useState('A');
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [newSegLen, setNewSegLen] = useState('');
  const [newSegRadius, setNewSegRadius] = useState('');
  const [segError, setSegError] = useState(null);

  useEffect(() => {
    if (activeCase?.fields) {
      const next = {};
      for (const [k, v] of Object.entries(activeCase.fields)) {
        if (v?.value !== undefined && v?.value !== null) next[k] = v.value;
      }
      setGuideValues(next);
    } else {
      setGuideValues({});
    }
  }, [activeCase]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!draftPrompt.trim() || sending) return;
    const text = draftPrompt;
    setDraftPrompt('');
    await sendMessage(text, { language, useLlm });
  };

  const startVoiceInput = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = language === 'hi' ? 'hi-IN' : language === 'te' ? 'te-IN' : 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript || '';
      if (spoken) setDraftPrompt((prev) => (prev ? `${prev} ${spoken}` : spoken));
      setListening(false);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleGuidedSubmit = async (e) => {
    e.preventDefault();
    const cleaned = {};
    for (const [k, v] of Object.entries(guideValues)) {
      if (v !== '' && v !== null && v !== undefined) {
        const meta = (registry?.fields || []).find((f) => f.name === k);
        if (meta && ['float', 'int', 'binary'].includes(meta.type)) {
          cleaned[k] = Number(v);
        } else {
          cleaned[k] = v;
        }
      }
    }
    if (!Object.keys(cleaned).length) return;
    if (activeCaseId) {
      await patchCaseField(cleaned);
    } else {
      const created = await api.createCase({ sessionId, fields: cleaned, language });
      const scored = await api.scoreCase(created.case_id);
      applyChatResponse({
        session_id: created.session_id,
        active_case_id: created.case_id,
        intent: 'describe',
        case: scored.case || created.case,
        result: scored,
        next_questions: scored.next_questions || [],
        warnings: [],
      });
    }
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
    await sendMessage(`don't know ${fieldName.replace(/_/g, ' ')}`, { language, useLlm: false });
  };

  const handleAddSegment = async () => {
    if (!activeCaseId) return;
    setSegError(null);
    const lenNum = Number(newSegLen);
    if (!lenNum || lenNum <= 0) {
      setSegError('Enter segment length in km > 0');
      return;
    }
    const existing = activeCase?.segments || [];
    const nextSegs = [
      ...existing,
      {
        segment_id: `seg_${existing.length + 1}`,
        length_km: lenNum,
        min_curve_radius_m: newSegRadius ? Number(newSegRadius) : null,
        is_curve: newSegRadius ? Number(newSegRadius) < 500 : 0,
      },
    ];
    try {
      const res = await api.replaceCaseSegments(activeCaseId, nextSegs);
      applyChatResponse({
        session_id: sessionId,
        active_case_id: activeCaseId,
        intent: 'describe',
        case: res.case,
        result: res,
        next_questions: res.next_questions || [],
      });
      setNewSegLen('');
      setNewSegRadius('');
    } catch (e) {
      setSegError(e.message);
    }
  };

  const twin = activeResult?.twin;
  const uncertainty = activeResult?.uncertainty || twin?.risk?.uncertainty;
  const comparables = activeResult?.comparables || twin?.risk?.comparables;
  const ood = activeResult?.ood || twin?.risk?.ood;
  const defectAdv = activeResult?.defect_advisory || twin?.defects;
  const missingArtifact = health && health.loaded === false;

  const sections = registry?.sections || [];
  const sectionFields = (registry?.fields || []).filter((f) => f.section === guideSection);

  return (
    <div className="space-y-4">
      {missingArtifact && (
        <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-4 text-sm text-redDanger-ink">
          <strong>Trained artifacts missing:</strong> Run <code>python -m ml.train_all --allow-simulated</code> on the backend before scoring cases.
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT PANE: Chat & Guided Intake (5 cols) */}
        <section className="flex flex-col rounded-2xl border border-borderTone bg-panel p-4 lg:col-span-5" aria-label="Road description intake">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-bold text-textPrimary">Describe Your Road</h1>
              <p className="text-xs text-textSecondary">
                Trained models only · zero fabricated defaults · every number tagged with its source.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-borderStrong bg-panelInset p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setInputMode('chat')}
                className={`rounded-md px-2.5 py-1 font-medium ${inputMode === 'chat' ? 'bg-gold text-bg font-semibold' : 'text-textSecondary'}`}
              >
                Describe freely
              </button>
              <button
                type="button"
                onClick={() => setInputMode('guide')}
                className={`rounded-md px-2.5 py-1 font-medium ${inputMode === 'guide' ? 'bg-gold text-bg font-semibold' : 'text-textSecondary'}`}
              >
                Guide me (A–M)
              </button>
            </div>
          </div>

          {inputMode === 'chat' ? (
            <>
              {/* Example sentences (fill input only; NEVER auto-produce results) */}
              <div className="mb-3">
                <div className="mb-1 text-[11px] font-medium text-textMuted">Fill input with an example sentence (you choose what to send):</div>
                <div className="flex flex-wrap gap-1.5">
                  {EXAMPLE_PROMPTS.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      onClick={() => setDraftPrompt(ex.text)}
                      className="rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1 text-[11px] text-textSecondary hover:border-gold-line hover:text-gold-ink"
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Message Log */}
              <div
                role="log"
                aria-live="polite"
                className="mb-3 flex-1 space-y-3 overflow-y-auto rounded-xl border border-borderTone bg-panelInset p-3"
                style={{ minHeight: '300px', maxHeight: '440px' }}
              >
                {messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center py-10 text-center text-xs text-textSecondary">
                    <Sparkles className="mb-2 h-6 w-6 text-gold-ink" aria-hidden="true" />
                    <p className="max-w-sm font-medium text-textPrimary">
                      Describe road class, length, terrain, lane width, speed limit, curve radius, lighting, surface defects, or past crashes.
                    </p>
                    <p className="mt-1 text-textMuted">
                      Supports English, Hindi (हिन्दी), and Telugu (తెలుగు).
                    </p>
                  </div>
                ) : (
                  messages.map((m, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl px-3.5 py-2.5 text-sm ${
                        m.role === 'user'
                          ? 'ml-6 border border-blueGeom-line bg-blueGeom-soft text-textPrimary'
                          : 'mr-4 border border-borderStrong bg-panelRaised text-textPrimary'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[11px] text-textMuted">
                        <span className="font-semibold">{m.role === 'user' ? 'You' : 'Digital Twin Engineer'}</span>
                        {m.intent && <span className="text-indigoMl-ink">intent: {m.intent}</span>}
                      </div>
                      <div className="whitespace-pre-wrap leading-relaxed">{String(m.text || '').replace(/\*\*/g, '')}</div>
                    </div>
                  ))
                )}
              </div>

              {/* Live Diff Card */}
              {lastDiff && Object.keys(lastDiff).length > 0 && (
                <div className="mb-2 rounded-xl border border-violetSim-line bg-violetSim-soft p-2.5 text-xs text-violetSim-ink">
                  <strong className="font-semibold">Updated case diff:</strong>{' '}
                  {lastDiff.risk_score && `Risk ${lastDiff.risk_score.before} → ${lastDiff.risk_score.after}/100 `}
                  {lastDiff.safe_speed_kmh && `· Safe speed ${lastDiff.safe_speed_kmh.before} → ${lastDiff.safe_speed_kmh.after} km/h`}
                </div>
              )}

              {/* Validator warnings */}
              {warnings.length > 0 && (
                <div className="mb-2 rounded-xl border border-redDanger-line bg-redDanger-soft p-2.5 text-xs text-redDanger-ink">
                  {warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              {/* Targeted next questions */}
              {nextQuestions.length > 0 && (
                <div className="mb-3 rounded-xl border border-amberAccent-line bg-amberAccent-soft p-2.5">
                  <div className="mb-1.5 text-[11px] font-semibold text-amberAccent-ink">
                    Top questions that narrow your uncertainty interval most:
                  </div>
                  <div className="space-y-1.5">
                    {nextQuestions.map((q) => (
                      <div key={q.field} className="flex flex-wrap items-center justify-between gap-2 text-xs text-textPrimary">
                        <span>{q.question}</span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => setDraftPrompt(`${q.field.replace(/_/g, ' ')}: `)}
                            className="rounded border border-gold-line bg-panel px-2 py-0.5 text-[11px] text-gold-ink hover:bg-panelRaised"
                          >
                            Answer
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMarkUnknown(q.field)}
                            className="rounded border border-borderStrong bg-panel px-2 py-0.5 text-[11px] text-textMuted hover:text-textPrimary"
                          >
                            Don&apos;t know
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Chat Input Bar */}
              <form onSubmit={handleSubmit} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-textSecondary">
                  <div className="flex items-center gap-2">
                    <label htmlFor="chat-lang">Language:</label>
                    <select
                      id="chat-lang"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="rounded border border-borderStrong bg-panelInset px-2 py-0.5 text-textPrimary"
                    >
                      <option value="en">English</option>
                      <option value="hi">Hindi (हिन्दी)</option>
                      <option value="te">Telugu (తెలుగు)</option>
                    </select>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={useLlm}
                      onChange={(e) => setUseLlm(e.target.checked)}
                      className="accent-gold"
                    />
                    <span>LLM Extractor &amp; Narrator ({health?.llm_status?.key_configured ? 'Groq ready' : 'Rule-only fallback'})</span>
                  </label>
                </div>

                <div className="flex gap-2">
                  <label htmlFor="road-chat-input" className="sr-only">Describe road stretch</label>
                  <textarea
                    id="road-chat-input"
                    rows={2}
                    value={draftPrompt}
                    onChange={(e) => setDraftPrompt(e.target.value)}
                    placeholder="Type or speak road details (e.g. SH stretch 3 km, plain, 7 m two-lane, R=180 m, unlit, limit 80, 2 potholes/km)..."
                    className="flex-1 resize-none rounded-xl border border-borderStrong bg-panelInset px-3 py-2 text-sm text-textPrimary placeholder:text-textMuted"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        handleSubmit(e);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={startVoiceInput}
                    title="Speak description using browser microphone"
                    className={`flex items-center justify-center rounded-xl border px-3 ${
                      listening ? 'border-redDanger bg-redDanger-soft text-redDanger-ink' : 'border-borderStrong bg-panelInset text-textSecondary hover:text-textPrimary'
                    }`}
                    aria-label="Voice input"
                  >
                    {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                  <button
                    type="submit"
                    disabled={sending || !draftPrompt.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2 text-sm font-semibold text-bg disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>{sending ? 'Scoring...' : 'Assess'}</span>
                  </button>
                </div>
                {chatError && <div className="text-xs text-redDanger-ink">{chatError}</div>}
              </form>
            </>
          ) : (
            /* GUIDED INTAKE SECTIONS A–M (no LLM needed) */
            <form onSubmit={handleGuidedSubmit} className="space-y-3">
              <div className="flex flex-wrap gap-1">
                {sections.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setGuideSection(sec.id)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                      guideSection === sec.id
                        ? 'border-gold bg-gold text-bg font-semibold'
                        : 'border-borderStrong bg-panelInset text-textSecondary hover:text-textPrimary'
                    }`}
                  >
                    {sec.id}: {sec.title}
                  </button>
                ))}
              </div>

              <div className="max-h-[380px] space-y-2.5 overflow-y-auto rounded-xl border border-borderTone bg-panelInset p-3">
                {sectionFields.map((f) => {
                  const val = guideValues[f.name] ?? '';
                  return (
                    <div key={f.name} className="space-y-1 border-b border-borderTone/50 pb-2 last:border-0">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor={`guide-${f.name}`} className="text-xs font-medium text-textPrimary">
                          {f.label} {f.unit ? `(${f.unit})` : ''}
                        </label>
                        {f.role === 'rule_input' && <TagChip tag="Assumed" title="Defect engineering rule input" />}
                      </div>
                      {f.allowed ? (
                        <select
                          id={`guide-${f.name}`}
                          value={val}
                          onChange={(e) => setGuideValues((p) => ({ ...p, [f.name]: e.target.value }))}
                          className="w-full rounded-lg border border-borderStrong bg-panel px-2.5 py-1.5 text-xs text-textPrimary"
                        >
                          <option value="">-- Unstated --</option>
                          {f.allowed.map((opt) => (
                            <option key={String(opt)} value={String(opt)}>
                              {String(opt)}
                            </option>
                          ))}
                        </select>
                      ) : f.type === 'binary' ? (
                        <select
                          id={`guide-${f.name}`}
                          value={val === '' ? '' : String(val)}
                          onChange={(e) => setGuideValues((p) => ({ ...p, [f.name]: e.target.value }))}
                          className="w-full rounded-lg border border-borderStrong bg-panel px-2.5 py-1.5 text-xs text-textPrimary"
                        >
                          <option value="">-- Unstated --</option>
                          <option value="1">Yes (1)</option>
                          <option value="0">No (0)</option>
                        </select>
                      ) : (
                        <input
                          id={`guide-${f.name}`}
                          type="number"
                          step="any"
                          value={val}
                          onChange={(e) => setGuideValues((p) => ({ ...p, [f.name]: e.target.value }))}
                          placeholder={f.range ? `Range ${f.range[0]}–${f.range[1]}` : 'Unstated'}
                          className="w-full rounded-lg border border-borderStrong bg-panel px-2.5 py-1.5 text-xs text-textPrimary"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-gold px-4 py-2 text-sm font-semibold text-bg"
              >
                Save Guided Inputs &amp; Score Case
              </button>
            </form>
          )}
        </section>

        {/* RIGHT PANE: Active Case, Provenance Chips, Score & Evidence (7 cols) */}
        <section className="space-y-4 lg:col-span-7" aria-label="Case panel">
          {!activeCase ? (
            <div className="rounded-2xl border border-borderTone bg-panel p-8 text-center">
              <h2 className="text-lg font-bold text-textPrimary">No Active Road Case Yet</h2>
              <p className="mx-auto mt-2 max-w-lg text-sm text-textSecondary">
                This application never shows synthetic or sample default stretches. Describe your stretch in the chat or switch to{' '}
                <strong className="text-gold-ink">Guide me (A–M)</strong> to extract fields, score risk with trained models, and unlock engineering tabs.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2 text-xs text-textMuted">
                <span>Session cases stored: {cases.length}</span>
                <span>·</span>
                <span>All other engineering tabs remain cleanly locked until hard requirements exist.</span>
              </div>
            </div>
          ) : (
            <>
              {/* Intake Progress + Case Header + Variant */}
              <div className="rounded-2xl border border-borderTone bg-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-textPrimary">
                      {activeCase.label || 'Road Assessment Case'}
                    </h2>
                    <div className="text-xs text-textSecondary">
                      Case ID: <code>{activeCase.case_id}</code> · Provenance tracked on every field
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {activeResult?.variant_used && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-indigoMl-line bg-indigoMl-soft px-3 py-1 text-xs font-semibold text-indigoMl-ink"
                        title="M-struct: no crash history | M-counts: crash counts | M-full: counts + night/wet/vehicle breakdown"
                      >
                        <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Variant: M-{activeResult.variant_used}</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowConfirmModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-tealSafe-line bg-tealSafe-soft px-2.5 py-1 text-xs font-semibold text-tealSafe-ink"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Review &amp; Tabs</span>
                    </button>
                  </div>
                </div>

                {intake && (
                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between text-xs text-textSecondary">
                      <span>Intake Coverage (Sections A–M)</span>
                      <span className="font-semibold text-textPrimary">{intake.overall_pct}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-panelInset">
                      <div className="h-full bg-tealSafe transition-all" style={{ width: `${intake.overall_pct}%` }} />
                    </div>
                  </div>
                )}

                {/* OOD Danger Alert */}
                {ood?.is_ood && (
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-redDanger-line bg-redDanger-soft p-3 text-xs text-redDanger-ink">
                    <AlertOctagon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <strong>Out-of-distribution notice:</strong> Your road falls outside the training distribution in{' '}
                      {(ood.out_of_range_fields || []).map((o) => `${o.field} (${o.value})`).join(', ') || 'kNN feature distance'}. Confidence downgraded to Low.
                    </div>
                  </div>
                )}
              </div>

              {/* Risk Gauge + Confidence + Comparables */}
              {activeResult?.scored ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-borderTone bg-panel p-4 md:col-span-5">
                    <RiskGauge
                      score={twin.risk.risk_score}
                      prob={twin.risk.risk_prob}
                      p10={uncertainty?.p10}
                      p90={uncertainty?.p90}
                      thresholds={health?.thresholds}
                    />
                    <div className="mt-2 text-center text-xs text-textSecondary">
                      Confidence:{' '}
                      <span className="font-semibold text-textPrimary">{twin.risk.confidence?.level}</span>
                    </div>
                    {uncertainty?.driven_by_unknowns?.length > 0 && (
                      <div className="mt-1 text-center text-[11px] text-violetSim-ink">
                        Spread driven by: {uncertainty.driven_by_unknowns.slice(0, 3).map((d) => d.field.replace(/_/g, ' ')).join(', ')}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3 rounded-2xl border border-borderTone bg-panel p-4 md:col-span-7">
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-textPrimary">Top Model Drivers (SHAP)</h3>
                        <TagChip tag="Model" />
                      </div>
                      <p className="text-xs leading-relaxed text-textSecondary">{twin.reasons?.reason_text}</p>
                      <div className="mt-2 space-y-1">
                        {(twin.reasons?.top_features || []).slice(0, 4).map((f) => {
                          const pts = f.points ?? f.shap_pts ?? 0;
                          return (
                            <div key={f.feature} className="flex items-center justify-between text-xs">
                              <span className="flex items-center gap-1.5 text-textPrimary">
                                <span>{f.label}</span>
                                {f.imputed && <TagChip tag="Imputed" />}
                              </span>
                              <span className={pts >= 0 ? 'font-semibold text-orangeAccent-ink' : 'font-semibold text-tealSafe-ink'}>
                                {pts >= 0 ? `+${pts}` : pts} pts
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Comparables evidence */}
                    {comparables && (
                      <div className="rounded-xl border border-indigoMl-line bg-indigoMl-soft p-3 text-xs">
                        <div className="font-semibold text-indigoMl-ink">Training Comparables Evidence</div>
                        <div className="mt-1 text-textPrimary">
                          {comparables.n} comparable stretches matched on {(comparables.matched_on || []).join(', ')}: observed fatal/serious rate{' '}
                          <strong>{(comparables.observed_fs_rate * 100).toFixed(1)}%</strong> (95% CI{' '}
                          {(comparables.ci95[0] * 100).toFixed(1)}%–{(comparables.ci95[1] * 100).toFixed(1)}%).
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-amberAccent-line bg-amberAccent-soft p-4 text-xs text-amberAccent-ink">
                  <strong>Waiting for minimum fields to score:</strong> State at least road class (NH/SH/DR) and posted speed limit (km/h) to run the ML ensemble.
                </div>
              )}

              {/* Defect Advisory (Rule-based — Magenta) */}
              {defectAdv && ((defectAdv.flags || []).length > 0 || defectAdv.derived_surface_bridge) && (
                <div className="rounded-2xl border border-magentaSurface-line bg-magentaSurface-soft p-4 text-xs">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-bold text-magentaSurface-ink">Surface &amp; Pothole Advisory (Rules — not ML trained feature)</span>
                    <TagChip tag="Assumed" />
                  </div>
                  {defectAdv.derived_surface_bridge && (
                    <p className="text-textPrimary">
                      Rule-derived effective condition: <strong>{defectAdv.derived_surface_bridge[0]}</strong> ({defectAdv.derived_surface_bridge[1]}).
                    </p>
                  )}
                  {(defectAdv.flags || []).map((flg) => (
                    <p key={flg.id} className="mt-1 text-textPrimary">
                      • {flg.title} ({flg.rule})
                    </p>
                  ))}
                </div>
              )}

              {/* Editable Provenance Chips */}
              <div className="rounded-2xl border border-borderTone bg-panel p-4">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-textPrimary">Extracted Case Fields (Click to Edit)</h3>
                  <span className="text-[11px] text-textMuted">Multi-case session: {cases.length} stretch(es)</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(activeCase.fields || {}).map(([fname, meta]) => {
                    if (!meta) return null;
                    const isEditing = editingField === fname;
                    return (
                      <div key={fname} className="inline-flex items-center gap-1.5 rounded-xl border border-borderStrong bg-panelInset px-2.5 py-1.5 text-xs">
                        <span className="text-textSecondary">{fname.replace(/_/g, ' ')}:</span>
                        {isEditing ? (
                          <span className="inline-flex items-center gap-1">
                            <input
                              type="text"
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              className="w-20 rounded border border-gold bg-panel px-1.5 py-0.5 text-xs text-textPrimary"
                            />
                            <button
                              type="button"
                              onClick={() => handleChipSave(fname)}
                              className="rounded bg-gold px-1.5 py-0.5 text-[10px] font-semibold text-bg"
                            >
                              Save
                            </button>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingField(fname);
                                setEditValue(meta.value == null ? '' : String(meta.value));
                              }}
                              className="inline-flex items-center gap-1 font-semibold text-textPrimary hover:text-gold-ink"
                              title={meta.quote ? `Quote: "${meta.quote}"` : 'Click to edit value'}
                            >
                              <span>{meta.value == null ? '—' : String(meta.value)}</span>
                              <Edit3 className="h-3 w-3 text-textMuted" aria-hidden="true" />
                            </button>
                            <TagChip tag={meta.source || 'Unknown'} />
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Cheapest Recommended Fixes Summary + Segment Builder */}
              {twin?.fixes?.top_fixes?.length > 0 && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-2xl border border-borderTone bg-panel p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-textPrimary">
                        <Wrench className="h-4 w-4 text-gold-ink" aria-hidden="true" />
                        <span>Recommended Low-Cost Fixes</span>
                      </h3>
                      <Link to="/twin" className="inline-flex items-center gap-1 text-xs font-medium text-blueGeom-ink hover:underline">
                        <span>Open Twin &amp; Work Order</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                    <div className="space-y-2 text-xs">
                      {twin.fixes.top_fixes.slice(0, 4).map((fx) => (
                        <div key={fx.id} className="rounded-xl border border-borderTone bg-panelInset p-2.5">
                          <div className="flex items-center justify-between font-semibold text-textPrimary">
                            <span>{fx.name}</span>
                            <span className="text-gold-ink">{formatINR(fx.cost_inr)}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-tealSafe-ink">
                            Est. −{fx.expected_fs_avoided_yr} fatal/serious crashes/yr ({fx.cost_tag || 'Assumed placeholder'})
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Segment Builder */}
                  <div className="rounded-2xl border border-borderTone bg-panel p-4">
                    <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-textPrimary">
                      <Layers className="h-4 w-4 text-blueGeom-ink" aria-hidden="true" />
                      <span>Segments Along This Stretch ({(activeCase.segments || []).length})</span>
                    </h3>
                    <p className="mb-2 text-[11px] text-textSecondary">
                      Add individual curves or sub-segments along a corridor so stud spacing and chevron counts sum accurately.
                    </p>
                    <div className="space-y-1 text-xs">
                      {(activeCase.segments || []).map((seg) => (
                        <div key={seg.segment_id} className="flex justify-between rounded bg-panelInset px-2.5 py-1 text-textPrimary">
                          <span>{seg.segment_id}: {seg.length_km} km</span>
                          <span className="text-blueGeom-ink">
                            {seg.min_curve_radius_m ? `R=${seg.min_curve_radius_m} m` : 'Straight'}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-2 flex gap-1.5 text-xs">
                      <input
                        type="number"
                        step="0.1"
                        placeholder="Length km"
                        value={newSegLen}
                        onChange={(e) => setNewSegLen(e.target.value)}
                        className="w-24 rounded-lg border border-borderStrong bg-panelInset px-2 py-1 text-textPrimary"
                      />
                      <input
                        type="number"
                        placeholder="Radius m (optional)"
                        value={newSegRadius}
                        onChange={(e) => setNewSegRadius(e.target.value)}
                        className="w-32 rounded-lg border border-borderStrong bg-panelInset px-2 py-1 text-textPrimary"
                      />
                      <button
                        type="button"
                        onClick={handleAddSegment}
                        className="inline-flex items-center gap-1 rounded-lg border border-blueGeom-line bg-blueGeom-soft px-2.5 py-1 font-medium text-blueGeom-ink"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Add</span>
                      </button>
                    </div>
                    {segError && <div className="mt-1 text-[11px] text-redDanger-ink">{segError}</div>}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Review & Confirm Tab Readiness Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Review Case & Tab Readiness">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-borderStrong bg-panelRaised p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold text-textPrimary">Review &amp; Tab Unlock Status</h2>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="rounded-lg border border-borderStrong px-2.5 py-1 text-xs text-textSecondary hover:text-textPrimary"
              >
                Close
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {Object.entries(readiness).map(([k, info]) => (
                <div key={k} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-borderTone bg-panel p-3">
                  <div>
                    <div className="font-semibold text-textPrimary">{info.title}</div>
                    {info.missing_hard?.length > 0 && (
                      <div className="text-orangeAccent-ink">Missing required: {info.missing_hard.join(', ')}</div>
                    )}
                    {info.missing_soft?.length > 0 && (
                      <div className="text-amberAccent-ink">Soft imputed: {info.missing_soft.join(', ')}</div>
                    )}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold ${
                      info.status === 'ready'
                        ? 'border-tealSafe-line bg-tealSafe-soft text-tealSafe-ink'
                        : info.status === 'partial'
                          ? 'border-amberAccent-line bg-amberAccent-soft text-amberAccent-ink'
                          : 'border-orangeAccent-line bg-orangeAccent-soft text-orangeAccent-ink'
                    }`}
                  >
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    <span>{info.status}</span>
                  </span>
                </div>
              ))}
            </div>
            {cases.length > 1 && (
              <div className="mt-4">
                <div className="mb-1 text-xs font-semibold text-textSecondary">Switch session case:</div>
                <div className="flex flex-wrap gap-1.5">
                  {cases.map((c) => (
                    <button
                      key={c.case_id}
                      type="button"
                      onClick={() => {
                        selectCase(c.case_id);
                        setShowConfirmModal(false);
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-xs ${
                        c.case_id === activeCaseId ? 'border-gold bg-gold text-bg font-semibold' : 'border-borderStrong bg-panel text-textPrimary'
                      }`}
                    >
                      {c.label || c.case_id}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
