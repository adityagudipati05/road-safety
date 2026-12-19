import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useSimulation } from './useSimulation.js';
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
import { FixPanel } from './FixPanel.jsx';
import { EventLog } from './EventLog.jsx';
import { Scorecard } from './Scorecard.jsx';
import { AssumptionsDrawer } from './AssumptionsDrawer.jsx';

export function DriveSimulation({ spec, scenarioParams, onChangeScenario, proposedFixes, onToggleFix, overrideLimit, onChangeOverrideLimit }) {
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
    viewMode: scenarioParams.view || 'current',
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
        use_proposed: scenarioParams.view === 'proposed',
        post_to_chat: true,
      });
    } finally {
      setSendingChat(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="sr-only" aria-live="polite">{sim.liveMsg}</div>

      <ControlBar
        spec={spec}
        sim={sim}
        scenarioParams={scenarioParams}
        onChangeScenario={onChangeScenario}
        layers={layers}
        onToggleLayer={handleToggleLayer}
        overrideLimit={overrideLimit}
        onChangeOverrideLimit={onChangeOverrideLimit}
      />

      {/* Primary Viewport Scene (>=480px tall, fills width, minimap & cross-section insets) */}
      <Scene
        spec={spec}
        sim={sim}
        viewMode={scenarioParams.view || 'current'}
        proposedFixes={proposedFixes}
        layers={layers}
      >
        <Minimap spec={spec} sM={sim.telemetry.sM} onSeek={sim.resetTo} />
        <CrossSection section={sim.telemetry.section} scenario={spec.scenario} />
      </Scene>

      {/* Synced Longitudinal Profile */}
      <LongProfile spec={spec} sM={sim.telemetry.sM} />

      {/* Decision Row: Ladder + Stopping Bar + Friction Circle */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <LadderStrip spec={spec} />
        <StoppingBar telemetry={sim.telemetry} />
        <FrictionCircle telemetry={sim.telemetry} spec={spec} />
      </div>

      {/* Numbers Row: Default 8 HUD cards (+4 expander) */}
      <Hud spec={spec} telemetry={sim.telemetry} />

      {/* Analysis Row: Risk/Severity + Fixes/Comparison */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <RiskPanel spec={spec} onJumpSection={handleJumpSection} />
        <FixPanel spec={spec} proposedFixes={proposedFixes} onToggleFix={onToggleFix} />
      </div>

      {/* Scorecard & Event Log */}
      <Scorecard spec={spec} onSendToChat={handleSendToChat} sendingChat={sendingChat} />
      <EventLog events={sim.events} onSeek={sim.resetTo} />

      {/* Provenance, Unknowns & Assumptions Drawer */}
      <AssumptionsDrawer spec={spec} />
    </div>
  );
}
