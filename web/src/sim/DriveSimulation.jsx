import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TagChip } from '../components/TagChip.jsx';

const L = 600;

export function DriveSimulation({ stretch }) {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const isCurveStretch = stretch ? Boolean(stretch.geometry?.is_curve) : true;
  const R = useMemo(() => {
    if (!stretch) return 120;
    const rawR = Number(stretch.geometry?.effective_radius_m || 120);
    return Math.max(70, Math.min(260, isCurveStretch ? rawR : 180));
  }, [stretch, isCurveStretch]);

  const bankingPct = useMemo(() => {
    if (!stretch) return 7.0;
    return Number(stretch.geometry?.superelevation_pct ?? 5.0);
  }, [stretch]);

  const postedLimit = Number(stretch?.road?.posted_speed_limit_kmh ?? 80);
  const hasVillage = stretch ? Boolean(stretch.road?.village_crossing) : true;

  const [toggles, setToggles] = useState({
    Night: stretch ? !stretch.road?.street_lit : true,
    Rain: false,
    Studs: stretch ? Boolean(stretch.treatments?.has_solar_studs) : true,
    Chevrons: stretch ? Boolean(stretch.treatments?.has_chevrons) : true,
    Signs: stretch ? Boolean(stretch.treatments?.has_speed_signs) : true,
    'Rumble strips': stretch ? Boolean(stretch.treatments?.has_rumble_strips) : true,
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
    if (!stretch) return;
    setToggles((prev) => ({
      ...prev,
      Night: !stretch.road?.street_lit,
      Studs: Boolean(stretch.treatments?.has_solar_studs),
      Chevrons: Boolean(stretch.treatments?.has_chevrons),
      Signs: Boolean(stretch.treatments?.has_speed_signs),
      'Rumble strips': Boolean(stretch.treatments?.has_rumble_strips),
    }));
  }, [stretch?.stretch_id]);

  // Precompute road centerline geometry (600 m loop with curve 200-400 m & optional village 470-540 m)
  const geometry = useMemo(() => {
    const pts = [];
    let x = 0;
    let y = 0;
    let h = 0;
    for (let s = 0; s <= L; s++) {
      pts.push([x, y, h]);
      if (isCurveStretch && s >= 200 && s < 400) h += 1 / R;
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
    if (isCurveStretch && s >= 200 && s < 400) return 'Curve';
    if (hasVillage && s >= 470 && s < 540) return 'Village crossing';
    return 'Straight';
  };

  const safeSpeedAt = (z, onState) => {
    const n = onState.Night ? 5 : 0;
    if (z === 'Curve') {
      const f = onState.Rain ? 0.1 : 0.15;
      const e = bankingPct / 100.0;
      return Math.max(20, Math.min(postedLimit, Math.floor(Math.sqrt(127 * R * (e + f)) / 5) * 5) - n);
    }
    if (z === 'Village crossing') return Math.max(20, 40 - n);
    return Math.max(25, (onState.Rain ? Math.min(postedLimit, 65) : postedLimit) - n);
  };

  // Speed profile comparison chart (current vs proposed signs-on)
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
      drawPath(0, L, 0, onState.Rain ? '#232a35' : '#2c2c2e', 16 * k);
      drawPath(0, L, 7, '#777', 1);
      drawPath(0, L, -7, '#777', 1);
      drawPath(0, L, 0, '#E8B923', 1, [8, 8]);

      if (hasVillage) {
        drawPath(470, 540, 0, 'rgba(232,185,35,.18)', 16 * k);
        for (let m = 496; m <= 512; m += 4) drawPath(m, m + 2, 0, '#ddd', 14 * k);
      }

      if (onState['Rumble strips']) {
        const zones = hasVillage ? [150, 435] : [150];
        for (const a of zones) {
          for (let m = a; m < a + 25; m += 6) {
            g.beginPath();
            g.moveTo(...P(m, -7));
            g.lineTo(...P(m, 7));
            g.strokeStyle = '#fff';
            g.lineWidth = 2;
            g.stroke();
          }
        }
      }

      if (onState.Studs) {
        for (let m = 0; m < L; m += zoneAt(m) === 'Curve' ? 6 : 18) {
          for (const o of [-7, 0, 7]) {
            const near = !onState.Night || (m > s && m < s + 90);
            drawDot(P(m, o), near ? 2.2 : 1.2, near ? '#ffe9a0' : '#6d6440');
          }
        }
      }

      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (onState.Chevrons && isCurveStretch) {
        for (let m = 205; m < 400; m += 28) {
          const p = P(m, 17);
          g.fillStyle = '#E8B923';
          g.fillRect(p[0] - 7, p[1] - 7, 14, 14);
          g.save();
          g.translate(...p);
          g.rotate(-pts[m][2]);
          g.fillStyle = '#000';
          g.font = 'bold 14px sans-serif';
          g.fillText('›', 0, 0);
          g.restore();
        }
      }

      if (onState.Signs) {
        const signsList = isCurveStretch ? [[110, 'Curve']] : [];
        if (hasVillage) signsList.push([430, 'Village crossing']);
        for (const [m, z] of signsList) {
          const p = P(m, 24);
          drawDot(p, 13, '#E5484D');
          drawDot(p, 10, '#fff');
          g.fillStyle = '#000';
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
        g.fillStyle = 'rgba(255,240,190,.16)';
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, (onState.Rain ? 40 : 60) * k, -0.3, 0.3);
        g.fill();
      }
      g.fillStyle = over ? '#E5484D' : '#E6E8EB';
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
          ['Section', z, `${Math.round(s)} of ${L} m`, 'Measured'],
          ['Curve radius', c ? `${Math.round(R)} m` : 'Straight', c ? 'Twin geometry' : '600 m loop', 'Measured'],
          ['Banking', c ? `${bankingPct.toFixed(1)}%` : '2.5%', 'Superelevation', 'Assumed'],
          ['Side friction', onState.Rain ? '0.10' : '0.15', onState.Rain ? 'Wet road' : 'Dry road', 'Assumed'],
          ['Visibility', onState.Night ? 'Night, unlit' : 'Daylight', onState.Rain ? 'Raining' : 'Clear', 'Assumed'],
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

  // Headlight stopping distance comparison
  const vMs = carTelemetry.v / 3.6;
  const tr = toggles.Night ? 2.5 : 2.0;
  const fLong = toggles.Rain ? 0.22 : 0.35;
  const stoppingDist = Math.round(vMs * tr + (vMs * vMs) / (2 * 9.81 * fLong));
  const headlightRange = toggles.Rain ? 40 : 60;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-[#E6E8EB]">
            Live Drive Simulation {stretch ? `— ${stretch.display_name}` : ''}
          </h2>
          <p className="text-xs text-[#9CA3AF]" aria-live="polite">
            {liveMsg}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCompareMode((m) => !m)}
          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
            compareMode ? 'border-[#E8B923] bg-[#E8B923] text-[#0A0A0A]' : 'border-zinc-700 bg-[#151515] text-zinc-200'
          }`}
        >
          {compareMode ? 'Showing Before vs. Proposed Profile' : 'Compare Current vs. Proposed'}
        </button>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-3">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Top view of a vehicle driving along the selected rural road stretch"
          className="block w-full rounded-lg bg-[#10120f]"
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
                  ? 'border-[#E8B923] bg-[#E8B923] text-[#0A0A0A] font-semibold'
                  : 'border-zinc-700 bg-[#1D1D1F] text-zinc-200 hover:border-zinc-500'
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      {/* Stopping-distance vs headlight range bar */}
      <div className="rounded-xl border border-zinc-800 bg-[#151515] p-3">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="font-semibold text-[#E6E8EB]">
            Live Stopping Distance ({stoppingDist} m) vs. Low-Beam Headlight ({headlightRange} m)
          </span>
          <span className={stoppingDist > headlightRange ? 'text-[#E5484D] font-semibold' : 'text-emerald-400 font-semibold'}>
            {stoppingDist > headlightRange ? `Exceeds headlight by ${stoppingDist - headlightRange} m` : 'Stops within headlight range'}
          </span>
        </div>
        <div className="h-3 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            className="h-full transition-all duration-150"
            style={{
              width: `${Math.min(100, Math.round((stoppingDist / 120) * 100))}%`,
              backgroundColor: stoppingDist > headlightRange ? '#E5484D' : '#E8B923',
            }}
          />
        </div>
      </div>

      {/* HUD Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {hudCards.map(([name, val, sub, tag]) => (
          <div key={name} className="rounded-xl border border-zinc-800 bg-[#151515] p-3">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] text-[#9CA3AF]">{name}</span>
              <TagChip tag={tag} />
            </div>
            <div className="mt-1 text-lg font-bold text-[#E6E8EB]">{val}</div>
            <div className="text-[11px] text-[#9CA3AF]">{sub}</div>
          </div>
        ))}
      </div>

      {/* Speed Profile Chart */}
      {compareMode && (
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4">
          <h3 className="mb-2 text-sm font-semibold text-[#E6E8EB]">
            Speed Profile Along 600 m Approach (Signs Off vs. Proposed Stepped Signs)
          </h3>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={speedProfileData}>
                <XAxis dataKey="dist_m" stroke="#9CA3AF" fontSize={11} unit="m" />
                <YAxis stroke="#9CA3AF" fontSize={11} domain={[20, 110]} unit=" km/h" />
                <Tooltip contentStyle={{ backgroundColor: '#151515', border: '1px solid #3F3F46', fontSize: 12 }} />
                <Line type="monotone" dataKey="no_signs_speed" name="Signs Off (Driver Holds Limit)" stroke="#E5484D" strokeDasharray="4 4" dot={false} />
                <Line type="monotone" dataKey="proposed_speed" name="Proposed Signs + Decel Ladder" stroke="#E8B923" strokeWidth={2.5} dot={false} />
                <Line type="stepAfter" dataKey="safe_speed" name="Curve/Zone Safe Speed" stroke="#38BDF8" strokeWidth={1.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="caption-hand mt-2">
            Without signs, the driver enters the curve at {postedLimit} km/h; stepped warnings bring entry down to {safeSpeedAt('Curve', { ...toggles, Signs: true })} km/h.
          </p>
        </div>
      )}

      <p className="text-xs text-[#9CA3AF]">
        Demo values, not field data. Safe curve speed = √(127 × radius × (banking + side friction)), rounded down to 5, minus 5 at night (our assumption). Signs-off drivers hold posted speed, also assumed. Check against IRC codes before real use.
      </p>
    </div>
  );
}
