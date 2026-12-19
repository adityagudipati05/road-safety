import React, { useState } from 'react';
import { Camera, Compass, Eye, HelpCircle, Layers, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { TagChip } from '../components/TagChip.jsx';

export function ControlBar({
  spec,
  sim,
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
  const [showLayers, setShowLayers] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const sc = spec?.scenario || {};
  const src = sc.source || {};
  const worldLen = Number(spec?.world?.length_m || 1000);
  const windows = spec?.road_users?.village_windows || [];

  const applyPreset = (patch) => {
    const { view, ...rest } = patch;
    if (view && onChangeViewMode) {
      onChangeViewMode(view);
    }
    if (Object.keys(rest).length > 0 || !view) {
      onChangeScenario({ ...scenarioParams, ...rest });
    }
  };

  return (
    <div data-testid="sim-F30-controls" className="space-y-2.5 rounded-2xl border border-borderTone bg-panel p-3.5 text-xs">
      {/* Row 1: Playback, Camera, Speed, Presets, Layer & Help triggers */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => sim.setPlaying((p) => !p)}
            aria-pressed={sim.playing}
            className="inline-flex items-center gap-1 rounded-lg bg-gold px-3 py-1.5 font-semibold text-bg"
          >
            {sim.playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{sim.playing ? 'Pause' : 'Play'}</span>
          </button>
          <button type="button" onClick={sim.stepBackward} aria-label="Step back" className="rounded-lg border border-borderStrong bg-panelInset p-1.5 text-textPrimary hover:border-gold-line">
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={sim.stepForward} aria-label="Step forward" className="rounded-lg border border-borderStrong bg-panelInset p-1.5 text-textPrimary hover:border-gold-line">
            <SkipForward className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => sim.resetTo(0)} aria-label="Replay" className="rounded-lg border border-borderStrong bg-panelInset p-1.5 text-textPrimary hover:border-gold-line">
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center gap-1 rounded-lg border border-borderStrong bg-panelInset p-0.5">
            {[0.5, 1, 2, 4, 8].map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => sim.setSpeedMult(sp)}
                aria-pressed={sim.speedMult === sp}
                className={`rounded px-1.5 py-0.5 font-medium ${sim.speedMult === sp ? 'bg-gold text-bg font-bold' : 'text-textSecondary'}`}
              >
                {sp}x
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-borderStrong bg-panelInset p-0.5">
            <Camera className="ml-1 h-3.5 w-3.5 text-blueGeom-ink" aria-hidden="true" />
            {['follow', 'chase', 'overview'].map((cam) => (
              <button
                key={cam}
                type="button"
                onClick={() => sim.setCameraMode(cam)}
                aria-pressed={sim.cameraMode === cam}
                className={`rounded px-2 py-0.5 capitalize ${sim.cameraMode === cam ? 'bg-blueGeom text-bg font-semibold' : 'text-textSecondary'}`}
              >
                {cam}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={sim.jumpNextHazard}
            className="inline-flex items-center gap-1 rounded-lg border border-orangeAccent-line bg-orangeAccent-soft px-2.5 py-1 font-semibold text-orangeAccent-ink"
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Hazard jump</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Case-supported presets */}
          {[
            ['As described', {}],
            ['Night + rain + truck', { vehicle: 'truck', hour: 22, weather: 'rain', season: 'monsoon' }],
            ['Peak school hour', { hour: 8, weather: 'clear', season: 'dry' }],
            ['Fog morning', { hour: 6, weather: 'fog' }],
            ['Proposed fixes', { view: 'proposed' }],
          ].map(([lbl, patch]) => (
            <button
              key={lbl}
              type="button"
              onClick={() => applyPreset(patch)}
              className="rounded-lg border border-borderStrong bg-panelInset px-2 py-1 text-[11px] text-textSecondary hover:border-gold-line hover:text-gold-ink"
            >
              {lbl}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setShowLayers((s) => !s)}
            aria-pressed={showLayers}
            className="inline-flex items-center gap-1 rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1 text-textPrimary"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Layers</span>
          </button>
          <button
            type="button"
            onClick={() => setShowHelp((s) => !s)}
            aria-label="Keyboard shortcuts help"
            className="rounded-lg border border-borderStrong bg-panelInset p-1.5 text-textSecondary hover:text-textPrimary"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2: Scrubber + Scenario switches (Vehicle, Hour, Weather, Season, Driver, View, Limit) */}
      <div className="flex flex-wrap items-center gap-3 border-t border-borderTone pt-2.5">
        <div className="flex min-w-[180px] flex-1 items-center gap-2">
          <span className="text-textSecondary">Pos {sim.telemetry.sM}/{worldLen}m</span>
          <input
            type="range"
            aria-label="Corridor position scrubber"
            min={0}
            max={worldLen}
            value={sim.telemetry.sM}
            onChange={(e) => sim.resetTo(Number(e.target.value))}
            className="flex-1 accent-gold"
          />
        </div>

        <div data-testid="sim-F11-vehicle" className="flex items-center gap-1 rounded-lg border border-borderStrong bg-panelInset p-0.5">
          {['car', 'truck', 'two_wheeler', 'tractor'].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => onChangeScenario({ ...scenarioParams, vehicle: v })}
              aria-pressed={sc.vehicle === v}
              className={`rounded px-2 py-0.5 capitalize ${sc.vehicle === v ? 'bg-gold font-semibold text-bg' : 'text-textSecondary'}`}
            >
              {v.replace('_', ' ')}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-textSecondary">Hour {sc.hour}:00 ({Number(sc.hour) >= 18 || Number(sc.hour) < 6 ? 'Night' : 'Day'})</span>
          <input
            type="range"
            aria-label="Time of day hour"
            min={0}
            max={23}
            value={Number(sc.hour ?? 11)}
            onChange={(e) => onChangeScenario({ ...scenarioParams, hour: Number(e.target.value) })}
            className="w-24 accent-amberAccent"
          />
        </div>

        <select
          aria-label="Weather condition"
          value={sc.weather || 'clear'}
          onChange={(e) => onChangeScenario({ ...scenarioParams, weather: e.target.value })}
          className="rounded-lg border border-borderStrong bg-panelInset px-2 py-1 text-textPrimary"
        >
          <option value="clear">Weather: Clear</option>
          <option value="rain">Weather: Rain</option>
          <option value="fog">Weather: Fog</option>
          <option value="dust">Weather: Dust</option>
        </select>

        <div className="flex gap-1 rounded-lg border border-borderStrong bg-panelInset p-0.5">
          {['dry', 'monsoon'].map((sn) => (
            <button
              key={sn}
              type="button"
              onClick={() => onChangeScenario({ ...scenarioParams, season: sn })}
              aria-pressed={sc.season === sn}
              className={`rounded px-2 py-0.5 capitalize ${sc.season === sn ? 'bg-blueGeom font-semibold text-bg' : 'text-textSecondary'}`}
            >
              {sn}
            </button>
          ))}
        </div>

        <select
          aria-label="Driver behaviour"
          data-testid="sim-F08-enforcement"
          value={sc.driver || 'compliant'}
          onChange={(e) => onChangeScenario({ ...scenarioParams, driver: e.target.value })}
          className="rounded-lg border border-borderStrong bg-panelInset px-2 py-1 text-textPrimary"
        >
          <option value="compliant">Driver: Compliant</option>
          <option value="v85">Driver: Observed v85</option>
          <option value="overspeed">Driver: Overspeed +20%</option>
        </select>

        <div
          data-testid="sim-F24-compare"
          title="Compare the current road (Before) side by side with selected fixes (After)"
          className="flex flex-wrap items-center gap-1 rounded-lg border border-borderStrong bg-panelInset p-0.5"
        >
          <span className="pl-1.5 pr-1 text-[11px] font-semibold text-textSecondary">Compare</span>
          {[
            ['current', 'Before'],
            ['proposed', 'After'],
            ['split', 'Before + After'],
          ].map(([vm, lbl]) => (
            <button
              key={vm}
              type="button"
              onClick={() => onChangeViewMode?.(vm)}
              aria-pressed={viewMode === vm}
              className={`rounded px-2 py-0.5 ${viewMode === vm ? 'bg-violetSim font-semibold text-bg' : 'text-textSecondary'}`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div
          data-testid="sim-camera-lock"
          title="Synced keeps both panes showing the exact same road hazard; Leader tracks whichever car is ahead; Independent follows each car separately"
          className="flex items-center gap-1 rounded-lg border border-borderStrong bg-panelInset p-0.5"
        >
          <span className="pl-1.5 pr-1 text-[11px] font-semibold text-textSecondary">Camera lock</span>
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
              className={`rounded px-2 py-0.5 ${cameraLock === lk ? 'bg-tealSafe font-semibold text-bg' : 'text-textSecondary'}`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-1 text-textSecondary">
          <span>Limit:</span>
          <input
            type="number"
            min={20}
            max={120}
            step={5}
            aria-label="Speed limit what-if stepper"
            value={overrideLimit ?? spec?.posted_speed_limit_kmh ?? ''}
            onChange={(e) => onChangeOverrideLimit(Number(e.target.value))}
            className="w-16 rounded border border-borderStrong bg-panelInset px-1.5 py-0.5 text-textPrimary"
          />
          <span>km/h</span>
        </label>
      </div>

      {/* Conditions Provenance Strip + Proposed Fix Toggles */}
      <div data-testid="sim-F28-assumptions" className="space-y-2 border-t border-borderTone pt-2 text-[11px] text-textSecondary">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-textPrimary">Conditions used:</span>
            <span>Vehicle: {sc.vehicle} <TagChip tag={src.vehicle || 'Unspecified'} /></span>
            <span>Time: {sc.hour}:00 <TagChip tag={src.hour || 'Unspecified'} /></span>
            <span>Weather: {sc.weather} <TagChip tag={src.weather || 'Unspecified'} /></span>
            <span>Season: {sc.season} <TagChip tag={src.season || 'Unspecified'} /></span>
            {spec?.furniture?.camera && <span className="text-violetSim-ink">Camera enforcement zone active</span>}
          </div>
          {windows.length > 0 && (
            <span data-testid="sim-F18-village" className={windows.some((w) => w.in_peak) ? 'font-semibold text-orangeAccent-ink' : 'text-textMuted'}>
              Peak windows: {windows.map((w) => `${w.label} (${w.start_hour}-${w.end_hour}h -> ${w.suggested_speed_kmh} km/h)`).join(' · ')}
            </span>
          )}
        </div>

        {(spec?.furniture?.proposed || []).length > 0 && onToggleFix && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-textPrimary">Proposed fixes:</span>
            {(spec.furniture.proposed || []).map((fx) => {
              const on = proposedFixes.includes(fx.id);
              return (
                <button
                  key={fx.id}
                  type="button"
                  onClick={() => onToggleFix(fx.id)}
                  aria-pressed={on}
                  className={`rounded-lg border px-2 py-0.5 text-[11px] transition-colors ${
                    on ? 'border-gold bg-gold font-semibold text-bg' : 'border-borderStrong bg-panelInset text-textSecondary hover:border-gold-line'
                  }`}
                >
                  {fx.name}
                </button>
              );
            })}
            <TagChip tag="Assumed" />
          </div>
        )}
      </div>

      {showLayers && (
        <div className="flex flex-wrap gap-2 rounded-lg border border-borderStrong bg-panelInset p-2">
          {[
            ['geometry', 'Geometry & Surface'],
            ['defects', 'Defects (Illustrative)'],
            ['furniture', 'Furniture & Lights'],
            ['ladder', 'Decel Ladder'],
            ['users', 'Traffic & Pedestrians'],
            ['visibility', 'Visibility & Fog'],
            ['annotations', 'SHAP & Flags'],
          ].map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              data-testid={k === 'furniture' ? 'sim-F14-furniture' : k === 'defects' ? 'sim-F06-defects' : undefined}
              onClick={() => onToggleLayer(k)}
              aria-pressed={layers[k]}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 ${layers[k] ? 'border-tealSafe bg-tealSafe-soft text-tealSafe-ink' : 'border-borderTone text-textMuted'}`}
            >
              <Eye className="h-3 w-3" /> {lbl}
            </button>
          ))}
        </div>
      )}

      {showHelp && (
        <div className="rounded-lg border border-gold-line bg-gold-soft p-2.5 text-[11px] text-textPrimary">
          <strong>Shortcuts:</strong> Space Play/Pause · Arrow Left/Right Step · [ / ] Speed · C Camera · V Vehicle · N Night · R Rain · H Next Hazard
        </div>
      )}
    </div>
  );
}
