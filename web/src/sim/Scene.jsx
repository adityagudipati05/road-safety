import React, { useEffect, useRef } from 'react';
import { computeCameraWindow, resolveFixFlags, visibleRangeFromSpec } from './useSimulation.js';

function readPalette() {
  const cs = typeof window !== 'undefined' ? getComputedStyle(document.documentElement) : null;
  const g = (k, fb) => (cs ? cs.getPropertyValue(k).trim() || fb : fb);
  return {
    bg: g('--panel-inset', 'black'),
    panel: g('--panel', 'gray'),
    asphalt: g('--canvas-asphalt', 'dimgray'),
    shoulder: g('--canvas-shoulder', 'saddlebrown'),
    border: g('--border-strong', 'gray'),
    text: g('--text', 'white'),
    muted: g('--text-muted', 'silver'),
    gold: g('--gold', 'gold'),
    goldSoft: g('--gold-soft', 'gold'),
    amber: g('--amber-ink', 'yellow'),
    amberSoft: g('--amber-soft', 'yellow'),
    teal: g('--teal', 'teal'),
    tealSoft: g('--teal-soft', 'teal'),
    blue: g('--blue', 'deepskyblue'),
    blueSoft: g('--blue-soft', 'deepskyblue'),
    orange: g('--orange', 'orange'),
    pink: g('--pink', 'hotpink'),
    violet: g('--violet', 'violet'),
    red: g('--red', 'red'),
    redSoft: g('--red-soft', 'red'),
  };
}

function drawWorldStrip(
  ctx,
  w,
  h,
  pal,
  spec,
  telemetry,
  {
    cameraMode,
    zoom,
    layers,
    isProposed,
    proposedFixes = [],
    prefersReduced,
    cameraLock = 'synced',
    curTelemetry = null,
    propTelemetry = null,
    showGhost = false,
  }
) {
  const sM = telemetry.sM || 0;
  const worldLen = Number(spec.world?.length_m || 1500);
  const scenario = spec.scenario || {};
  const hour = Number(scenario.hour ?? 12);
  const isNight = hour >= 18 || hour < 6;
  const wet = scenario.weather === 'rain' || scenario.season === 'monsoon';
  const weather = scenario.weather || 'clear';
  const fixFlags = resolveFixFlags(spec, isProposed, proposedFixes);

  // Layer 1: Ground / terrain tint
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  // Camera framing: Synced / Leader / Independent via shared pure window helper
  const { winStart, winEnd } = computeCameraWindow({
    worldLen,
    cameraMode,
    zoom,
    curSM: curTelemetry?.sM ?? sM,
    propSM: propTelemetry?.sM ?? sM,
    cameraLock,
    isProposedPane: isProposed,
  });
  const toX = (m) => ((m - winStart) / Math.max(1, winEnd - winStart)) * w;
  const midY = h * (cameraMode === 'chase' ? 0.56 : 0.50);
  const roadPxH = Math.max(150, Math.round(h * 0.38));

  const curveOffsetAt = (m) => {
    for (const sec of spec.sections || []) {
      if (sec.type === 'curve' && sec.radius_m != null && m >= sec.start_m && m <= sec.end_m) {
        const u = (m - sec.start_m) / Math.max(1, sec.end_m - sec.start_m);
        const amp = Math.min(48, Math.max(18, 4200 / Math.max(60, sec.radius_m)));
        return -amp * Math.sin(u * Math.PI);
      }
    }
    return 0;
  };

  // Layer 2 & 3: Road surface, shoulders, median, superelevation & wet sheen per section
  if (layers.geometry) {
    for (const sec of spec.sections || []) {
      if (sec.end_m < winStart || sec.start_m > winEnd) continue;
      const x0 = Math.max(0, toX(sec.start_m));
      const x1 = Math.min(w, toX(sec.end_m));
      const sw = Math.max(2, x1 - x0);
      const yMid = midY + curveOffsetAt((sec.start_m + sec.end_m) * 0.5) * 0.45;

      // Shoulders (above & below carriageway)
      const shBand = 24;
      ctx.fillStyle = sec.shoulder?.paved || fixFlags.shoulderPaved ? pal.border : pal.shoulder;
      ctx.fillRect(x0, yMid - roadPxH / 2 - shBand, sw, roadPxH + shBand * 2);

      // Surface type colour + HFST
      const hfstOn = sec.surface?.type === 'bitumen_hfst' || fixFlags.hfst;
      ctx.fillStyle = hfstOn ? pal.orange : sec.surface?.type === 'concrete' ? pal.muted : wet ? pal.border : pal.asphalt;
      ctx.fillRect(x0, yMid - roadPxH / 2, sw, roadPxH);

      if (wet) {
        ctx.fillStyle = pal.blueSoft;
        ctx.fillRect(x0, yMid - roadPxH / 2, sw, roadPxH);
      }
      if (sec.type === 'village') {
        ctx.fillStyle = pal.goldSoft;
        ctx.fillRect(x0, yMid - roadPxH / 2, sw, roadPxH);
      }
      // Four-lane divided median
      if (sec.median) {
        ctx.fillStyle = pal.gold;
        ctx.fillRect(x0, yMid - 5, sw, 10);
      }
    }
  }

  // Context Overlays (F6 gravel patch, F5 bus stop, F4 animals at night — Illustrative placement)
  const overlays = spec.context_overlays || {};
  if (layers.defects && overlays.gravel_zones?.active) {
    for (const gz of overlays.gravel_zones.items || []) {
      if (gz.at_m + gz.len_m < winStart || gz.at_m > winEnd) continue;
      const gx = toX(gz.at_m);
      const gw = Math.max(18, toX(gz.at_m + gz.len_m) - gx);
      ctx.fillStyle = pal.shoulder;
      ctx.globalAlpha = 0.65;
      ctx.fillRect(gx, midY + roadPxH * 0.08, gw, roadPxH * 0.36);
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.amber;
      for (let d = 0; d < 8; d += 1) {
        ctx.fillRect(gx + 3 + ((d * 17) % Math.max(8, gw - 6)), midY + roadPxH * 0.14 + (d % 3) * 8, 3, 3);
      }
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText('GRAVEL', gx + 4, midY + roadPxH * 0.42);
    }
  }
  if (layers.furniture && overlays.bus_stops?.active) {
    for (const bs of overlays.bus_stops.items || []) {
      if (bs.at_m < winStart || bs.at_m > winEnd) continue;
      const bx = toX(bs.at_m);
      const high = bs.severity === 'High';
      ctx.fillStyle = high ? pal.red : pal.gold;
      ctx.fillRect(bx - 14, midY + roadPxH / 2 + 4, 28, 16);
      ctx.fillStyle = pal.bg;
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText('BUS', bx - 10, midY + roadPxH / 2 + 15);
    }
  }
  if (layers.users && isNight && overlays.animal_crossing?.active) {
    for (const an of overlays.animal_crossing.items || []) {
      if (an.at_m < winStart || an.at_m > winEnd) continue;
      const ax = toX(an.at_m);
      const ay = an.side === 'left' ? midY - roadPxH / 2 - 12 : midY + roadPxH / 2 + 14;
      ctx.fillStyle = pal.amber;
      ctx.fillRect(ax - 9, ay - 5, 18, 10);
      ctx.fillRect(ax + 6, ay - 8, 5, 6);
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText(String(an.animal_type || 'cattle').toUpperCase(), ax - 14, ay - 11);
    }
  }

  // Layer 4: Center & edge markings + zebra crossing
  if (layers.geometry) {
    const faded = spec.defects?.markings === 'faded' && !fixFlags.markings;
    ctx.save();
    ctx.globalAlpha = faded ? 0.45 : 0.95;
    ctx.strokeStyle = pal.gold;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([16, 12]);
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = pal.text;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, midY - roadPxH / 2 + 4);
    ctx.lineTo(w, midY - roadPxH / 2 + 4);
    ctx.moveTo(0, midY + roadPxH / 2 - 4);
    ctx.lineTo(w, midY + roadPxH / 2 - 4);
    ctx.stroke();
    ctx.restore();

    for (const sec of spec.sections || []) {
      if (sec.type === 'village' && sec.end_m >= winStart && sec.start_m <= winEnd) {
        const zx = toX((sec.start_m + sec.end_m) * 0.5);
        ctx.fillStyle = pal.text;
        for (let dy = -roadPxH / 2 + 12; dy < roadPxH / 2 - 12; dy += 18) {
          ctx.fillRect(zx - 18, midY + dy, 36, 9);
        }
      }
    }
  }

  // Layer 5: Seeded defects (potholes & standing water — Illustrative)
  if (layers.defects) {
    for (const swPatch of spec.defects?.standing_water || []) {
      if (swPatch.at_m + swPatch.len_m < winStart || swPatch.at_m > winEnd) continue;
      ctx.fillStyle = pal.blueSoft;
      ctx.beginPath();
      ctx.ellipse(toX(swPatch.at_m), midY + roadPxH * 0.2, 22, 10, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!fixFlags.patched) {
      for (const ph of spec.defects?.potholes || []) {
        if (ph.at_m < winStart || ph.at_m > winEnd) continue;
        const px = toX(ph.at_m);
        const py = midY + ph.lane_offset_m * 16;
        const pr = Math.max(5, Math.min(12, Number(ph.size_cm || 35) / 4.5));
        ctx.fillStyle = pal.orange;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = pal.red;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  // Layer 7: Ladder gradient approach strip along top edge
  if (layers.ladder) {
    for (const lad of spec.ladders || []) {
      const targetSec = (spec.sections || []).find((s) => s.id === lad.target_section);
      if (!targetSec) continue;
      for (const st of lad.steps || []) {
        const atM = targetSec.start_m - st.at_m_before;
        if (atM < winStart || atM > winEnd) continue;
        const px = toX(atM);
        ctx.fillStyle = st.progressive ? pal.gold : st.at_m_before === 0 ? pal.red : st.at_m_before <= 120 ? pal.orange : pal.blue;
        ctx.fillRect(px - 2, midY - roadPxH / 2 - 22, 4, 18);
        if (st.progressive) {
          ctx.strokeStyle = pal.gold;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(px, midY - roadPxH / 2 + 4);
          ctx.lineTo(px, midY + roadPxH / 2 - 4);
          ctx.stroke();
        }
        ctx.fillStyle = pal.text;
        ctx.font = 'bold 10px sans-serif';
        ctx.fillText(`${st.kmh}`, px - 6, midY - roadPxH / 2 - 26);
      }
    }
  }

  // Layer 6: Furniture (studs, chevrons, signs, rumble, lights, camera)
  const visM = visibleRangeFromSpec(spec, sM, scenario, isProposed, proposedFixes);
  if (layers.furniture) {
    const showStuds = fixFlags.studs;
    const showChevrons = fixFlags.chevrons;
    const showRumble = fixFlags.rumble;
    const showSigns = fixFlags.signs;
    const showLights = fixFlags.lights;

    if (showStuds) {
      for (const stSeg of spec.furniture?.studs || []) {
        const step = Number(stSeg.spacing_m || 18);
        for (let m = Math.max(stSeg.from_m, Math.floor(winStart)); m <= Math.min(stSeg.to_m, winEnd); m += step) {
          const sx = toX(m);
          const inVis = !isNight || (m >= sM && m <= sM + visM);
          ctx.fillStyle = inVis ? pal.teal : pal.muted;
          for (const dy of [-roadPxH / 2 + 8, 0, roadPxH / 2 - 8]) {
            ctx.beginPath();
            ctx.arc(sx, midY + dy, inVis ? 3 : 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    if (showRumble) {
      ctx.strokeStyle = pal.amber;
      ctx.lineWidth = 2;
      for (const rb of spec.furniture?.rumble || []) {
        if (rb.at_m + rb.len_m < winStart || rb.at_m > winEnd) continue;
        for (let m = rb.at_m; m < rb.at_m + rb.len_m; m += 5) {
          const rx = toX(m);
          ctx.beginPath();
          ctx.moveTo(rx, midY - roadPxH / 2 + 6);
          ctx.lineTo(rx, midY + roadPxH / 2 - 6);
          ctx.stroke();
        }
      }
    }

    if (showChevrons) {
      for (const ch of spec.furniture?.chevrons || []) {
        if (ch.at_m < winStart || ch.at_m > winEnd) continue;
        const cx = toX(ch.at_m);
        ctx.fillStyle = pal.gold;
        ctx.fillRect(cx - 8, midY - roadPxH / 2 - 18, 16, 14);
        ctx.fillStyle = pal.bg;
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText('>', cx - 3, midY - roadPxH / 2 - 8);
      }
    }

    if (showSigns) {
      for (const sg of spec.furniture?.signs || []) {
        if (sg.at_m < winStart || sg.at_m > winEnd) continue;
        const sx = toX(sg.at_m);
        ctx.fillStyle = pal.text;
        ctx.beginPath();
        ctx.arc(sx, midY + roadPxH / 2 + 22, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = pal.red;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = pal.bg;
        ctx.font = 'bold 10px sans-serif';
        ctx.fillText(String(sg.limit_kmh), sx - 6, midY + roadPxH / 2 + 26);
      }
    }

    if (showLights) {
      const lights = spec.furniture?.street_lights?.length ? spec.furniture.street_lights : (spec.furniture?.proposed_street_lights || []);
      for (const lp of lights) {
        if (lp.at_m < winStart || lp.at_m > winEnd) continue;
        const lx = toX(lp.at_m);
        if (isNight) {
          ctx.fillStyle = pal.amberSoft;
          ctx.beginPath();
          ctx.arc(lx, midY, 44, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = pal.amber;
        ctx.fillRect(lx - 2, midY - roadPxH / 2 - 20, 4, 16);
      }
    }

    if (spec.furniture?.camera && spec.furniture.camera.at_m >= winStart && spec.furniture.camera.at_m <= winEnd) {
      const kx = toX(spec.furniture.camera.at_m);
      ctx.fillStyle = pal.violet;
      ctx.fillRect(kx - 10, midY - roadPxH / 2 - 28, 20, 14);
      ctx.fillStyle = pal.text;
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText('CAM', kx - 9, midY - roadPxH / 2 - 18);
    }
  }

  // Layer 8: Ambient traffic & village pedestrians
  if (layers.users) {
    const shares = spec.road_users?.shares || {};
    const nAmbient = Math.max(3, Math.min(10, Math.round((spec.road_users?.spawn_rate_per_min || 8) / 3)));
    const phase = prefersReduced ? 0 : telemetry.tS || 0;
    for (let i = 0; i < nAmbient; i += 1) {
      const posM = (i * (worldLen / nAmbient) + phase * (i % 3 === 0 ? 7 : 13)) % worldLen;
      if (posM < winStart || posM > winEnd) continue;
      const ax = toX(posM);
      const ay = midY + (i % 2 === 0 ? -roadPxH * 0.22 : roadPxH * 0.22);
      const kind = i / nAmbient < (shares.slow || 0.08) ? 'tractor' : i / nAmbient < (shares.heavy || 0.2) + 0.1 ? 'truck' : 'two_wheeler';
      ctx.fillStyle = kind === 'tractor' ? pal.orange : kind === 'truck' ? pal.muted : pal.pink;
      const vw = kind === 'truck' ? 24 : kind === 'tractor' ? 18 : 12;
      const vh = kind === 'two_wheeler' ? 6 : 12;
      ctx.fillRect(ax - vw / 2, ay - vh / 2, vw, vh);
    }

    const anyPeak = (spec.road_users?.village_windows || []).some((wWin) => wWin.in_peak);
    for (const sec of spec.sections || []) {
      if (sec.type === 'village' && sec.end_m >= winStart && sec.start_m <= winEnd) {
        const pedCnt = anyPeak ? 6 : 2;
        for (let p = 0; p < pedCnt; p += 1) {
          const px = toX(sec.start_m + 35 + p * 22);
          const py = midY + (anyPeak ? Math.sin(phase * 2 + p) * (roadPxH * 0.35) : -roadPxH * 0.45);
          ctx.fillStyle = pal.pink;
          ctx.beginPath();
          ctx.arc(px, py, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  // Layer 9 & 10: Visibility cone & Ego vehicle
  const veh = scenario.vehicle || 'car';
  const vehLen = veh === 'truck' ? 32 : veh === 'tractor' ? 24 : veh === 'two_wheeler' ? 16 : 24;
  const vehWid = veh === 'two_wheeler' ? 9 : 14;

  const carInView = sM >= winStart - 10 && sM <= winEnd + 10;
  const carX = toX(sM);
  const carY = midY + roadPxH * 0.18 + (telemetry.swerveOffsetM || 0) * 14;
  if (layers.visibility && isNight && carInView) {
    const coneW = Math.max(60, toX(Math.min(worldLen, sM + visM)) - carX);
    ctx.fillStyle = pal.amberSoft;
    ctx.beginPath();
    ctx.moveTo(carX, carY);
    ctx.lineTo(carX + coneW, carY - 56);
    ctx.lineTo(carX + coneW, carY + 56);
    ctx.closePath();
    ctx.fill();
  }
  if (layers.visibility && weather === 'fog') {
    ctx.fillStyle = pal.border;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }

  if (carInView) {
    ctx.fillStyle = telemetry.overSafe ? pal.red : isProposed ? pal.teal : pal.gold;
    ctx.fillRect(carX - vehLen / 2, carY - vehWid / 2, vehLen, vehWid);
    if (telemetry.aLong < -0.5) {
      ctx.fillStyle = pal.red;
      ctx.fillRect(carX - vehLen / 2 - 4, carY - vehWid / 2, 4, vehWid);
    }
    ctx.fillStyle = pal.text;
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`${telemetry.vKmh || 0} km/h`, carX - 18, carY - 14);
  }
}

function offScreenBadge(carTel, otherTel, winStart, winEnd, labelPrefix) {
  if (!carTel || !otherTel) return null;
  const s = Number(carTel.sM || 0);
  if (s >= winStart && s <= winEnd) return null;
  const ahead = s > winEnd;
  const gapM = Math.max(1, Math.round(Math.abs(s - Number(otherTel.sM || 0))));
  const spdMs = Math.max(4, Number(carTel.vKmh || 30) / 3.6);
  const gapS = (gapM / spdMs).toFixed(1);
  return {
    ahead,
    text: `${ahead ? '' : '← '}${labelPrefix} ${gapM} m ${ahead ? 'ahead' : 'behind'} (${gapS} s)${ahead ? ' →' : ''}`,
  };
}

export function Scene({ spec, sim, viewMode = 'current', cameraLock = 'synced', proposedFixes = [], layers, children }) {
  const curCanvasRef = useRef(null);
  const propCanvasRef = useRef(null);
  const latestRef = useRef({ spec, sim, viewMode, cameraLock, proposedFixes, layers });
  latestRef.current = { spec, sim, viewMode, cameraLock, proposedFixes, layers };

  useEffect(() => {
    let raf = 0;
    const render = () => {
      const { spec: sp, sim: sm, viewMode: vm, cameraLock: lock, proposedFixes: pf, layers: ly } = latestRef.current;
      const pal = readPalette();
      const curTel = sm.splitTelemetry?.current || sm.telemetry;
      const propTel = sm.splitTelemetry?.proposed || sm.telemetry;
      const paint = (cv, isProp, tel) => {
        if (!cv || !sp) return;
        const w = cv.clientWidth || 800;
        const h = cv.clientHeight || 240;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
          cv.width = Math.round(w * dpr);
          cv.height = Math.round(h * dpr);
        }
        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawWorldStrip(ctx, w, h, pal, sp, tel, {
          cameraMode: sm.cameraMode,
          zoom: sm.zoom,
          layers: ly,
          isProposed: isProp,
          proposedFixes: pf,
          prefersReduced: sm.prefersReduced,
          cameraLock: vm === 'split' ? lock : 'independent',
          curTelemetry: curTel,
          propTelemetry: propTel,
          showGhost: vm === 'split',
        });
      };
      if (vm === 'split') {
        paint(curCanvasRef.current, false, curTel);
        paint(propCanvasRef.current, true, propTel);
      } else {
        paint(curCanvasRef.current, vm === 'proposed', sm.telemetry);
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, []);

  const curTel = sim.splitTelemetry?.current || sim.telemetry;
  const propTel = sim.splitTelemetry?.proposed || sim.telemetry;
  const worldLen = Number(spec?.world?.length_m || 1500);
  const sharedWin =
    viewMode === 'split'
      ? computeCameraWindow({
          worldLen,
          cameraMode: sim.cameraMode,
          zoom: sim.zoom,
          curSM: curTel?.sM ?? 0,
          propSM: propTel?.sM ?? 0,
          cameraLock,
          isProposedPane: false,
        })
      : null;
  const curEdge = sharedWin ? offScreenBadge(curTel, propTel, sharedWin.winStart, sharedWin.winEnd, 'Before car') : null;
  const propEdge = sharedWin ? offScreenBadge(propTel, curTel, sharedWin.winStart, sharedWin.winEnd, 'After car') : null;

  return (
    <div
      data-testid="sim-F01-curve"
      className="relative w-full overflow-hidden rounded-2xl border border-borderTone bg-panel min-h-[480px] md:h-[clamp(480px,56vh,540px)]"
    >
      <div
        className={`grid h-full w-full ${
          viewMode === 'split' ? 'grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-gold' : 'grid-cols-1'
        }`}
      >
        <div className={`relative w-full ${viewMode === 'split' ? 'min-h-[240px] h-full' : 'min-h-[480px] h-full'}`}>
          <canvas
            ref={curCanvasRef}
            onWheel={(e) => {
              e.preventDefault();
              sim.setZoom((z) => Math.max(0.5, Math.min(4, Number((z + (e.deltaY < 0 ? 0.2 : -0.2)).toFixed(2)))));
            }}
            role="img"
            aria-label={viewMode === 'proposed' ? 'Proposed fixes road scene' : 'Live driving simulation road scene'}
            className="block h-full w-full"
          />
          {viewMode === 'split' && (
            <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5">
              <span className="rounded-md border border-redDanger-line bg-redDanger-soft px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-redDanger-ink">
                BEFORE
              </span>
              <span className="rounded-md border border-borderStrong bg-panel/90 px-2 py-0.5 text-xs font-semibold text-textPrimary">
                Current Road
              </span>
            </div>
          )}
          {viewMode === 'split' && curEdge && (
            <span
              className={`pointer-events-none absolute bottom-3 ${
                curEdge.ahead ? 'right-3' : 'left-3'
              } rounded-full border border-redDanger-line bg-panel/95 px-2.5 py-1 text-[11px] font-semibold text-redDanger-ink`}
            >
              {curEdge.text}
            </span>
          )}
        </div>
        {viewMode === 'split' && (
          <div className="relative min-h-[240px] h-full w-full">
            <canvas ref={propCanvasRef} role="img" aria-label="Proposed fixes road scene" className="block h-full w-full" />
            <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5">
              <span className="rounded-md border border-tealSafe-line bg-tealSafe-soft px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-tealSafe-ink">
                AFTER
              </span>
              <span className="rounded-md border border-gold bg-panel/90 px-2 py-0.5 text-xs font-semibold text-gold-ink">
                Proposed Fixes
              </span>
            </div>
            {propEdge && (
              <span
                className={`pointer-events-none absolute bottom-3 ${
                  propEdge.ahead ? 'right-3' : 'left-3'
                } rounded-full border border-tealSafe-line bg-panel/95 px-2.5 py-1 text-[11px] font-semibold text-tealSafe-ink`}
              >
                {propEdge.text}
              </span>
            )}
          </div>
        )}
      </div>
      {/* Small Camera mode segmented control at the scene corner */}
      <div
        data-testid="sim-camera-corner"
        aria-label="Camera mode"
        className="absolute right-3 top-3 z-20 flex items-center gap-0.5 rounded-lg border border-borderStrong bg-panel/90 p-0.5 text-caption backdrop-blur"
      >
        {['follow', 'chase', 'overview'].map((cam) => (
          <button
            key={cam}
            type="button"
            onClick={() => sim.setCameraMode(cam)}
            aria-pressed={sim.cameraMode === cam}
            className={`rounded px-2 py-0.5 capitalize ${
              sim.cameraMode === cam ? 'bg-gold font-semibold text-bg' : 'text-textSecondary hover:text-textPrimary'
            }`}
          >
            {cam}
          </button>
        ))}
      </div>
      {/* Active context overlay indicators (Illustrative placement from Stated inputs) */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 flex flex-wrap gap-1.5 text-[11px]">
        <span
          data-testid="sim-F31-animal"
          className={`rounded border border-gold-line bg-panel/90 px-2 py-0.5 text-gold-ink ${
            spec?.context_overlays?.animal_crossing?.active ? '' : 'hidden'
          }`}
        >
          Animal crossing ({spec?.context_overlays?.animal_crossing?.animal_type || 'cattle'}) &middot; Illustrative
        </span>
        <span
          data-testid="sim-F32-busstop"
          className={`rounded border border-redDanger-line bg-panel/90 px-2 py-0.5 text-redDanger-ink ${
            spec?.context_overlays?.bus_stops?.active ? '' : 'hidden'
          }`}
        >
          Informal bus stop ({spec?.context_overlays?.bus_stops?.severity || 'Medium'}) &middot; Illustrative
        </span>
        <span
          data-testid="sim-F33-gravel"
          className={`rounded border border-gold-line bg-panel/90 px-2 py-0.5 text-gold-ink ${
            spec?.context_overlays?.gravel_zones?.active ? '' : 'hidden'
          }`}
        >
          Loose gravel patch &middot; Illustrative
        </span>
        <span
          data-testid="sim-F34-stagger"
          className={`rounded border border-tealSafe-line bg-panel/90 px-2 py-0.5 text-tealSafe-ink ${
            spec?.context_overlays?.progressive_stagger?.enabled ? '' : 'hidden'
          }`}
        >
          Habit-proof staggered strips &middot; Assumed
        </span>
      </div>
      {children}
    </div>
  );
}
