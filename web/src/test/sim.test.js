import { describe, expect, it } from 'vitest';
import {
  computeCameraWindow,
  getScenarioResetKey,
  resetDualRuns,
  runJsReferenceSimulation,
  safeSpeedFromSpec,
  stepDualStates,
  visibleRangeFromSpec,
} from '../sim/useSimulation.js';

const TEST_SPEC = {
  case_id: 'spec_test_01',
  posted_speed_limit_kmh: 80,
  world: { length_m: 1200 },
  sections: [
    {
      id: 's1',
      type: 'straight',
      start_m: 0,
      end_m: 500,
      radius_m: null,
      superelevation_pct: null,
      safe_speed: { car: { dry_day: 80, dry_night: 75, wet_day: 65, wet_night: 60, fog: 65 }, truck: { dry_day: 70, dry_night: 65, wet_day: 55, wet_night: 50, fog: 55 } },
    },
    {
      id: 's2',
      type: 'curve',
      start_m: 500,
      end_m: 800,
      radius_m: 140,
      superelevation_pct: 4,
      safe_speed: { car: { dry_day: 55, dry_night: 50, wet_day: 45, wet_night: 40, fog: 40 }, truck: { dry_day: 50, dry_night: 45, wet_day: 40, wet_night: 35, fog: 35 } },
    },
    {
      id: 's3',
      type: 'straight',
      start_m: 800,
      end_m: 1200,
      radius_m: null,
      superelevation_pct: null,
      safe_speed: { car: { dry_day: 80, dry_night: 75, wet_day: 65, wet_night: 60, fog: 65 }, truck: { dry_day: 70, dry_night: 65, wet_day: 55, wet_night: 50, fog: 55 } },
    },
  ],
  furniture: { installed: [], street_lights: [], studs_installed: false },
  defects: { potholes_per_km: 5, potholes: [{ id: 'p1', at_m: 300, size_cm: 35 }, { id: 'p2', at_m: 620, size_cm: 40 }] },
  road_users: { pothole_speed_dip_kmh: 8 },
  visibility: { day_clear: 220, fog_m: 80, dust_m: 90, lit_m: 120, stud_guidance_m: 90, headlight_m: { dry: 60, rain: 40 }, glare_zones: [] },
  physics: {
    dt_reference_s: 0.05,
    gravity_mps2: 9.81,
    friction: { dry: 0.15, wet: 0.10 },
    decel_mps2: { dry: 1.2, wet: 0.8 },
    reaction_s: { lit: 2.0, unlit: 2.5 },
    panic_min: 3.5,
    friction_circle_warn_ratio: 0.8,
  },
  driver_profiles: { compliant: { speed_factor: 1.0 }, overspeed: { speed_factor: 1.2 } },
  scenario: { vehicle: 'truck', hour: 22, weather: 'rain', season: 'monsoon', driver: 'overspeed' },
};

describe('Simulation v2 JS integrator & parity', () => {
  it('resolves safe speed & visibility from spec without duplicated physics', () => {
    const curve = TEST_SPEC.sections[1];
    expect(safeSpeedFromSpec(curve, TEST_SPEC.scenario)).toBe(35);
    expect(visibleRangeFromSpec(TEST_SPEC, 100, TEST_SPEC.scenario)).toBe(40);
  });

  it('produces deterministic events including pothole hits and headlight overruns', () => {
    const r1 = runJsReferenceSimulation(TEST_SPEC);
    const r2 = runJsReferenceSimulation(TEST_SPEC);
    expect(r1.summary).toEqual(r2.summary);
    expect(r1.summary.distance_m).toBe(1200);
    expect(r1.events.some((e) => e.type === 'POTHOLE_HIT')).toBe(true);
    expect(r1.events.some((e) => e.type === 'HEADLIGHT_OVERRUN')).toBe(true);
  });

  it('shares the exact same start sM and tS across Before and After runs on reset/replay', () => {
    const curState = { sM: 420, vMs: 12, tS: 19.5 };
    const propState = { sM: 390, vMs: 10, tS: 19.5 };
    resetDualRuns(curState, propState, TEST_SPEC, 0);
    expect(curState.sM).toBe(0);
    expect(propState.sM).toBe(0);
    expect(curState.tS).toBe(0);
    expect(propState.tS).toBe(0);

    resetDualRuns(curState, propState, TEST_SPEC, 250);
    expect(curState.sM).toBe(250);
    expect(propState.sM).toBe(250);
    expect(curState.tS).toBe(propState.tS);
  });

  it('advances both Before and After runs together when stepping', () => {
    const curState = { sM: 100, vMs: 20, tS: 5 };
    const propState = { sM: 100, vMs: 18, tS: 5 };
    const integrateMock = (st, dt, isProp) => {
      st.sM += (isProp ? 14 : 20) * dt;
      st.tS += dt;
      return { sM: Math.round(st.sM), tS: st.tS, vKmh: Math.round((isProp ? 14 : 20) * 3.6) };
    };
    const { curSnap, propSnap } = stepDualStates(curState, propState, integrateMock, { subSteps: 10, dt: 0.1 });
    expect(curSnap.sM).toBeGreaterThan(100);
    expect(propSnap.sM).toBeGreaterThan(100);
    expect(curState.tS).toBeCloseTo(6.0, 5);
    expect(propState.tS).toBeCloseTo(6.0, 5);
  });

  it('keeps scenario reset key unchanged when fixes or view toggle change so sM is not reset', () => {
    const specInitial = { ...TEST_SPEC, furniture: { ...TEST_SPEC.furniture, proposed: [{ id: 'chevrons' }] } };
    const specAfterFixToggle = {
      ...TEST_SPEC,
      furniture: { ...TEST_SPEC.furniture, proposed: [{ id: 'chevrons' }, { id: 'solar_studs' }] },
      posted_speed_limit_proposed_kmh: 60,
    };
    expect(getScenarioResetKey(specInitial)).toBe(getScenarioResetKey(specAfterFixToggle));
  });

  it('produces identical winStart and winEnd for both panes when Synced camera lock is active', () => {
    const left = computeCameraWindow({
      worldLen: 1200,
      cameraMode: 'follow',
      zoom: 1,
      curSM: 450,
      propSM: 380,
      cameraLock: 'synced',
      isProposedPane: false,
    });
    const right = computeCameraWindow({
      worldLen: 1200,
      cameraMode: 'follow',
      zoom: 1,
      curSM: 450,
      propSM: 380,
      cameraLock: 'synced',
      isProposedPane: true,
    });
    expect(left.winStart).toBe(right.winStart);
    expect(left.winEnd).toBe(right.winEnd);

    const indRight = computeCameraWindow({
      worldLen: 1200,
      cameraMode: 'follow',
      zoom: 1,
      curSM: 450,
      propSM: 380,
      cameraLock: 'independent',
      isProposedPane: true,
    });
    expect(indRight.winStart).not.toBe(left.winStart);
  });
});
