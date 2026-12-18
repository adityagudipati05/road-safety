import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Lock, MessageSquarePlus } from 'lucide-react';
import { useCaseContext } from '../context/CaseContext.jsx';

export function LockedTabGate({ tabKey, title, accentClass = 'text-gold-ink' }) {
  const { activeCase, readiness, setDraftPrompt } = useCaseContext();
  const navigate = useNavigate();
  const gate = readiness[tabKey] || {};
  const missingHard = gate.missing_hard || [];
  const askPrompt =
    gate.ask_prompt ||
    'Describe your road stretch (road class NH/SH/DR, terrain, lane width, length in km, posted speed limit, curve radius, lighting).';

  const handleAnswerInChat = () => {
    setDraftPrompt(askPrompt);
    navigate('/');
  };

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-orangeAccent-line bg-panel p-6 shadow-lg">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-orangeAccent-line bg-orangeAccent-soft text-orangeAccent-ink">
          <Lock className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h2 className={`text-lg font-bold ${accentClass}`}>{title} — Locked Until Required Inputs Are Stated</h2>
          <p className="text-sm text-textSecondary">
            {activeCase
              ? 'To avoid fabricating engineering numbers or hiding assumptions, this view stays locked until the required road facts are stated or measured:'
              : 'Describe a road on the Assess tab first. Every calculation, chart, and twin view unlocks only from your stated or measured inputs.'}
          </p>

          {missingHard.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {missingHard.map((m) => (
                <span
                  key={m}
                  className="rounded-md border border-orangeAccent-line bg-orangeAccent-soft px-2.5 py-1 text-xs font-medium text-orangeAccent-ink"
                >
                  Missing required: {m.replace(/_/g, ' ')}
                </span>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-borderTone bg-panelInset p-3 text-xs text-textSecondary">
            <span className="font-semibold text-textPrimary">Suggested prompt: </span>
            {askPrompt}
          </div>

          <button
            type="button"
            onClick={handleAnswerInChat}
            className="mt-2 inline-flex items-center gap-2 rounded-xl border border-orangeAccent-line bg-orangeAccent-soft px-4 py-2 text-sm font-semibold text-orangeAccent-ink hover:bg-panelRaised"
          >
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
            <span>Answer in chat</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function PartialReadinessBanner({ tabKey }) {
  const { readiness } = useCaseContext();
  const gate = readiness[tabKey];
  if (!gate || gate.status !== 'partial' || !(gate.missing_soft || []).length) return null;

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amberAccent-line bg-amberAccent-soft px-4 py-2.5 text-xs text-amberAccent-ink">
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <strong className="font-semibold">Partial inputs:</strong> Required fields are stated, while these softer parameters are imputed from comparable roads:{' '}
          {gate.missing_soft.map((s) => s.replace(/_/g, ' ')).join(', ')}.
        </span>
      </div>
    </div>
  );
}
