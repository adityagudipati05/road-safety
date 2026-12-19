import React from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { useCaseContext } from '../context/CaseContext.jsx';
import { AssessTab } from './AssessTab.jsx';
import { FixesTab } from './FixesTab.jsx';
import { SafeSpeedTab } from './SafeSpeedTab.jsx';
import { PlanTab } from './PlanTab.jsx';

export function WorkspaceTab() {
  const { activeCaseId, activeResult, readiness, scenarioPatch } = useCaseContext();
  const scored = Boolean(activeResult?.scored);
  const simReady = Boolean(activeCaseId && readiness?.simulation?.status && readiness.simulation.status !== 'locked');

  if (!scored) {
    return (
      <div className="py-4">
        <section id="sec-describe" aria-label="Describe road stretch">
          <AssessTab />
        </section>
      </div>
    );
  }

  const simHref = activeCaseId
    ? `/simulation?${new URLSearchParams({
        case: activeCaseId,
        ...(scenarioPatch?.vehicle ? { vehicle: scenarioPatch.vehicle } : {}),
        ...(scenarioPatch?.hour != null ? { hour: String(scenarioPatch.hour) } : {}),
        ...(scenarioPatch?.weather ? { weather: scenarioPatch.weather } : {}),
      }).toString()}`
    : '/simulation';

  return (
    <div className="space-y-6">
      {/* Steps 1 (Describe summary bar) & 2 (Risk verdict) */}
      <AssessTab />

      {/* Step 3: Fix (Before/After hero left + ranked fix toggles right) */}
      <section id="sec-fix" aria-label="Recommended fixes and road view" className="scroll-mt-20">
        <FixesTab embedded />
      </section>

      {/* Step 4: Speed (Safe speed & deceleration ladder | Night visibility) */}
      <section id="sec-speed" aria-label="Safe speed and night visibility" className="scroll-mt-20">
        <SafeSpeedTab embedded />
      </section>

      {/* Step 5: Plan (What-if simulator | Budget work order) */}
      <section id="sec-plan" aria-label="What-if simulator and budget work order" className="scroll-mt-20">
        <PlanTab embedded />
      </section>

      {/* Bottom Primary CTA to Step 6: Simulate */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold-line bg-panel px-5 py-4">
        <div>
          <div className="text-body font-bold text-textPrimary">6. Simulate Corridor</div>
          <p className="text-caption text-textSecondary">
            {simReady
              ? 'Watch the live Before vs After vehicle run with stopping distance, visibility, and hazards.'
              : 'Add posted speed limit and curve radius (or all straight) in Edit & Chat to unlock simulation.'}
          </p>
        </div>
        <Link
          to={simHref}
          data-testid="run-drive-simulation-cta"
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-body font-bold transition-opacity ${
            simReady
              ? 'bg-gold text-bg hover:opacity-90'
              : 'border border-borderStrong bg-panelInset text-textSecondary hover:border-gold-line hover:text-textPrimary'
          }`}
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          <span>Run drive simulation</span>
        </Link>
      </div>
    </div>
  );
}
