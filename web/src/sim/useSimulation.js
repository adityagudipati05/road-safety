import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

function sectionAt(sections, sM) {
  for (let i = 0; i < sections.length; i += 1) {
    if (sM >= sections[i].start_m && sM <= sections[i].end_m) return sections[i];
  }
  return sections[sections.length - 1] || null;
}

export function safeSpeedFromSpec(section, scenario, useProposed = false) {
  if (!section) return 60;
  const mapRoot = useProposed && section.safe_speed_proposed ? section.safe_speed_proposed : section.safe_speed || {};
  const veh = scenario?.vehicle || 'car';
  const vMap = mapRoot[veh] || mapRoot.car || {};
  const w = scenario?.weather || 'clear';
  const s = scenario?.season || 'dry';
  const hr = Number(scenario?.hour ?? 12);
  const night = hr >= 18 || hr < 6;
  if (w === 'fog') return Number(vMap.fog ?? 45);
  if (w === 'dust') return Number(vMap.dust ?? 50);
  const wet = w === 'rain' || s === 'monsoon';
  const key = (wet ? 'wet_' : 'dry_') + (night ? 'night' : 'day');
  return Number(vMap[key] ?? 60);
}

export function resolveFixFlags(spec, useProposed = false, proposedFixes = null) {
  const installed = new Set(spec?.furniture?.installed || []);
  const pf = new Set(proposedFixes ?? spec?.scenario?.proposed_fixes ?? []);
  const hasProp = Boolean(useProposed) && pf.size > 0;
  return {
    lights: installed.has('street_lit') || (Boolean(useProposed) && (Boolean(spec?.lighting_proposed) || pf.has('street_lighting_village'))),
    studs: Boolean(spec?.furniture?.studs_installed) || (hasProp && (pf.has('solar_studs') || pf.has('reflective_studs') || pf.has('fog_dust_active_studs_and_close_chevrons') || pf.has('speed_step_ladder') || pf.has('glare_anti_glare_and_delineators'))),
    signs: installed.has('has_speed_signs') || (hasProp && (pf.has('speed_signs_and_curve_warning') || pf.has('speed_step_ladder') || pf.has('village_crossing_calming'))),
    chevrons: installed.has('has_chevrons') || (hasProp && (pf.has('chevrons') || pf.has('fog_dust_active_studs_and_close_chevrons'))),
    rumble: installed.has('has_rumble_strips') || (hasProp && (pf.has('rumble_strips') || pf.has('speed_step_ladder') || pf.has('village_crossing_calming'))),
    hfst: Boolean(spec?.hfst_proposed && useProposed) || (hasProp && pf.has('high_friction_surfacing')),
    patched: hasProp && pf.has('pothole_patching'),
    markings: hasProp && pf.has('thermoplastic_markings'),
    shoulderPaved: installed.has('shoulder_paved') || (hasProp && pf.has('shoulder_paving')),
  };
}

export function visibleRangeFromSpec(spec, sM, scenario, useProposed = false, proposedFixes = null) {
  const vis = spec?.visibility || {};
  const flags = resolveFixFlags(spec, useProposed, proposedFixes);
  const w = scenario?.weather || 'clear';
  const s = scenario?.season || 'dry';
  const hr = Number(scenario?.hour ?? 12);
  const night = hr >= 18 || hr < 6;
  const wet = w === 'rain' || s === 'monsoon';
  let base;
  if (w === 'fog') {
    base = Number(vis.fog_m ?? 80);
  } else if (w === 'dust') {
    base = Number(vis.dust_m ?? 90);
  } else if (!night) {
    base = Number(vis.day_clear ?? 220);
  } else {
    const lights = spec?.furniture?.street_lights || [];
    if (flags.lights || lights.some((lp) => Math.abs(sM - lp.at_m) <= 45)) {
      base = Number(vis.lit_m ?? 120);
    } else {
      base = Number(wet ? vis.headlight_m?.rain ?? 40 : vis.headlight_m?.dry ?? 60);
    }
    if (flags.studs && w !== 'fog' && w !== 'dust') {
      base = Math.max(base, Number(vis.stud_guidance_m ?? 90));
    }
  }
  if (night) {
    for (const gz of vis.glare_zones || []) {
      if (sM >= gz.at_m && sM <= gz.at_m + gz.len_m) {
        base *= Number(vis.glare_penalty_factor ?? 0.55);
        break;
      }
    }
  }
  return Math.round(base * 10) / 10;
}

/** Pure deterministic JS reference runner (mirrors engine/sim_reference_run.py for parity tests). */
export function runJsReferenceSimulation(spec, { useProposed = false, proposedFixes = [], overrideLimitKmh = null } = {}) {
  const sections = spec?.sections || [];
  if (!sections.length) return { events: [], summary: { distance_m: 0, duration_s: 0 } };

  const worldLen = Number(spec.world.length_m);
  const scenario = spec.scenario || {};
  const phys = spec.physics || {};
  const drv = spec.driver_profiles?.[scenario.driver || 'compliant'] || {};
  const spdFactor = Number(drv.speed_factor ?? 1.0);
  const flags = resolveFixFlags(spec, useProposed, proposedFixes);
  const dt = Number(phys.dt_reference_s ?? 0.05);
  const g = Number(phys.gravity_mps2 ?? 9.81);
  const wet = scenario.weather === 'rain' || scenario.season === 'monsoon';
  let fEff = Number(wet ? phys.friction.wet : phys.friction.dry);
  if (flags.hfst) {
    fEff += wet ? Number(phys.hfst_wet_friction_bonus ?? 0.04) : 0.01;
  }
  if ((spec.defects?.potholes_per_km || 0) >= 4 && wet && !flags.patched) {
    fEff = Math.max(0.06, fEff - Number(phys.wet_defect_friction_penalty ?? 0.02));
  }
  if (scenario.vehicle === 'two_wheeler' && phys.two_wheeler_gravel_active) {
    fEff = Math.max(0.06, fEff * Number(phys.two_wheeler_gravel_friction_factor ?? 0.70));
  }
  const comfortA = Number(wet ? phys.decel_mps2.wet : phys.decel_mps2.dry);
  const hr = Number(scenario.hour ?? 12);
  const night = hr >= 18 || hr < 6;
  const unlit = !((spec.furniture?.street_lights || []).length > 0 || flags.lights);
  const tr = Number(night && unlit ? phys.reaction_s.unlit : phys.reaction_s.lit);

  const postedLimit = Number(useProposed && overrideLimitKmh != null ? overrideLimitKmh : spec.posted_speed_limit_kmh);
  const hasSigns = flags.signs;
  const cam = spec.furniture?.camera;
  const camRed = cam ? Number(spec.enforcement_cfg?.camera_overspeed_reduction ?? 0.65) : 0;
  const potholes = flags.patched ? [] : [...(spec.defects?.potholes || [])].sort((a, b) => a.at_m - b.at_m);
  let pIdx = 0;

  let sM = 0;
  let vMs = (postedLimit * spdFactor) / 3.6;
  let tS = 0;
  const events = [];
  const cooldowns = {};
  let overSteps = 0;
  let steps = 0;
  let maxOver = 0;
  let hardBrakes = 0;
  let minMargin = 999;

  const emit = (type, message) => {
    if (type !== 'POTHOLE_HIT' && tS - (cooldowns[type] ?? -10) < 3.0) return;
    cooldowns[type] = tS;
    if (type === 'PANIC_BRAKE') hardBrakes += 1;
    events.push({ t_s: Math.round(tS * 10) / 10, s_m: Math.round(sM * 10) / 10, type, message });
  };

  const maxSteps = Math.floor(worldLen / Math.max(vMs, 5) / dt) + 8000;
  while (sM < worldLen && steps < maxSteps) {
    const sec = sectionAt(sections, sM);
    const safeKmh = safeSpeedFromSpec(sec, scenario, useProposed);
    const vKmh = vMs * 3.6;
    const visM = visibleRangeFromSpec(spec, sM, scenario, useProposed, proposedFixes);

    let targetKmh = postedLimit * spdFactor;
    if (cam && Math.abs(sM - cam.at_m) <= (cam.half_len_m || 120)) {
      targetKmh = postedLimit + (targetKmh - postedLimit) * (1 - camRed);
    }
    const lookHorizon = hasSigns ? 260 : visM;
    let aheadTarget = targetKmh;
    for (const cand of sections) {
      const distTo = cand.start_m - sM;
      if (distTo >= -20 && distTo <= lookHorizon && (cand.type === 'curve' || cand.type === 'village')) {
        const cSafe = safeSpeedFromSpec(cand, scenario, useProposed);
        if (hasSigns || distTo <= visM) {
          const reqMs = Math.sqrt(Math.max(0, (cSafe / 3.6) ** 2 + 2 * comfortA * Math.max(0, distTo - vMs * tr * 0.4)));
          aheadTarget = Math.min(aheadTarget, reqMs * 3.6);
        }
      }
    }
    if (hasSigns && (sec?.type === 'curve' || sec?.type === 'village')) {
      aheadTarget = Math.min(aheadTarget, safeKmh);
    } else if (!hasSigns && (sec?.type === 'curve' || sec?.type === 'village') && sM - (sec?.start_m || 0) >= visM * 0.3) {
      aheadTarget = Math.min(aheadTarget, safeKmh);
    }
    const desiredMs = aheadTarget / 3.6;
    const dv = desiredMs - vMs;
    let aLong = 0;
    if (dv < -0.5) {
      const decelReq = Math.min(5.5, Math.abs(dv) / 1.5);
      aLong = -Math.max(comfortA, decelReq);
      if (Math.abs(aLong) >= Number(phys.panic_min ?? 3.5)) emit('PANIC_BRAKE', 'Hard braking');
    } else if (dv > 0.2) {
      aLong = Math.min(scenario.vehicle === 'truck' ? 1.0 : 1.8, dv / 1.5);
    }

    while (pIdx < potholes.length && potholes[pIdx].at_m < sM - 2) pIdx += 1;
    if (pIdx < potholes.length && Math.abs(potholes[pIdx].at_m - sM) <= 2) {
      vMs = Math.max(4, vMs - (Number(spec.road_users?.pothole_speed_dip_kmh ?? 8) / 3.6) * 0.4);
      emit('POTHOLE_HIT', 'Pothole impact');
      pIdx += 1;
    }

    const rM = sec?.radius_m;
    const eFrac = (sec?.superelevation_pct || 0) / 100;
    const aLat = sec?.type === 'curve' && rM ? Math.max(0, (vMs * vMs) / rM - g * eFrac) : 0;
    const gripRatio = Math.sqrt(aLong * aLong + aLat * aLat) / Math.max(g * fEff, 0.5);

    if (vKmh > safeKmh + 1) {
      overSteps += 1;
      maxOver = Math.max(maxOver, Math.round((vKmh - safeKmh) * 10) / 10);
      emit('OVER_SAFE_SPEED', 'Over safe speed');
    }
    if (gripRatio > Number(phys.friction_circle_warn_ratio ?? 0.8)) emit('SKID_RISK', 'High grip usage');
    const stopD = vMs * tr + (vMs * vMs) / (2 * Math.max(comfortA, 0.5));
    const margin = visM - stopD;
    minMargin = Math.min(minMargin, Math.round(margin * 10) / 10);
    if (margin < 0) emit('HEADLIGHT_OVERRUN', 'Stopping exceeds visibility');

    vMs = Math.max(4, vMs + aLong * dt);
    sM += vMs * dt;
    tS += dt;
    steps += 1;
  }

  return {
    events,
    summary: {
      distance_m: Math.round(worldLen),
      duration_s: Math.round(tS * 10) / 10,
      pct_time_over_safe_speed: Math.round((overSteps / Math.max(steps, 1)) * 1000) / 10,
      max_overspeed_kmh: maxOver,
      hard_brake_count: hardBrakes,
      min_stopping_margin_m: minMargin < 990 ? minMargin : 0,
    },
  };
}

export function computeCameraWindow({
  worldLen,
  cameraMode = 'follow',
  zoom = 1,
  curSM = 0,
  propSM = 0,
  cameraLock = 'synced',
  isProposedPane = false,
}) {
  const len = Math.max(1, Number(worldLen || 1));
  if (cameraMode === 'overview') {
    return { winStart: 0, winEnd: len, span: len, anchorSM: curSM };
  }
  const span = Math.max(90, Math.min(len, 210 / Math.max(0.5, Number(zoom || 1))));
  let anchorSM = Number(curSM || 0);
  if (cameraLock === 'leader') {
    anchorSM = Math.max(Number(curSM || 0), Number(propSM || 0));
  } else if (cameraLock === 'independent') {
    anchorSM = isProposedPane ? Number(propSM || 0) : Number(curSM || 0);
  }
  const winStart = Math.max(0, Math.min(Math.max(0, len - span), anchorSM - span * 0.25));
  const winEnd = Math.min(len, winStart + span);
  return { winStart, winEnd, span, anchorSM };
}

export function resetDualRuns(simState, propState, spec, newSM = 0) {
  const worldLen = Number(spec?.world?.length_m || 0);
  const driverKey = spec?.scenario?.driver || 'compliant';
  const spdFactor = Number(spec?.driver_profiles?.[driverKey]?.speed_factor ?? 1.0);
  const spd = (Number(spec?.posted_speed_limit_kmh ?? 0) * spdFactor) / 3.6;
  const clampedM = Math.max(0, Math.min(worldLen > 0 ? worldLen : Math.max(0, newSM), newSM));
  simState.sM = clampedM;
  simState.vMs = spd;
  propState.sM = clampedM;
  propState.vMs = spd;
  if (newSM === 0) {
    simState.tS = 0;
    propState.tS = 0;
  }
  return { sM: clampedM, tS: simState.tS };
}

export function stepDualStates(simState, propState, integrateFn, { subSteps = 20, dt = 0.05 } = {}) {
  let curSnap = null;
  let propSnap = null;
  for (let i = 0; i < subSteps; i += 1) {
    curSnap = integrateFn(simState, dt, false);
    propSnap = integrateFn(propState, dt, true);
  }
  return { curSnap, propSnap };
}

export function computeLiveDeltas(curTel, propTel) {
  if (!curTel || !propTel) return [];
  const candidates = [
    {
      key: 'safeKmh',
      label: 'Safe Speed',
      before: curTel.safeKmh ?? 0,
      after: propTel.safeKmh ?? 0,
      unit: ' km/h',
      higherIsBetter: true,
    },
    {
      key: 'vKmh',
      label: 'Speed',
      before: curTel.vKmh ?? 0,
      after: propTel.vKmh ?? 0,
      unit: ' km/h',
      higherIsBetter: false,
    },
    {
      key: 'visM',
      label: 'Visibility',
      before: curTel.visM ?? 0,
      after: propTel.visM ?? 0,
      unit: ' m',
      higherIsBetter: true,
    },
    {
      key: 'stopDistM',
      label: 'Stopping Dist',
      before: curTel.stopDistM ?? 0,
      after: propTel.stopDistM ?? 0,
      unit: ' m',
      higherIsBetter: false,
    },
    {
      key: 'gripRatio',
      label: 'Grip Usage',
      before: curTel.gripRatio ?? 0,
      after: propTel.gripRatio ?? 0,
      unit: '%',
      higherIsBetter: false,
    },
  ];
  const scored = candidates
    .map((c) => {
      const delta = Math.round((Number(c.after) - Number(c.before)) * 10) / 10;
      const absNorm = Math.abs(delta) / Math.max(1, Math.abs(Number(c.before)));
      const improved = c.higherIsBetter ? delta > 0 : delta < 0;
      const worsened = c.higherIsBetter ? delta < 0 : delta > 0;
      return { ...c, delta, absNorm, improved, worsened };
    })
    .filter((c) => c.delta !== 0);
  scored.sort((a, b) => b.absNorm - a.absNorm || Math.abs(b.delta) - Math.abs(a.delta));
  return scored.slice(0, 4);
}

export function getScenarioResetKey(spec) {
  if (!spec) return '';
  const sc = spec.scenario || {};
  return [spec.case_id || '', sc.vehicle || '', sc.hour ?? '', sc.weather || '', sc.season || ''].join('|');
}

export function useSimulation(spec, { proposedFixes = [], overrideLimitKmh = null, viewMode = 'current', cameraLock = 'synced' } = {}) {
  const prefersReduced =
    typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const [playing, setPlaying] = useState(!prefersReduced);
  const [speedMult, setSpeedMult] = useState(1);
  const [cameraMode, setCameraMode] = useState('follow');
  const [zoom, setZoom] = useState(1);
  const makeInitTel = useCallback(
    () => ({
      sM: 0,
      vKmh: Number(spec?.posted_speed_limit_kmh ?? 0),
      safeKmh: Number(spec?.posted_speed_limit_kmh ?? 0),
      visM: 60,
      stopDistM: 40,
      reactionDistM: 20,
      brakingDistM: 20,
      aLong: 0,
      aLat: 0,
      gripRatio: 0,
      section: null,
      nextHazard: null,
      overSafe: false,
      overLimit: false,
      skidWarn: false,
      rolloverWarn: false,
      swerveOffsetM: 0,
      tS: 0,
    }),
    [spec]
  );

  const [curTelemetry, setCurTelemetry] = useState(makeInitTel);
  const [propTelemetry, setPropTelemetry] = useState(makeInitTel);
  const [liveMsg, setLiveMsg] = useState('');
  const [events, setEvents] = useState(spec?.reference_run?.events || []);

  const initVms = (Number(spec?.posted_speed_limit_kmh ?? 0) * (spec?.driver_profiles?.[spec?.scenario?.driver || 'compliant']?.speed_factor ?? 1.0)) / 3.6;
  const simRef = useRef({ sM: 0, vMs: initVms, tS: 0, swerveUntil: 0, lastNarration: 0, lastHud: 0 });
  const propRef = useRef({ sM: 0, vMs: initVms, tS: 0, swerveUntil: 0 });
  const specRef = useRef(spec);
  specRef.current = spec;

  const hazards = useMemo(() => {
    if (!spec) return [];
    const list = [];
    for (const s of spec.sections || []) {
      if (s.type === 'curve' || s.type === 'village') list.push({ m: s.start_m, label: s.type === 'curve' ? 'Curve' : 'Village crossing' });
    }
    for (const j of spec.furniture?.junctions || []) list.push({ m: j.at_m, label: j.label });
    if (spec.defects?.potholes?.length) list.push({ m: spec.defects.potholes[0].at_m, label: 'Potholes' });
    return list.sort((a, b) => a.m - b.m);
  }, [spec]);

  const integrateState = useCallback(
    (st, dtStep, useProp) => {
      const sp = specRef.current;
      if (!sp?.sections?.length) return makeInitTel();
      const worldLen = Number(sp.world.length_m);
      const scenario = sp.scenario || {};
      const phys = sp.physics || {};
      const drv = sp.driver_profiles?.[scenario.driver || 'compliant'] || {};
      const spdFactor = Number(drv.speed_factor ?? 1.0);
      const g = Number(phys.gravity_mps2 ?? 9.81);
      const wet = scenario.weather === 'rain' || scenario.season === 'monsoon';
      const flags = resolveFixFlags(sp, useProp, proposedFixes);
      let fEff = Number(wet ? phys.friction.wet : phys.friction.dry);
      if (flags.hfst) fEff += wet ? Number(phys.hfst_wet_friction_bonus ?? 0.04) : 0.01;
      if ((sp.defects?.potholes_per_km || 0) >= 4 && wet && !flags.patched) {
        fEff = Math.max(0.06, fEff - Number(phys.wet_defect_friction_penalty ?? 0.02));
      }
      if (scenario.vehicle === 'two_wheeler' && phys.two_wheeler_gravel_active) {
        fEff = Math.max(0.06, fEff * Number(phys.two_wheeler_gravel_friction_factor ?? 0.70));
      }
      const comfortA = Number(wet ? phys.decel_mps2.wet : phys.decel_mps2.dry);
      const hr = Number(scenario.hour ?? 12);
      const night = hr >= 18 || hr < 6;
      const unlit = !((sp.furniture?.street_lights || []).length > 0 || flags.lights);
      const tr = Number(night && unlit ? phys.reaction_s.unlit : phys.reaction_s.lit);
      const postedLimit = Number(useProp && overrideLimitKmh != null ? overrideLimitKmh : sp.posted_speed_limit_kmh);
      const hasSigns = flags.signs;

      const sec = sectionAt(sp.sections, st.sM);
      const safeKmh = safeSpeedFromSpec(sec, scenario, useProp);
      const vKmh = st.vMs * 3.6;
      const visM = visibleRangeFromSpec(sp, st.sM, scenario, useProp, proposedFixes);

      let targetKmh = postedLimit * spdFactor;
      const cam = sp.furniture?.camera;
      if (cam && Math.abs(st.sM - cam.at_m) <= (cam.half_len_m || 120)) {
        const camRed = Number(sp.enforcement_cfg?.camera_overspeed_reduction ?? 0.65);
        targetKmh = postedLimit + (targetKmh - postedLimit) * (1 - camRed);
      }
      const lookHorizon = hasSigns ? 260 : visM;
      let aheadTarget = targetKmh;
      for (const cand of sp.sections) {
        const distTo = cand.start_m - st.sM;
        if (distTo >= -20 && distTo <= lookHorizon && (cand.type === 'curve' || cand.type === 'village')) {
          const cSafe = safeSpeedFromSpec(cand, scenario, useProp);
          if (hasSigns || distTo <= visM) {
            const reqMs = Math.sqrt(Math.max(0, (cSafe / 3.6) ** 2 + 2 * comfortA * Math.max(0, distTo - st.vMs * tr * 0.4)));
            aheadTarget = Math.min(aheadTarget, reqMs * 3.6);
          }
        }
      }
      if (hasSigns && (sec?.type === 'curve' || sec?.type === 'village')) {
        aheadTarget = Math.min(aheadTarget, safeKmh);
      } else if (!hasSigns && (sec?.type === 'curve' || sec?.type === 'village') && st.sM - (sec?.start_m || 0) >= visM * 0.3) {
        aheadTarget = Math.min(aheadTarget, safeKmh);
      }

      const dv = aheadTarget / 3.6 - st.vMs;
      let aLong = 0;
      if (dv < -0.5) aLong = -Math.max(comfortA, Math.min(5.5, Math.abs(dv) / 1.5));
      else if (dv > 0.2) aLong = Math.min(scenario.vehicle === 'truck' ? 1.0 : 1.8, dv / 1.5);

      if (dtStep > 0 && !flags.patched) {
        for (const ph of sp.defects?.potholes || []) {
          if (Math.abs(ph.at_m - st.sM) <= 1.2) {
            st.vMs = Math.max(4, st.vMs - 0.8);
            st.swerveUntil = st.tS + 0.6;
          }
        }
      }

      const rM = sec?.radius_m;
      const eFrac = (sec?.superelevation_pct || 0) / 100;
      const aLat = sec?.type === 'curve' && rM ? Math.max(0, (st.vMs * st.vMs) / rM - g * eFrac) : 0;
      const gripRatio = Math.sqrt(aLong * aLong + aLat * aLat) / Math.max(g * fEff, 0.5);

      if (dtStep > 0) {
        st.vMs = Math.max(4, st.vMs + aLong * dtStep);
        st.sM += st.vMs * dtStep;
        st.tS += dtStep;
        if (st.sM >= worldLen) {
          st.sM = 0;
          st.vMs = (postedLimit * spdFactor) / 3.6;
        }
      }

      const reactionDistM = st.vMs * tr;
      const brakingDistM = (st.vMs * st.vMs) / (2 * Math.max(comfortA, 0.5));
      const nextHz = hazards.find((h) => h.m > st.sM) || null;
      return {
        sM: Math.round(st.sM),
        vKmh: Math.round(st.vMs * 3.6),
        safeKmh,
        visM,
        stopDistM: Math.round(reactionDistM + brakingDistM),
        reactionDistM: Math.round(reactionDistM),
        brakingDistM: Math.round(brakingDistM),
        aLong: Math.round(aLong * 100) / 100,
        aLat: Math.round(aLat * 100) / 100,
        gripRatio: Math.round(gripRatio * 100),
        section: sec,
        nextHazard: nextHz ? { ...nextHz, dist_m: Math.max(0, Math.round(nextHz.m - st.sM)) } : null,
        overSafe: vKmh > safeKmh + 1,
        overLimit: vKmh > postedLimit + 2,
        skidWarn: gripRatio > Number(phys.friction_circle_warn_ratio ?? 0.8),
        rolloverWarn: scenario.vehicle === 'truck' && rM && aLat / g > Number(phys.truck_rollover_lat_g ?? 0.35),
        swerveOffsetM: st.tS < st.swerveUntil && !prefersReduced ? 0.65 : 0,
        tS: Math.round(st.tS * 10) / 10,
      };
    },
    [hazards, proposedFixes, overrideLimitKmh, prefersReduced, makeInitTel]
  );

  const updateNarration = useCallback(
    (curSnap, propSnap) => {
      if (viewMode === 'split') {
        setLiveMsg(
          `Before: ${curSnap.vKmh} km/h (safe ${curSnap.safeKmh} km/h) at ${curSnap.sM} m. After: ${propSnap.vKmh} km/h (safe ${propSnap.safeKmh} km/h) at ${propSnap.sM} m.`
        );
      } else {
        const activeSnap = viewMode === 'proposed' ? propSnap : curSnap;
        const msg = activeSnap.nextHazard
          ? `Approaching ${activeSnap.nextHazard.label} in ${activeSnap.nextHazard.dist_m} m, safe speed ${activeSnap.safeKmh} km/h, doing ${activeSnap.vKmh} km/h.`
          : `Section ${activeSnap.section?.label || ''}, safe speed ${activeSnap.safeKmh} km/h, doing ${activeSnap.vKmh} km/h.`;
        setLiveMsg(msg);
      }
    },
    [viewMode]
  );

  const resetTo = useCallback(
    (newSM = 0) => {
      const sp = specRef.current;
      if (!sp) return;
      resetDualRuns(simRef.current, propRef.current, sp, newSM);
      const curSnap = integrateState(simRef.current, 0, false);
      const propSnap = integrateState(propRef.current, 0, true);
      setCurTelemetry(curSnap);
      setPropTelemetry(propSnap);
      updateNarration(curSnap, propSnap);
    },
    [integrateState, updateNarration]
  );

  const resetToRef = useRef(resetTo);
  resetToRef.current = resetTo;
  const resetKey = getScenarioResetKey(spec);
  const prevResetKeyRef = useRef('');

  useEffect(() => {
    if (!resetKey) return;
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      resetToRef.current(0);
    } else {
      // Spec updated (e.g. toggling fixes or speed limit): preserve sM and clock, refresh telemetry
      setCurTelemetry(integrateState(simRef.current, 0, false));
      setPropTelemetry(integrateState(propRef.current, 0, true));
    }
    setEvents(specRef.current?.reference_run?.events || []);
  }, [resetKey, spec, integrateState]);

  const jumpNextHazard = useCallback(() => {
    if (!hazards.length) return;
    const cur = simRef.current.sM + 5;
    const next = hazards.find((h) => h.m > cur) || hazards[0];
    resetTo(Math.max(0, next.m - 40));
  }, [hazards, resetTo]);

  const stepPhysicsOnce = useCallback(
    (dtStep) => {
      if (!specRef.current?.sections?.length) return;
      const curSnapshot = integrateState(simRef.current, dtStep, false);
      const propSnapshot = integrateState(propRef.current, dtStep, true);
      const nowMs = performance.now();
      if (nowMs - simRef.current.lastHud > 120) {
        simRef.current.lastHud = nowMs;
        setCurTelemetry(curSnapshot);
        setPropTelemetry(propSnapshot);
      }
      if (nowMs - simRef.current.lastNarration > 2000) {
        simRef.current.lastNarration = nowMs;
        updateNarration(curSnapshot, propSnapshot);
      }
    },
    [integrateState, updateNarration]
  );

  const stepForward = useCallback(() => {
    if (!specRef.current?.sections?.length) return;
    const dt = Number(specRef.current?.physics?.dt_reference_s ?? 0.05);
    const { curSnap, propSnap } = stepDualStates(simRef.current, propRef.current, integrateState, { subSteps: 24, dt });
    if (curSnap && propSnap) {
      setCurTelemetry(curSnap);
      setPropTelemetry(propSnap);
      updateNarration(curSnap, propSnap);
    }
  }, [integrateState, updateNarration]);

  const stepBackward = useCallback(() => {
    if (!specRef.current?.sections?.length) return;
    simRef.current.sM = Math.max(0, simRef.current.sM - 25);
    propRef.current.sM = Math.max(0, propRef.current.sM - 25);
    simRef.current.tS = Math.max(0, simRef.current.tS - 1.2);
    propRef.current.tS = simRef.current.tS;
    const curSnap = integrateState(simRef.current, 0, false);
    const propSnap = integrateState(propRef.current, 0, true);
    setCurTelemetry(curSnap);
    setPropTelemetry(propSnap);
    updateNarration(curSnap, propSnap);
  }, [integrateState, updateNarration]);

  useEffect(() => {
    let rafId = 0;
    let last = performance.now();
    const dt = Number(spec?.physics?.dt_frontend_s ?? 1 / 60);
    const loop = (now) => {
      const elapsed = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (playing && !prefersReduced) {
        const subSteps = Math.max(1, Math.round((elapsed * speedMult) / dt));
        const capped = Math.min(subSteps, 12);
        for (let i = 0; i < capped; i += 1) {
          stepPhysicsOnce(dt);
        }
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [playing, speedMult, stepPhysicsOnce, spec, prefersReduced]);

  const activeTelemetry = viewMode === 'proposed' ? propTelemetry : curTelemetry;

  return {
    playing,
    setPlaying,
    speedMult,
    setSpeedMult,
    cameraMode,
    setCameraMode,
    zoom,
    setZoom,
    cameraLock,
    telemetry: activeTelemetry,
    splitTelemetry: { current: curTelemetry, proposed: propTelemetry },
    simRef,
    propRef,
    liveMsg,
    events,
    hazards,
    resetTo,
    jumpNextHazard,
    stepForward,
    stepBackward,
    prefersReduced,
  };
}
