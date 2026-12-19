import { describe, expect, it } from 'vitest';
import { computeNavTabs, computeStepperSteps } from '../components/Navbar.jsx';
import { buildCompactKpiStrip, resolveSimPanelGroup, SIM_PANEL_TABS } from '../sim/DriveSimulation.jsx';

describe('Header stepper state logic', () => {
  it('marks Describe current and Steps 2-6 locked in empty state', () => {
    const steps = computeStepperSteps({ pathname: '/', activeCaseId: null, scored: false, readiness: {} });
    expect(steps.map((s) => `${s.num}:${s.label}`)).toEqual([
      '1:Describe',
      '2:Risk',
      '3:Fix',
      '4:Speed',
      '5:Plan',
      '6:Simulate',
    ]);
    expect(steps[0].state).toBe('current');
    expect(steps.slice(1).every((s) => s.state === 'locked')).toBe(true);
  });

  it('marks Describe done and Risk current when scored with unlocked sections', () => {
    const readiness = {
      twin: { status: 'ready' },
      safe_speed: { status: 'ready' },
      simulation: { status: 'ready' },
    };
    const steps = computeStepperSteps({ pathname: '/', hash: '', activeCaseId: 'c1', scored: true, readiness });
    expect(steps.map((s) => s.state)).toEqual(['done', 'current', 'done', 'done', 'done', 'done']);
  });

  it('tracks hash focus and locked sections accurately', () => {
    const readiness = {
      twin: { status: 'ready' },
      safe_speed: { status: 'locked' },
      simulation: { status: 'locked' },
    };
    const steps = computeStepperSteps({ pathname: '/', hash: '#sec-fix', activeCaseId: 'c1', scored: true, readiness });
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'current', 'locked', 'done', 'locked']);
  });

  it('marks Simulate current and earlier ready steps done on /simulation', () => {
    const readiness = {
      twin: { status: 'ready' },
      safe_speed: { status: 'ready' },
      simulation: { status: 'ready' },
    };
    const steps = computeStepperSteps({ pathname: '/simulation', activeCaseId: 'c1', scored: true, readiness });
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'done', 'current']);
  });

  it('consolidates steps 1-5 into one Assess & Plan navbar tab alongside Simulate', () => {
    const emptyTabs = computeNavTabs({ pathname: '/', activeCaseId: null, scored: false, readiness: {} });
    expect(emptyTabs.map((t) => `${t.stepsLabel}:${t.label}:${t.state}`)).toEqual([
      '1–5:Assess & Plan:current',
      '6:Simulate:locked',
    ]);

    const simTabs = computeNavTabs({
      pathname: '/simulation',
      activeCaseId: 'c1',
      scored: true,
      readiness: { simulation: { status: 'ready' } },
    });
    expect(simTabs.map((t) => `${t.stepsLabel}:${t.label}:${t.state}`)).toEqual([
      '1–5:Assess & Plan:done',
      '6:Simulate:current',
    ]);
  });
});

describe('Simulation segmented panels & Before -> After KPI strip', () => {
  it('defines the 4 segmented panel groups and falls back to hazards for unknown ids', () => {
    expect(SIM_PANEL_TABS.map((t) => t.label)).toEqual(['Hazards', 'Stopping & grip', 'Risk', 'Report']);
    expect(resolveSimPanelGroup('stopping')).toBe('stopping');
    expect(resolveSimPanelGroup('risk')).toBe('risk');
    expect(resolveSimPanelGroup('report')).toBe('report');
    expect(resolveSimPanelGroup('invalid')).toBe('hazards');
  });

  it('computes the 4 Before -> After KPI strip metrics with directional delta flags', () => {
    const cur = { stopDistM: 290, safeKmh: 45, gripRatio: 120, vKmh: 72 };
    const prop = { stopDistM: 210, safeKmh: 55, gripRatio: 78, vKmh: 60 };
    const rows = buildCompactKpiStrip(cur, prop);
    expect(rows.map((r) => r.label)).toEqual(['Stopping distance', 'Safe speed', 'Grip use', 'Speed']);
    expect(rows[0]).toMatchObject({ before: 290, after: 210, delta: -80, improved: true });
    expect(rows[1]).toMatchObject({ before: 45, after: 55, delta: 10, improved: true });
    expect(rows[2]).toMatchObject({ before: 120, after: 78, delta: -42, improved: true });
    expect(rows[3]).toMatchObject({ before: 72, after: 60, delta: -12, improved: true });
  });
});
