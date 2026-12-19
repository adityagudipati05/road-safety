import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, CircleDot, Lock, RotateCcw, ShieldAlert } from 'lucide-react';
import { useCaseContext } from '../context/CaseContext.jsx';

export function computeStepperSteps({
  pathname = '/',
  hash = '',
  activeCaseId = null,
  scored = false,
  readiness = {},
}) {
  const hasCase = Boolean(activeCaseId && scored);
  const fixesReady = Boolean(activeCaseId && readiness?.twin?.status && readiness.twin.status !== 'locked');
  const speedReady = Boolean(activeCaseId && readiness?.safe_speed?.status && readiness.safe_speed.status !== 'locked');
  const planReady = Boolean(activeCaseId && scored);
  const simReady = Boolean(activeCaseId && readiness?.simulation?.status && readiness.simulation.status !== 'locked');

  const rawSteps = [
    { num: 1, id: 'sec-describe', label: 'Describe', to: '/#sec-describe', ready: true },
    { num: 2, id: 'sec-risk', label: 'Risk', to: '/#sec-risk', ready: hasCase },
    { num: 3, id: 'sec-fix', label: 'Fix', to: '/#sec-fix', ready: fixesReady },
    { num: 4, id: 'sec-speed', label: 'Speed', to: '/#sec-speed', ready: speedReady },
    { num: 5, id: 'sec-plan', label: 'Plan', to: '/#sec-plan', ready: planReady },
    { num: 6, id: 'simulate', label: 'Simulate', to: '/simulation', ready: simReady },
  ];

  let currentNum = 1;
  if (pathname === '/simulation') {
    currentNum = 6;
  } else if (hasCase) {
    const matched = rawSteps.find((s) => hash === `#${s.id}` && s.ready);
    currentNum = matched ? matched.num : 2;
  }

  return rawSteps.map((s) => {
    let state = 'locked';
    if (s.num === currentNum) state = 'current';
    else if (s.ready) state = 'done';
    return { ...s, state };
  });
}

export function computeNavTabs({
  pathname = '/',
  activeCaseId = null,
  scored = false,
  readiness = {},
}) {
  const hasCase = Boolean(activeCaseId && scored);
  const simReady = Boolean(activeCaseId && readiness?.simulation?.status && readiness.simulation.status !== 'locked');
  const isSim = pathname === '/simulation';

  return [
    {
      id: 'workspace',
      label: 'Assess & Plan',
      stepsLabel: '1–5',
      to: '/',
      state: !isSim ? 'current' : hasCase ? 'done' : 'current',
      ready: true,
    },
    {
      id: 'simulate',
      label: 'Simulate',
      stepsLabel: '6',
      to: '/simulation',
      state: isSim ? 'current' : simReady ? 'done' : 'locked',
      ready: simReady,
    },
  ];
}

function StepIcon({ state }) {
  if (state === 'done') {
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-tealSafe-ink" aria-hidden="true" />;
  }
  if (state === 'current') {
    return <CircleDot className="h-3.5 w-3.5 shrink-0 text-gold-ink" aria-hidden="true" />;
  }
  return <Lock className="h-3 w-3 shrink-0 text-textMuted" aria-hidden="true" />;
}

export function Navbar() {
  const { activeCaseId, activeCase, activeResult, readiness, resetSession } = useCaseContext();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  const scored = Boolean(activeResult?.scored);

  const tabs = computeNavTabs({
    pathname,
    activeCaseId,
    scored,
    readiness,
  });

  const isSimPage = pathname === '/simulation';

  return (
    <header
      className={`${
        isSimPage ? 'relative' : 'sticky top-0'
      } z-40 h-16 border-b border-borderTone bg-bg/90 backdrop-blur-md`}
    >
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-2 px-4">
        {/* Left: Brand & Active Case Name */}
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex min-w-0 shrink-0 items-center gap-2 text-left"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gold text-bg">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-body font-bold leading-tight text-textPrimary">
              <span className="hidden sm:inline">Road Safety Twin</span>
              <span className="sm:hidden">Twin</span>
            </div>
            <div className="hidden max-w-[180px] truncate text-caption text-textSecondary lg:block">
              {activeCase?.label || 'Rural Road Action Planner'}
            </div>
          </div>
        </button>

        {/* Center: Unified Single Tab for Steps 1-5 + Step 6 Simulate Tab */}
        <nav
          aria-label="Main Navigation"
          data-testid="nav-stepper"
          className="flex items-center gap-1 rounded-xl border border-borderTone bg-panel p-1"
        >
          {tabs.map((tab) => {
            const isCurrent = tab.state === 'current';
            const isDone = tab.state === 'done';
            const pillCls = isCurrent
              ? 'border-gold bg-gold-soft text-gold-ink font-semibold'
              : isDone
              ? 'border-transparent text-textPrimary hover:border-borderStrong hover:bg-panelRaised'
              : 'border-transparent text-textMuted hover:text-textSecondary';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigate(tab.to)}
                aria-current={isCurrent ? 'page' : undefined}
                data-testid={`nav-tab-${tab.id}`}
                data-step-state={tab.state}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-caption whitespace-nowrap transition-colors sm:px-3 ${pillCls}`}
              >
                <StepIcon state={tab.state} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Single Reset CTA */}
        <button
          type="button"
          onClick={() => {
            resetSession();
            navigate('/');
          }}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-borderStrong bg-panel px-2.5 py-1.5 text-caption text-textSecondary hover:border-gold-line hover:text-textPrimary"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">New session</span>
        </button>
      </div>
    </header>
  );
}
