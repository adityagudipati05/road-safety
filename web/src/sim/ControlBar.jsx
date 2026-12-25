import React, { useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  Compass,
  Eye,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Sun,
} from 'lucide-react';
import { Drawer } from '../components/ui.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';

export function ControlBar({
  spec,
  scenarioParams,
  onChangeScenario,
  viewMode = 'current',
  onChangeViewMode,
  cameraLock = 'synced',
  onChangeCameraLock,
  proposedFixes = [],
  onToggleFix,
  layers,
  onToggleLayer,
  overrideLimit,
  onChangeOverrideLimit,
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fixesPopoverOpen, setFixesPopoverOpen] = useState(false);

  const sc = spec?.scenario || {};
  const src = sc.source || {};
  const hr = Number(sc.hour ?? 11);
  const isNight = hr >= 18 || hr < 6;
  const allProposed = spec?.furniture?.proposed || [];
  const totalProposedCost = allProposed
    .filter((f) => proposedFixes.includes(f.id))
    .reduce((acc, f) => acc + Number(f.cost_inr || 0), 0);

  return (
    <>
      {/* Slim Scenario Bar (6 primary controls above Scene) */}
      <div
        data-testid="sim-F30-controls"
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-borderTone bg-panel px-3 py-2 text-caption"
      >
        <div className="flex flex-wrap items-center gap-2">
          {/* 1. View: Before | After | Both */}
          <div
            data-testid="sim-F24-compare"
            title="Compare the current road (Before) against selected fixes (After)"
            className="flex items-center gap-0.5 rounded-lg border border-borderStrong bg-panelInset p-0.5"
          >
            {[
              ['current', 'Before'],
              ['proposed', 'After'],
              ['split', 'Both'],
            ].map(([vm, lbl]) => (
              <button
                key={vm}
                type="button"
                onClick={() => onChangeViewMode?.(vm)}
                aria-pressed={viewMode === vm}
                className={`rounded-md px-2.5 py-1 ${
                  viewMode === vm ? 'bg-gold font-semibold text-bg' : 'text-textSecondary hover:text-textPrimary'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {/* 2. Time: Day / Night */}
          <button
            type="button"
            aria-label="Toggle Day or Night"
            aria-pressed={isNight}
            onClick={() => onChangeScenario({ ...scenarioParams, hour: isNight ? 11 : 22 })}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium ${
              isNight
                ? 'border-gold-line bg-gold-soft text-gold-ink'
                : 'border-borderStrong bg-panelInset text-textPrimary'
            }`}
          >
            {isNight ? <Moon className="h-3.5 w-3.5" aria-hidden="true" /> : <Sun className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{isNight ? 'Night' : 'Day'}</span>
          </button>

          {/* 3. Weather */}
          <select
            aria-label="Weather condition"
            value={sc.weather || 'clear'}
            onChange={(e) => onChangeScenario({ ...scenarioParams, weather: e.target.value })}
            className="rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1.5 text-textPrimary"
          >
            <option value="clear">Weather: Clear</option>
            <option value="rain">Weather: Rain</option>
            <option value="fog">Weather: Fog</option>
            <option value="dust">Weather: Dust</option>
          </select>

          {/* 4. Vehicle */}
          <select
            aria-label="Vehicle type"
            data-testid="sim-F11-vehicle"
            value={sc.vehicle || 'car'}
            onChange={(e) => onChangeScenario({ ...scenarioParams, vehicle: e.target.value })}
            className="rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1.5 text-textPrimary"
          >
            <option value="car">Vehicle: Car</option>
            <option value="truck">Vehicle: Truck</option>
            <option value="two_wheeler">Vehicle: Two-wheeler</option>
            <option value="tractor">Vehicle: Tractor</option>
          </select>

          {/* 5. Driver */}
          <select
            aria-label="Driver behaviour"
            data-testid="sim-F08-enforcement"
            value={sc.driver || 'compliant'}
            onChange={(e) => onChangeScenario({ ...scenarioParams, driver: e.target.value })}
            className="rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1.5 text-textPrimary"
          >
            <option value="compliant">Driver: Compliant</option>
            <option value="v85">Driver: Observed v85</option>
            <option value="overspeed">Driver: Overspeed +20%</option>
          </select>
        </div>

        {/* 6. Settings drawer button */}
        <button
          type="button"
          data-testid="sim-settings-btn"
          onClick={() => setSettingsOpen(true)}
          aria-expanded={settingsOpen}
          className="inline-flex items-center gap-1.5 rounded-lg border border-borderStrong bg-panelInset px-3 py-1.5 font-semibold text-textPrimary hover:border-gold-line"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
          <span>Settings</span>
          {proposedFixes.length > 0 && (
            <span className="rounded-full bg-gold-soft px-1.5 py-0.5 text-[11px] font-bold text-gold-ink">
              {proposedFixes.length}
            </span>
          )}
        </button>
      </div>

      {/* Settings Side Drawer: fixes popover, camera lock, speed limit, season, layers, conditions, help */}
      <Drawer
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
          setFixesPopoverOpen(false);
        }}
        title="Simulation Settings"
        subtitle="Treatments, camera lock, visibility layers & assumptions"
      >
        {/* Fixes applied (N) button -> Checklist Popover */}
        <div className="relative space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold text-textSecondary">Proposed Fixes</span>
            <TagChip tag="Assumed" />
          </div>
          <button
            type="button"
            data-testid="sim-fixes-popover-btn"
            aria-expanded={fixesPopoverOpen}
            onClick={() => setFixesPopoverOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-xl border border-gold-line bg-panelInset px-3 py-2 text-body font-semibold text-textPrimary"
          >
            <span>Fixes applied ({proposedFixes.length}) &middot; {formatINR(totalProposedCost)}</span>
            <ChevronDown className={`h-4 w-4 transition-transform ${fixesPopoverOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>

          {fixesPopoverOpen && (
            <div
              data-testid="sim-fixes-popover"
              className="space-y-1.5 rounded-xl border border-borderStrong bg-panelRaised p-2.5"
            >
              {allProposed.length === 0 ? (
                <div className="text-caption text-textSecondary">No additional proposed fixes for this corridor.</div>
              ) : (
                allProposed.map((fx) => {
                  const active = proposedFixes.includes(fx.id);
                  return (
                    <button
                      key={fx.id}
                      type="button"
                      onClick={() => onToggleFix?.(fx.id)}
                      aria-pressed={active}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-caption ${
                        active ? 'border-gold-line bg-gold-soft text-textPrimary' : 'border-borderTone bg-panelInset text-textSecondary'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        {active ? (
                          <CheckSquare className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                        ) : (
                          <Square className="h-3.5 w-3.5 text-textMuted" aria-hidden="true" />
                        )}
                        <span className="font-medium">{fx.name}</span>
                      </span>
                      <span className="num-tabular shrink-0 text-gold-ink">{formatINR(fx.cost_inr)}</span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Camera lock */}
        <div className="space-y-1.5 border-t border-borderTone pt-3">
          <div className="text-caption font-semibold text-textSecondary">Camera lock (Both view)</div>
          <div
            data-testid="sim-camera-lock"
            className="flex gap-1 rounded-lg border border-borderStrong bg-panelInset p-1 text-caption"
          >
            {[
              ['synced', 'Synced'],
              ['leader', 'Leader'],
              ['independent', 'Independent'],
            ].map(([lk, lbl]) => (
              <button
                key={lk}
                type="button"
                onClick={() => onChangeCameraLock?.(lk)}
                aria-pressed={cameraLock === lk}
                className={`flex-1 rounded px-2 py-1 ${
                  cameraLock === lk ? 'bg-gold font-semibold text-bg' : 'text-textSecondary'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Season & Hour & Posted speed limit override */}
        <div className="grid grid-cols-2 gap-3 border-t border-borderTone pt-3 text-caption">
          <div className="space-y-1">
            <div className="font-semibold text-textSecondary">Season</div>
            <div className="flex gap-1 rounded-lg border border-borderStrong bg-panelInset p-0.5">
              {['dry', 'monsoon'].map((sn) => (
                <button
                  key={sn}
                  type="button"
                  onClick={() => onChangeScenario({ ...scenarioParams, season: sn })}
                  aria-pressed={sc.season === sn}
                  className={`flex-1 rounded px-2 py-1 capitalize ${
                    sc.season === sn ? 'bg-gold font-semibold text-bg' : 'text-textSecondary'
                  }`}
                >
                  {sn}
                </button>
              ))}
            </div>
          </div>

          <label className="space-y-1">
            <span className="block font-semibold text-textSecondary">After limit (km/h)</span>
            <input
              type="number"
              min={20}
              max={120}
              step={5}
              aria-label="Speed limit what-if stepper"
              value={overrideLimit ?? spec?.posted_speed_limit_kmh ?? ''}
              onChange={(e) => onChangeOverrideLimit(Number(e.target.value))}
              className="w-full rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1.5 text-textPrimary"
            />
          </label>
        </div>

        <div className="space-y-1 border-t border-borderTone pt-3 text-caption">
          <div className="flex justify-between">
            <span className="font-semibold text-textSecondary">Time of day</span>
            <span className="text-textPrimary">{hr}:00 ({isNight ? 'Night' : 'Day'})</span>
          </div>
          <input
            type="range"
            aria-label="Time of day hour"
            min={0}
            max={23}
            value={hr}
            onChange={(e) => onChangeScenario({ ...scenarioParams, hour: Number(e.target.value) })}
            className="w-full accent-gold"
          />
        </div>

        {/* Layers */}
        <div className="space-y-2 border-t border-borderTone pt-3 text-caption">
          <div className="font-semibold text-textSecondary">Canvas Layers</div>
          <div className="flex flex-wrap gap-1.5">
            {[
              ['geometry', 'Geometry & Surface'],
              ['defects', 'Defects (Illustrative)'],
              ['furniture', 'Furniture & Lights'],
              ['ladder', 'Decel Ladder'],
              ['users', 'Traffic & Pedestrians'],
              ['visibility', 'Visibility & Fog'],
              ['annotations', 'Annotations'],
            ].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                data-testid={k === 'furniture' ? 'sim-F14-furniture' : k === 'defects' ? 'sim-F06-defects' : undefined}
                onClick={() => onToggleLayer(k)}
                aria-pressed={layers[k]}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 ${
                  layers[k] ? 'border-tealSafe-line bg-tealSafe-soft text-tealSafe-ink' : 'border-borderTone text-textMuted'
                }`}
              >
                <Eye className="h-3 w-3" aria-hidden="true" />
                <span>{lbl}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            data-testid="sim-progressive-stagger-toggle"
            aria-pressed={Boolean(sc.progressive_layout)}
            onClick={() =>
              onChangeScenario({
                ...scenarioParams,
                progressive_layout: !Boolean(sc.progressive_layout),
              })
            }
            className={`mt-2 w-full rounded-lg border px-2.5 py-1.5 text-left font-medium ${
              sc.progressive_layout
                ? 'border-gold-line bg-gold-soft text-gold-ink'
                : 'border-borderStrong bg-panelInset text-textSecondary'
            }`}
          >
            Habit-proof progressive ladder stagger: {sc.progressive_layout ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* Conditions used & Assumptions */}
        <div data-testid="sim-F28-assumptions" className="space-y-1.5 border-t border-borderTone pt-3 text-caption text-textSecondary">
          <div className="font-semibold text-textPrimary">Conditions used &amp; Assumptions</div>
          <div className="flex flex-wrap gap-2">
            <span>Vehicle: {sc.vehicle} ({src.vehicle || 'Calculated'})</span>
            <span>Time: {sc.hour}:00 ({src.hour || 'Calculated'})</span>
            <span>Weather: {sc.weather} ({src.weather || 'Calculated'})</span>
            <span>Season: {sc.season} ({src.season || 'Calculated'})</span>
          </div>
          <div data-testid="sim-F18-village" className="text-textSecondary">
            Village peak windows:{' '}
            {(spec?.road_users?.village_windows || []).length > 0
              ? spec.road_users.village_windows.map((w) => `${w.label} (${w.start_hour}-${w.end_hour}h)`).join(' · ')
              : 'None active'}
          </div>
          <div className="text-textMuted">
            Fix unit costs and effect sizes come from config/fixes.yaml and config/sim.yaml (Assumed).
          </div>
        </div>

        {/* Keyboard shortcuts */}
        <div className="rounded-xl border border-borderTone bg-panelInset p-3 text-caption text-textSecondary">
          <strong className="text-textPrimary">Shortcuts:</strong> Space Play/Pause &middot; Left/Right Step &middot; [ / ] Speed &middot; C Camera &middot; V Vehicle &middot; N Night &middot; R Rain &middot; H Next Hazard
        </div>
      </Drawer>
    </>
  );
}

export function PlaybackBar({ spec, sim }) {
  const worldLen = Number(spec?.world?.length_m || 1000);
  const hazards = sim.hazards || [];

  return (
    <div
      data-testid="sim-playback-bar"
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-borderTone bg-panel px-3 py-2 text-caption"
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => sim.setPlaying((p) => !p)}
          aria-pressed={sim.playing}
          className="inline-flex items-center gap-1 rounded-lg bg-gold px-3 py-1.5 font-semibold text-bg"
        >
          {sim.playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{sim.playing ? 'Pause' : 'Play'}</span>
        </button>
        <button
          type="button"
          onClick={sim.stepBackward}
          aria-label="Step back"
          className="rounded-lg border border-borderStrong bg-panelInset p-1.5 text-textPrimary hover:border-gold-line"
        >
          <SkipBack className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={sim.stepForward}
          aria-label="Step forward"
          className="rounded-lg border border-borderStrong bg-panelInset p-1.5 text-textPrimary hover:border-gold-line"
        >
          <SkipForward className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => sim.resetTo(0)}
          aria-label="Replay"
          className="rounded-lg border border-borderStrong bg-panelInset p-1.5 text-textPrimary hover:border-gold-line"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Speed multiplier */}
      <div className="flex items-center gap-0.5 rounded-lg border border-borderStrong bg-panelInset p-0.5">
        {[0.5, 1, 2, 4, 8].map((sp) => (
          <button
            key={sp}
            type="button"
            onClick={() => sim.setSpeedMult(sp)}
            aria-pressed={sim.speedMult === sp}
            className={`rounded px-1.5 py-0.5 font-medium ${sim.speedMult === sp ? 'bg-gold font-bold text-bg' : 'text-textSecondary'}`}
          >
            {sp}x
          </button>
        ))}
      </div>

      {/* Scrubbable timeline with hazard ticks */}
      <div className="relative flex min-w-[180px] flex-1 items-center gap-2">
        <span className="num-tabular shrink-0 text-textSecondary">
          {sim.telemetry.sM}/{worldLen} m
        </span>
        <div className="relative flex-1 pt-1">
          <div aria-hidden="true" className="pointer-events-none relative mb-0.5 h-1.5 w-full">
            {hazards.map((hz, i) => {
              const pct = Math.max(0, Math.min(100, (hz.m / Math.max(1, worldLen)) * 100));
              const col = hz.label === 'Curve' ? 'bg-redDanger' : hz.label === 'Village crossing' ? 'bg-gold' : 'bg-amberAccent';
              return (
                <span
                  key={`${hz.label}-${i}`}
                  title={`${hz.label} (${hz.m} m)`}
                  className={`absolute top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full ${col}`}
                  style={{ left: `${pct}%` }}
                />
              );
            })}
          </div>
          <input
            type="range"
            aria-label="Corridor position scrubber"
            min={0}
            max={worldLen}
            value={sim.telemetry.sM}
            onChange={(e) => sim.resetTo(Number(e.target.value))}
            className="w-full accent-gold"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={sim.jumpNextHazard}
        className="inline-flex items-center gap-1 rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1.5 font-semibold text-gold-ink hover:border-gold-line"
      >
        <Compass className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Next hazard</span>
      </button>
    </div>
  );
}
