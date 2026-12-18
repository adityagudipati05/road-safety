import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Lock } from 'lucide-react';
import { useCaseContext } from '../context/CaseContext.jsx';
import { AssessTab } from './AssessTab.jsx';
import { FixesTab } from './FixesTab.jsx';
import { SafeSpeedTab } from './SafeSpeedTab.jsx';
import { PlanTab } from './PlanTab.jsx';

export function WorkspaceTab() {
  const { activeCaseId, activeResult, readiness } = useCaseContext();
  const scored = Boolean(activeResult?.scored);
  const fixesReady = Boolean(activeCaseId && readiness?.twin?.status && readiness.twin.status !== 'locked');
  const speedReady = Boolean(activeCaseId && readiness?.safe_speed?.status && readiness.safe_speed.status !== 'locked');
  const planReady = Boolean(activeCaseId && scored);
  const simReady = Boolean(activeCaseId && readiness?.simulation?.status && readiness.simulation.status !== 'locked');

  const sectionLinks = [
    { href: '#sec-assess', label: '1. Intake & Risk', ready: scored },
    { href: '#sec-fixes', label: '2. Fixes & Road View', ready: fixesReady },
    { href: '#sec-speed', label: '3. Safe Speed & Ladder', ready: speedReady },
    { href: '#sec-plan', label: '4. What-If & Budget', ready: planReady },
  ];

  return (
    <div className="space-y-6">
      {/* Top Section Index & Readiness Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-borderTone bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {sectionLinks.map((sec) => (
            <a
              key={sec.href}
              href={sec.href}
              className="inline-flex items-center gap-1.5 rounded-lg border border-borderStrong bg-panelInset px-3 py-1.5 text-xs font-medium text-textPrimary hover:border-gold-line hover:text-gold-ink"
            >
              {sec.ready ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-tealSafe-ink" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-textMuted" aria-hidden="true" />
              )}
              <span>{sec.label}</span>
            </a>
          ))}
        </div>

        <Link
          to="/simulation"
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
            simReady
              ? 'border-blueGeom bg-blueGeom-soft text-blueGeom-ink hover:opacity-90'
              : 'border-borderStrong bg-panelInset text-textSecondary hover:text-textPrimary'
          }`}
        >
          <span>{simReady ? 'Open Drive Simulation' : 'Simulation Tab'}</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Section 1: Intake, Risk Assessment, SHAP Why, Next Questions & Extracted Fields */}
      <section id="sec-assess" aria-label="Road intake and risk assessment" className="scroll-mt-32">
        <AssessTab />
      </section>

      {/* Section 2: Engineering Fixes, Surface & Defect Advisories, Before/After Road View */}
      <section id="sec-fixes" aria-label="Recommended fixes and road view" className="scroll-mt-32">
        <FixesTab embedded />
      </section>

      {/* Section 3: Safe Speed & Deceleration Ladder */}
      <section id="sec-speed" aria-label="Safe speed and deceleration ladder" className="scroll-mt-32">
        <SafeSpeedTab embedded />
      </section>

      {/* Section 4: What-If Simulator & Budget Work Order */}
      <section id="sec-plan" aria-label="What-if simulator and budget work order" className="scroll-mt-32">
        <PlanTab embedded />
      </section>
    </div>
  );
}
