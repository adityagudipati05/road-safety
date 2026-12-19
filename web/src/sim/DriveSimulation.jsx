import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { computeLiveDeltas, useSimulation } from './useSimulation.js';
import { ControlBar } from './ControlBar.jsx';
import { Scene } from './Scene.jsx';
import { Minimap } from './Minimap.jsx';
import { CrossSection } from './CrossSection.jsx';
import { LongProfile } from './LongProfile.jsx';
import { Hud } from './Hud.jsx';
import { LadderStrip } from './LadderStrip.jsx';
import { StoppingBar } from './StoppingBar.jsx';
import { FrictionCircle } from './FrictionCircle.jsx';
import { RiskPanel } from './RiskPanel.jsx';
import { Scorecard } from './Scorecard.jsx';

export function DriveSimulation({
  spec,
  scenarioParams,
  onChangeScenario,
  viewMode = 'current',
  onChangeViewMode,
  cameraLock = 'synced',
  onChangeCameraLock,
  proposedFixes,
  onToggleFix,
  overrideLimit,
  onChangeOverrideLimit,
}) {
  const [layers, setLayers] = useState({
    geometry: true,
    defects: true,
    furniture: true,
    ladder: true,
    users: true,
    visibility: true,
    annotations: true,
  });
  const [sendingChat, setSendingChat] = useState(false);

  const sim = useSimulation(spec, {
    proposedFixes,
    overrideLimitKmh: overrideLimit,
    viewMode,
    cameraLock,
  });

  // Keyboard shortcuts: Space play/pause, Left/Right step, [ / ] speed, C camera, V vehicle, N night, R rain, H next hazard
  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        sim.setPlaying((p) => !p);
      } else if (e.key === 'ArrowRight') {
        sim.stepForward();
      } else if (e.key === 'ArrowLeft') {
        sim.stepBackward();
      } else if (e.key === '[') {
        sim.setSpeedMult((s) => Math.max(0.5, s / 2));
      } else if (e.key === ']') {
        sim.setSpeedMult((s) => Math.min(8, s * 2));
      } else if (e.key.toLowerCase() === 'c') {
        const order = ['follow', 'chase', 'overview'];
        sim.setCameraMode((m) => order[(order.indexOf(m) + 1) % order.length]);
      } else if (e.key.toLowerCase() === 'v') {
        const order = ['car', 'truck', 'two_wheeler', 'tractor'];
        const cur = spec?.scenario?.vehicle || 'car';
        onChangeScenario({ ...scenarioParams, vehicle: order[(order.indexOf(cur) + 1) % order.length] });
      } else if (e.key.toLowerCase() === 'n') {
        const hr = Number(spec?.scenario?.hour ?? 11);
        onChangeScenario({ ...scenarioParams, hour: hr >= 18 || hr < 6 ? 11 : 22 });
      } else if (e.key.toLowerCase() === 'r') {
        const isRain = spec?.scenario?.weather === 'rain';
        onChangeScenario({ ...scenarioParams, weather: isRain ? 'clear' : 'rain', season: isRain ? 'dry' : 'monsoon' });
      } else if (e.key.toLowerCase() === 'h') {
        sim.jumpNextHazard();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sim, spec, scenarioParams, onChangeScenario]);

  if (!spec) return null;

  const handleToggleLayer = (k) => setLayers((prev) => ({ ...prev, [k]: !prev[k] }));
  const handleJumpSection = (secId) => {
    const found = (spec.sections || []).find((s) => s.id === secId);
    if (found) sim.resetTo(Math.max(0, found.start_m - 30));
  };

  const handleSendToChat = async () => {
    setSendingChat(true);
    try {
      await api.runCaseSimulation(spec.case_id, {
        ...scenarioParams,
        proposed_fixes: proposedFixes,
        override_limit_kmh: overrideLimit,
        use_proposed: viewMode === 'proposed',
        post_to_chat: true,
      });
    } finally {
      setSendingChat(false);
    }
  };

  const curTel = sim.splitTelemetry?.current || sim.telemetry;
  const propTel = sim.splitTelemetry?.proposed || sim.telemetry;
  const isSplit = viewMode === 'split';
  const liveDeltas = isSplit ? computeLiveDeltas(curTel, propTel) : [];

  return (
    <div className="space-y-4">
      <div className="sr-only" aria-live="polite">{sim.liveMsg}</div>

      <ControlBar
        spec={spec}
        sim={sim}
        scenarioParams={scenarioParams}
        onChangeScenario={onChangeScenario}
        viewMode={viewMode}
        onChangeViewMode={onChangeViewMode}
        cameraLock={cameraLock}
        onChangeCameraLock={onChangeCameraLock}
        proposedFixes={proposedFixes}
        onToggleFix={onToggleFix}
        layers={layers}
        onToggleLayer={handleToggleLayer}
        overrideLimit={overrideLimit}
        onChangeOverrideLimit={onChangeOverrideLimit}
      />

      {/* Primary Viewport Scene (>=480px tall on md+, >=240px stacked on mobile in split mode) */}
      <Scene
        spec={spec}
        sim={sim}
        viewMode={viewMode}
        cameraLock={cameraLock}
        proposedFixes={proposedFixes}
        layers={layers}
      >
        {!isSplit && (
          <>
            <Minimap spec={spec} sM={sim.telemetry.sM} onSeek={sim.resetTo} />
            <CrossSection section={sim.telemetry.section} scenario={spec.scenario} />
          </>
        )}
      </Scene>

      {/* Sticky Live Delta Bar under Scene in Before + After split comparison */}
      {isSplit && (
        <div
          data-testid="sim-delta-bar"
          className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-line bg-panel/95 px-3 py-2 text-xs backdrop-blur"
        >
          <span className="font-semibold text-gold-ink">Live Before vs After Delta</span>
          {liveDeltas.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {liveDeltas.map((d) => {
                const chipCls = d.improved
                  ? 'bg-tealSafe-soft text-tealSafe-ink border-tealSafe-line'
                  : d.worsened
                  ? 'bg-redDanger-soft text-redDanger-ink border-redDanger-line'
                  : 'bg-panelInset text-textMuted border-borderTone';
                return (
                  <div key={d.key} className="inline-flex items-center gap-1.5 rounded-lg border border-borderTone bg-panelInset px-2 py-1">
                    <span className="text-[11px] text-textSecondary">{d.label}:</span>
                    <span className="font-medium text-textPrimary">
                      {d.before}{d.unit} &rarr; {d.after}{d.unit}
                    </span>
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${chipCls}`}>
                      {d.delta > 0 ? `+${d.delta}` : d.delta}{d.unit}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <span className="text-[11px] text-textSecondary">
              Both runs match at {curTel.sM} m (approach a hazard or toggle fixes to compare).
            </span>
          )}
        </div>
      )}

      {/* Split mode places Minimap and CrossSection outside the panes so nothing overlaps the divider */}
      {isSplit && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Minimap spec={spec} sM={curTel.sM} propSM={propTel.sM} viewMode="split" onSeek={sim.resetTo} inline />
          <CrossSection section={curTel.section} scenario={spec.scenario} inline proposedFixes={proposedFixes} />
        </div>
      )}

      {/* Synced Longitudinal Profile */}
      <LongProfile spec={spec} sM={curTel.sM} propSM={propTel.sM} viewMode={viewMode} />

      {/* Decision Row: Ladder + Stopping Bar + Friction Circle */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <LadderStrip spec={spec} />
        <StoppingBar telemetry={sim.telemetry} splitTelemetry={sim.splitTelemetry} viewMode={viewMode} />
        <FrictionCircle telemetry={sim.telemetry} splitTelemetry={sim.splitTelemetry} spec={spec} viewMode={viewMode} />
      </div>

      {/* Numbers Row: Default 8 HUD cards (+4 expander) */}
      <Hud spec={spec} telemetry={sim.telemetry} splitTelemetry={sim.splitTelemetry} viewMode={viewMode} />

      {/* Risk & Scenario Severity */}
      <RiskPanel spec={spec} onJumpSection={handleJumpSection} />

      {/* Scorecard */}
      <Scorecard spec={spec} proposedFixes={proposedFixes} onSendToChat={handleSendToChat} sendingChat={sendingChat} />
    </div>
  );
}
