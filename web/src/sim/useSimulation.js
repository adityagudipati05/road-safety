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

export function useSimulation(spec, { proposedFixes = [], overrideLimitKmh = null, viewMode = 'current' } = {}) {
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

  const resetTo = useCallback(
    (newSM = 0) => {
      const spd = (Number(spec?.posted_speed_limit_kmh ?? 0) * (spec?.driver_profiles?.[spec?.scenario?.driver || 'compliant']?.speed_factor ?? 1.0)) / 3.6;
      const clampedM = Math.max(0, Math.min(Number(spec?.world?.length_m || 1500), newSM));
      simRef.current.sM = clampedM;
      simRef.current.vMs = spd;
      propRef.current.sM = clampedM;
      propRef.current.vMs = spd;
      if (newSM === 0) {
        simRef.current.tS = 0;
        propRef.current.tS = 0;
      }
      setCurTelemetry((prev) => ({ ...prev, sM: clampedM }));
      setPropTelemetry((prev) => ({ ...prev, sM: clampedM }));
    },
    [spec]
  );

  useEffect(() => {
    resetTo(0);
    setEvents(spec?.reference_run?.events || []);
  }, [spec?.case_id, spec?.scenario?.vehicle, spec?.scenario?.hour, spec?.scenario?.weather, spec?.scenario?.season, resetTo]);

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

  const jumpNextHazard = useCallback(() => {
    if (!hazards.length) return;
    const cur = simRef.current.sM + 5;
    const next = hazards.find((h) => h.m > cur) || hazards[0];
    resetTo(Math.max(0, next.m - 40));
  }, [hazards, resetTo]);

  const integrateState = useCallback(
    (st, dtStep, useProp) => {
      const worldLen = Number(spec.world.length_m);
      const scenario = spec.scenario || {};
      const phys = spec.physics || {};
      const drv = spec.driver_profiles?.[scenario.driver || 'compliant'] || {};
      const spdFactor = Number(drv.speed_factor ?? 1.0);
      const g = Number(phys.gravity_mps2 ?? 9.81);
      const wet = scenario.weather === 'rain' || scenario.season === 'monsoon';
      const flags = resolveFixFlags(spec, useProp, proposedFixes);
      let fEff = Number(wet ? phys.friction.wet : phys.friction.dry);
      if (flags.hfst) fEff += wet ? Number(phys.hfst_wet_friction_bonus ?? 0.04) : 0.01;
      if ((spec.defects?.potholes_per_km || 0) >= 4 && wet && !flags.patched) {
        fEff = Math.max(0.06, fEff - Number(phys.wet_defect_friction_penalty ?? 0.02));
      }
      const comfortA = Number(wet ? phys.decel_mps2.wet : phys.decel_mps2.dry);
      const hr = Number(scenario.hour ?? 12);
      const night = hr >= 18 || hr < 6;
      const unlit = !((spec.furniture?.street_lights || []).length > 0 || flags.lights);
      const tr = Number(night && unlit ? phys.reaction_s.unlit : phys.reaction_s.lit);
      const postedLimit = Number(useProp && overrideLimitKmh != null ? overrideLimitKmh : spec.posted_speed_limit_kmh);
      const hasSigns = flags.signs;

      const sec = sectionAt(spec.sections, st.sM);
      const safeKmh = safeSpeedFromSpec(sec, scenario, useProp);
      const vKmh = st.vMs * 3.6;
      const visM = visibleRangeFromSpec(spec, st.sM, scenario, useProp, proposedFixes);

      let targetKmh = postedLimit * spdFactor;
      const cam = spec.furniture?.camera;
      if (cam && Math.abs(st.sM - cam.at_m) <= (cam.half_len_m || 120)) {
        const camRed = Number(spec.enforcement_cfg?.camera_overspeed_reduction ?? 0.65);
        targetKmh = postedLimit + (targetKmh - postedLimit) * (1 - camRed);
      }
      const lookHorizon = hasSigns ? 260 : visM;
      let aheadTarget = targetKmh;
      for (const cand of spec.sections) {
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

      if (!flags.patched) {
        for (const ph of spec.defects?.potholes || []) {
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

      st.vMs = Math.max(4, st.vMs + aLong * dtStep);
      st.sM += st.vMs * dtStep;
      st.tS += dtStep;
      if (st.sM >= worldLen) {
        st.sM = 0;
        st.vMs = (postedLimit * spdFactor) / 3.6;
      }

      const reactionDistM = st.vMs * tr;
      const brakingDistM = (st.vMs * st.vMs) / (2 * Math.max(comfortA, 0.5));
      const nextHz = hazards.find((h) => h.m > st.sM) || null;
      return {
        sM: Math.round(st.sM),
        vKmh: Math.round(vKmh),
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
    [spec, hazards, proposedFixes, overrideLimitKmh, prefersReduced]
  );

  const stepPhysicsOnce = useCallback(
    (dtStep) => {
      if (!spec?.sections?.length) return;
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
        const activeSnap = viewMode === 'proposed' ? propSnapshot : curSnapshot;
        const msg = activeSnap.nextHazard
          ? `Approaching ${activeSnap.nextHazard.label} in ${activeSnap.nextHazard.dist_m} m, safe speed ${activeSnap.safeKmh} km/h, doing ${activeSnap.vKmh} km/h.`
          : `Section ${activeSnap.section?.label || ''}, safe speed ${activeSnap.safeKmh} km/h, doing ${activeSnap.vKmh} km/h.`;
        setLiveMsg(msg);
      }
    },
    [spec, integrateState, viewMode]
  );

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
    telemetry: activeTelemetry,
    splitTelemetry: { current: curTelemetry, proposed: propTelemetry },
    simRef,
    liveMsg,
    events,
    hazards,
    resetTo,
    jumpNextHazard,
    stepForward: () => resetTo(simRef.current.sM + 25),
    stepBackward: () => resetTo(simRef.current.sM - 25),
    prefersReduced,
  };
}
