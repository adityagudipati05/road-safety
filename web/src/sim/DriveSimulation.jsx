import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TagChip } from '../components/TagChip.jsx';

const L = 600;

function readToken(varName, fallback) {
  if (typeof window === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v || fallback;
}

export function DriveSimulation({ stretch }) {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const postedLimit = stretch?.road?.posted_speed_limit_kmh != null ? Number(stretch.road.posted_speed_limit_kmh) : null;
  const isCurveStretch = stretch?.geometry?.is_curve === true;
  const rawR = stretch?.geometry?.effective_radius_m != null ? Number(stretch.geometry.effective_radius_m) : null;
  const hasAlignment = stretch && (stretch.geometry?.is_curve === false || rawR != null);

  if (!stretch || postedLimit == null || !hasAlignment) {
    return (
      <div className="rounded-xl border border-borderTone bg-panel p-8 text-center">
        <h2 className="text-lg font-semibold text-textPrimary">Simulation needs stated road alignment &amp; speed limit</h2>
        <p className="mt-2 text-xs text-textSecondary">
          Describe a road with a posted speed limit and alignment (curve radius or straight) in the Assess chat to unlock the live drive simulation.
        </p>
      </div>
    );
  }

  return (
    <ActiveDriveSimulation
      stretch={stretch}
      postedLimit={postedLimit}
      isCurveStretch={isCurveStretch}
      rawR={rawR}
      prefersReduced={prefersReduced}
    />
  );
}

function ActiveDriveSimulation({ stretch, postedLimit, isCurveStretch, rawR, prefersReduced }) {
  const R = useMemo(() => {
    if (!isCurveStretch || rawR == null) return null;
    return Math.max(50, Math.min(400, rawR));
  }, [isCurveStretch, rawR]);

  const bankingPct = stretch.geometry?.superelevation_pct != null ? Number(stretch.geometry.superelevation_pct) : null;
  const hasVillage = Boolean(stretch.road?.village_crossing);

  const [toggles, setToggles] = useState({
    Night: stretch.road?.street_lit === false,
    Rain: false,
    Studs: Boolean(stretch.treatments?.has_solar_studs),
    Chevrons: Boolean(stretch.treatments?.has_chevrons),
    Signs: Boolean(stretch.treatments?.has_speed_signs),
    'Rumble strips': Boolean(stretch.treatments?.has_rumble_strips),
    Pause: prefersReduced,
  });

  const [compareMode, setCompareMode] = useState(false);
  const [hudCards, setHudCards] = useState([]);
  const [liveMsg, setLiveMsg] = useState('');
  const [carTelemetry, setCarTelemetry] = useState({ s: 0, v: postedLimit, safeV: postedLimit, over: false });

  const canvasRef = useRef(null);
  const togglesRef = useRef(toggles);
  togglesRef.current = toggles;

  useEffect(() => {
    setToggles((prev) => ({
      ...prev,
      Night: stretch.road?.street_lit === false,
      Studs: Boolean(stretch.treatments?.has_solar_studs),
      Chevrons: Boolean(stretch.treatments?.has_chevrons),
      Signs: Boolean(stretch.treatments?.has_speed_signs),
      'Rumble strips': Boolean(stretch.treatments?.has_rumble_strips),
    }));
  }, [stretch.stretch_id, stretch.case_id]);

  const geometry = useMemo(() => {
    const pts = [];
    let x = 0;
    let y = 0;
    let h = 0;
    for (let s = 0; s <= L; s++) {
      pts.push([x, y, h]);
      if (isCurveStretch && R != null && s >= 200 && s < 400) h += 1 / R;
      x += Math.cos(h);
      y += Math.sin(h);
    }
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return {
      pts,
      x0: Math.min(...xs) - 35,
      x1: Math.max(...xs) + 35,
      y0: Math.min(...ys) - 35,
      y1: Math.max(...ys) + 35,
    };
  }, [R, isCurveStretch]);

  const zoneAt = (s) => {
    if (isCurveStretch && R != null && s >= 200 && s < 400) return 'Curve';
    if (hasVillage && s >= 470 && s < 540) return 'Village crossing';
    return 'Straight';
  };

  const safeSpeedAt = (z, onState) => {
    const n = onState.Night ? 5 : 0;
    if (z === 'Curve' && R != null) {
      const f = onState.Rain ? 0.1 : 0.15;
      const e = (bankingPct != null ? bankingPct : 0) / 100.0;
      return Math.max(20, Math.min(postedLimit, Math.floor(Math.sqrt(127 * R * (e + f)) / 5) * 5) - n);
    }
    if (z === 'Village crossing') return Math.max(20, 40 - n);
    return Math.max(25, (onState.Rain ? Math.min(postedLimit, 65) : postedLimit) - n);
  };

  const speedProfileData = useMemo(() => {
    const rows = [];
    const targetProposed = (s) => {
      let v = safeSpeedAt(zoneAt(s), { ...toggles, Signs: true }) / 3.6;
      for (let d = 5; d < 150; d += 5) {
        const u = safeSpeedAt(zoneAt(Math.min(L, s + d)), { ...toggles, Signs: true }) / 3.6;
        v = Math.min(v, Math.sqrt(u * u + 3 * d));
      }
      return Math.round(v * 3.6);
    };
    for (let s = 0; s <= L; s += 20) {
      const z = zoneAt(s);
      rows.push({
        dist_m: s,
        zone: z,
        safe_speed: safeSpeedAt(z, toggles),
        no_signs_speed: postedLimit,
        proposed_speed: targetProposed(s),
      });
    }
    return rows;
  }, [R, bankingPct, postedLimit, hasVillage, isCurveStretch, toggles]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const g = cv.getContext('2d');
    const { pts, x0, x1, y0, y1 } = geometry;
    let k = 1;

    function size() {
      const w = cv.clientWidth || 720;
      const d = window.devicePixelRatio || 1;
      k = w / (x1 - x0);
      cv.width = w * d;
      cv.height = Math.max(220, (y1 - y0) * k) * d;
      g.setTransform(d, 0, 0, d, 0, 0);
    }
    window.addEventListener('resize', size);
    size();

    function P(sPos, off = 0) {
      const [a, b, t] = pts[Math.max(0, Math.min(L, Math.round(sPos)))];
      return [(a + Math.sin(t) * off - x0) * k, (y1 - (b - Math.cos(t) * off)) * k];
    }
    function drawPath(a, b, off, col, w, dash = []) {
      g.beginPath();
      for (let m = a; m <= b; m += 3) {
        const pt = P(m, off);
        if (m === a) g.moveTo(...pt);
        else g.lineTo(...pt);
      }
      g.strokeStyle = col;
      g.lineWidth = w;
      g.setLineDash(dash);
      g.stroke();
      g.setLineDash([]);
    }
    function drawDot(p, r, col) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(p[0], p[1], r, 0, Math.PI * 2);
      g.fill();
    }
    function target(sPos, onState) {
      if (!onState.Signs) return postedLimit;
      let v = safeSpeedAt(zoneAt(sPos), onState) / 3.6;
      for (let d = 5; d < 150; d += 5) {
        const u = safeSpeedAt(zoneAt(Math.min(L, sPos + d)), onState) / 3.6;
        v = Math.min(v, Math.sqrt(u * u + 3 * d));
      }
      return v * 3.6;
    }

    const studsTotal = Math.round(3 * ((isCurveStretch ? 200 / 6 : 0) + (isCurveStretch ? 400 / 18 : 600 / 18)));
    let s = 0;
    let v = postedLimit;
    let last = performance.now();
    let hudT = 0;
    let rafId = 0;

    function frame(now) {
      const colAsphalt = readToken('--canvas-asphalt', 'gray');
      const colWet = readToken('--border', 'slategray');
      const colEdge = readToken('--text-muted', 'silver');
      const colGold = readToken('--gold', 'gold');
      const colGoldSoft = readToken('--gold-soft', 'gold');
      const colAmberInk = readToken('--amber-ink', 'yellow');
      const colAmberSoft = readToken('--amber-soft', 'yellow');
      const colText = readToken('--text', 'white');
      const colBg = readToken('--bg', 'black');
      const colRed = readToken('--red', 'red');

      const onState = togglesRef.current;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const strip = onState['Rumble strips'] && ((s > 150 && s < 175) || (hasVillage && s > 435 && s < 460));

      if (!onState.Pause) {
        const t = target(s, onState);
        v += Math.max(-8 * dt, Math.min(5 * dt, t - v));
        s += (v / 3.6) * dt;
        if (s >= L) {
          s = 0;
          v = postedLimit;
        }
      }

      g.clearRect(0, 0, cv.width, cv.height);
      g.lineCap = 'butt';
      drawPath(0, L, 0, onState.Rain ? colWet : colAsphalt, 16 * k);
      drawPath(0, L, 7, colEdge, 1);
      drawPath(0, L, -7, colEdge, 1);
      drawPath(0, L, 0, colGold, 1, [8, 8]);

      if (hasVillage) {
        drawPath(470, 540, 0, colGoldSoft, 16 * k);
        for (let m = 496; m <= 512; m += 4) drawPath(m, m + 2, 0, colText, 14 * k);
      }

      if (onState['Rumble strips']) {
        const zones = hasVillage ? [150, 435] : [150];
        for (const a of zones) {
          for (let m = a; m < a + 25; m += 6) {
            g.beginPath();
            g.moveTo(...P(m, -7));
            g.lineTo(...P(m, 7));
            g.strokeStyle = colText;
            g.lineWidth = 2;
            g.stroke();
          }
        }
      }

      if (onState.Studs) {
        for (let m = 0; m < L; m += zoneAt(m) === 'Curve' ? 6 : 18) {
          for (const o of [-7, 0, 7]) {
            const near = !onState.Night || (m > s && m < s + 90);
            drawDot(P(m, o), near ? 2.2 : 1.2, near ? colAmberInk : colEdge);
          }
        }
      }

      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (onState.Chevrons && isCurveStretch && R != null) {
        for (let m = 205; m < 400; m += 28) {
          const p = P(m, 17);
          g.fillStyle = colGold;
          g.fillRect(p[0] - 7, p[1] - 7, 14, 14);
          g.save();
          g.translate(...p);
          g.rotate(-pts[m][2]);
          g.fillStyle = colBg;
          g.font = 'bold 14px sans-serif';
          g.fillText('›', 0, 0);
          g.restore();
        }
      }

      if (onState.Signs) {
        const signsList = isCurveStretch && R != null ? [[110, 'Curve']] : [];
        if (hasVillage) signsList.push([430, 'Village crossing']);
        for (const [m, z] of signsList) {
          const p = P(m, 24);
          drawDot(p, 13, colRed);
          drawDot(p, 10, colText);
          g.fillStyle = colBg;
          g.font = '600 11px Outfit,sans-serif';
          g.fillText(String(safeSpeedAt(z, onState)), ...p);
        }
      }

      const car = P(s, strip ? Math.sin(now / 25) * 1.2 : 0);
      const a = -pts[Math.round(Math.min(s, L))][2];
      const safeHere = safeSpeedAt(zoneAt(s), onState);
      const over = v > safeHere + 3;

      g.save();
      g.translate(...car);
      g.rotate(a);
      if (onState.Night) {
        g.fillStyle = colAmberSoft;
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, (onState.Rain ? 40 : 60) * k, -0.3, 0.3);
        g.fill();
      }
      g.fillStyle = over ? colRed : colText;
      g.fillRect(-6 * k, -3 * k, 12 * k, 6 * k);
      g.restore();

      if (now - hudT > 150) {
        hudT = now;
        const z = zoneAt(s);
        const c = z === 'Curve';
        setCarTelemetry({ s: Math.round(s), v: Math.round(v), safeV: safeHere, over });
        setHudCards([
          ['Speed', `${Math.round(v)} km/h`, over ? 'Too fast (Alert)' : 'Within safe speed', 'Calculated'],
          ['Safe speed here', `${safeHere} km/h`, 'Formula + night/rain', 'Suggested'],
          ['Section', z, `${Math.round(s)} of ${L} m`, 'Calculated'],
          ['Curve radius', c && R != null ? `${Math.round(R)} m` : isCurveStretch ? 'Unknown' : 'Straight', c ? 'Case geometry' : 'Straight alignment', stretch.geometry?.min_curve_radius_m != null ? 'Stated' : 'Calculated'],
          ['Banking', bankingPct != null ? `${bankingPct.toFixed(1)}%` : 'Unknown', 'Superelevation', bankingPct != null ? 'Stated' : 'Unknown'],
          ['Side friction', onState.Rain ? '0.10' : '0.15', onState.Rain ? 'Wet road (config)' : 'Dry road (config)', 'Assumed'],
          ['Visibility', onState.Night ? 'Night, unlit' : 'Daylight', onState.Rain ? 'Raining' : 'Clear', 'Stated'],
          ['Rumble strips', strip ? 'Crossing now' : onState['Rumble strips'] ? 'Installed' : 'None', 'Approach cue', 'Suggested'],
          ['Road studs', onState.Studs ? `${studsTotal}` : 'None', onState.Studs ? '6m curve / 18m straight' : 'Off', 'Assumed'],
        ]);
        const msg = over
          ? 'Warning: Vehicle is over the safe speed for this section.'
          : onState.Signs
            ? 'Driver is following the advised speed.'
            : 'No speed signs on this road: driver holds posted speed.';
        setLiveMsg(msg);
      }

      rafId = requestAnimationFrame(frame);
    }

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', size);
    };
  }, [geometry, R, bankingPct, postedLimit, hasVillage, isCurveStretch]);

  const vMs = carTelemetry.v / 3.6;
  const tr = toggles.Night ? 2.5 : 2.0;
  const fLong = toggles.Rain ? 0.22 : 0.35;
  const stoppingDist = Math.round(vMs * tr + (vMs * vMs) / (2 * 9.81 * fLong));
  const headlightRange = toggles.Rain ? 40 : 60;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-textPrimary">
            Case Drive Simulation — {stretch.display_name || stretch.label}
          </h2>
          <p className="text-xs text-textSecondary" aria-live="polite">
            {liveMsg}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCompareMode((m) => !m)}
          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
            compareMode ? 'border-gold bg-gold text-bg' : 'border-borderStrong bg-panel text-textPrimary'
          }`}
        >
          {compareMode ? 'Showing Before vs. Proposed Profile' : 'Compare Current vs. Proposed'}
        </button>
      </div>

      <div className="rounded-xl border border-borderTone bg-panel p-3">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Top view of a vehicle driving along the active road case"
          className="block w-full rounded-lg bg-panelInset"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          {Object.keys(toggles).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={toggles[key]}
              onClick={() => setToggles((prev) => ({ ...prev, [key]: !prev[key] }))}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                toggles[key]
                  ? 'border-gold bg-gold font-semibold text-bg'
                  : 'border-borderStrong bg-panelRaised text-textPrimary hover:border-textSecondary'
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-borderTone bg-panel p-3">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="font-semibold text-textPrimary">
            Live Stopping Distance ({stoppingDist} m) vs. Low-Beam Headlight ({headlightRange} m, Assumed)
          </span>
          <span className={stoppingDist > headlightRange ? 'font-semibold text-redDanger-ink' : 'font-semibold text-tealSafe-ink'}>
            {stoppingDist > headlightRange ? `Exceeds headlight by ${stoppingDist - headlightRange} m` : 'Stops within headlight range'}
          </span>
        </div>
        <div className="h-3 w-full overflow-hidden rounded-full bg-panelInset">
          <div
            className="h-full transition-all duration-150"
            style={{
              width: `${Math.min(100, Math.round((stoppingDist / 120) * 100))}%`,
              backgroundColor: stoppingDist > headlightRange ? 'var(--red)' : 'var(--teal)',
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {hudCards.map(([name, val, sub, tag]) => (
          <div key={name} className="rounded-xl border border-borderTone bg-panel p-3">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] text-textSecondary">{name}</span>
              <TagChip tag={tag} />
            </div>
            <div className="mt-1 text-lg font-bold text-textPrimary">{val}</div>
            <div className="text-[11px] text-textSecondary">{sub}</div>
          </div>
        ))}
      </div>

      {compareMode && (
        <div className="rounded-xl border border-borderTone bg-panel p-4">
          <h3 className="mb-2 text-sm font-semibold text-textPrimary">
            Speed Profile Along 600 m Approach (Signs Off vs. Proposed Stepped Signs)
          </h3>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={speedProfileData}>
                <XAxis dataKey="dist_m" stroke="var(--text-secondary)" fontSize={11} unit="m" />
                <YAxis stroke="var(--text-secondary)" fontSize={11} domain={[20, 110]} unit=" km/h" />
                <Tooltip contentStyle={{ backgroundColor: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text)' }} />
                <Line type="monotone" dataKey="no_signs_speed" name="Signs Off (Driver Holds Limit)" stroke="var(--red)" strokeDasharray="4 4" dot={false} />
                <Line type="monotone" dataKey="proposed_speed" name="Proposed Signs + Decel Ladder" stroke="var(--gold)" strokeWidth={2.5} dot={false} />
                <Line type="stepAfter" dataKey="safe_speed" name="Curve/Zone Safe Speed" stroke="var(--teal)" strokeWidth={1.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">
            Without signs, driver enters at {postedLimit} km/h; stepped warnings bring entry down to{' '}
            {safeSpeedAt(isCurveStretch ? 'Curve' : 'Straight', { ...toggles, Signs: true })} km/h.
          </p>
        </div>
      )}

      <p className="text-xs text-textSecondary">
        Provenance: speed limit ({stretch.provenance?.posted_speed_limit_kmh || 'Stated'}), alignment ({stretch.provenance?.min_curve_radius_m || stretch.provenance?.is_curve || 'Stated'}), banking ({bankingPct != null ? 'Stated' : 'Unknown'}), friction/headlight/stud spacing (Assumed from config/safespeed.yaml).
      </p>
    </div>
  );
}
