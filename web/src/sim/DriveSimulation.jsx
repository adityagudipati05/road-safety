import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useSimulation } from './useSimulation.js';
import { ControlBar, PlaybackBar } from './ControlBar.jsx';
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

export const SIM_PANEL_TABS = [
  { id: 'hazards', label: 'Hazards', testId: 'sim-panel-tab-hazards' },
  { id: 'stopping', label: 'Stopping & grip', testId: 'sim-panel-tab-stopping' },
  { id: 'risk', label: 'Risk', testId: 'sim-panel-tab-risk' },
  { id: 'report', label: 'Report', testId: 'sim-panel-tab-report' },
];

export function resolveSimPanelGroup(panelId) {
  const valid = SIM_PANEL_TABS.find((t) => t.id === panelId);
  return valid ? valid.id : 'hazards';
}

export function buildCompactKpiStrip(curTel, propTel) {
  if (!curTel || !propTel) return [];
  const rows = [
    {
      key: 'stopDistM',
      label: 'Stopping distance',
      before: curTel.stopDistM ?? 0,
      after: propTel.stopDistM ?? 0,
      unit: ' m',
      higherIsBetter: false,
    },
    {
      key: 'safeKmh',
      label: 'Safe speed',
      before: curTel.safeKmh ?? 0,
      after: propTel.safeKmh ?? 0,
      unit: ' km/h',
      higherIsBetter: true,
    },
    {
      key: 'gripRatio',
      label: 'Grip use',
      before: curTel.gripRatio ?? 0,
      after: propTel.gripRatio ?? 0,
      unit: '%',
      higherIsBetter: false,
    },
    {
      key: 'vKmh',
      label: 'Speed',
      before: curTel.vKmh ?? 0,
      after: propTel.vKmh ?? 0,
      unit: ' km/h',
      higherIsBetter: false,
    },
  ];
  return rows.map((r) => {
    const delta = Math.round((Number(r.after) - Number(r.before)) * 10) / 10;
    const improved = r.higherIsBetter ? delta > 0 : delta < 0;
    const worsened = r.higherIsBetter ? delta < 0 : delta > 0;
    return { ...r, delta, improved, worsened };
  });
}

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
  const [activePanel, setActivePanel] = useState('hazards');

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
  const kpiStrip = isSplit ? buildCompactKpiStrip(curTel, propTel) : [];
  const currentGroup = resolveSimPanelGroup(activePanel);

  return (
    <div className="space-y-3">
      <div className="sr-only" aria-live="polite">{sim.liveMsg}</div>

      {/* 1. Slim Scenario Bar (max 6 primary controls) */}
      <ControlBar
        spec={spec}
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

      {/* 2. Hero Scene (>= 480px tall, full width, corner camera selector) */}
      <Scene
        spec={spec}
        sim={sim}
        viewMode={viewMode}
        cameraLock={cameraLock}
        proposedFixes={proposedFixes}
        layers={layers}
      />

      {/* 3. Playback Bar directly under Scene */}
      <PlaybackBar spec={spec} sim={sim} />

      {/* 4. Single Sticky "Before -> After" KPI Strip (Both view only) */}
      {isSplit && (
        <div
          data-testid="sim-delta-bar"
          className="sticky top-0 z-30 grid grid-cols-2 gap-2 rounded-2xl border border-gold-line bg-panel/95 p-2.5 text-caption backdrop-blur lg:grid-cols-4"
        >
          {kpiStrip.map((item) => {
            const chipCls = item.improved
              ? 'border-tealSafe-line bg-tealSafe-soft text-tealSafe-ink'
              : item.worsened
              ? 'border-redDanger-line bg-redDanger-soft text-redDanger-ink'
              : 'border-borderTone bg-panelInset text-textMuted';
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-2 rounded-xl border border-borderTone bg-panelInset px-3 py-1.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-[11px] text-textSecondary">{item.label}</div>
                  <div className="num-tabular font-semibold text-textPrimary">
                    {item.before}{item.unit} &rarr; {item.after}{item.unit}
                  </div>
                </div>
                <span className={`num-tabular shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-bold ${chipCls}`}>
                  {item.delta > 0 ? `+${item.delta}` : item.delta}{item.unit}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* 5. Segmented Control: Hazards | Stopping & grip | Risk | Report */}
      <div className="space-y-3">
        <div
          data-testid="sim-panel-tabs"
          role="tablist"
          aria-label="Simulation analysis panels"
          className="inline-flex flex-wrap gap-1 rounded-xl border border-borderStrong bg-panel p-1 text-caption"
        >
          {SIM_PANEL_TABS.map((tab) => {
            const selected = currentGroup === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={tab.testId}
                aria-selected={selected}
                onClick={() => setActivePanel(tab.id)}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  selected ? 'bg-gold font-semibold text-bg' : 'text-textSecondary hover:text-textPrimary'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Active Panel Content (only one group mounted at a time) */}
        {currentGroup === 'hazards' && (
          <div data-testid="sim-panel-hazards" className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Minimap
                spec={spec}
                sM={curTel.sM}
                propSM={propTel.sM}
                viewMode={viewMode}
                onSeek={sim.resetTo}
                inline
              />
              <CrossSection
                section={curTel.section}
                scenario={spec.scenario}
                inline
                proposedFixes={proposedFixes}
              />
            </div>
            <LongProfile spec={spec} sM={curTel.sM} propSM={propTel.sM} viewMode={viewMode} />
            <Hud spec={spec} telemetry={sim.telemetry} splitTelemetry={sim.splitTelemetry} viewMode={viewMode} />
          </div>
        )}

        {currentGroup === 'stopping' && (
          <div data-testid="sim-panel-stopping" className="space-y-3">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <StoppingBar telemetry={sim.telemetry} splitTelemetry={sim.splitTelemetry} viewMode={viewMode} />
              <FrictionCircle telemetry={sim.telemetry} splitTelemetry={sim.splitTelemetry} spec={spec} viewMode={viewMode} />
            </div>
            <LadderStrip spec={spec} />
          </div>
        )}

        {currentGroup === 'risk' && (
          <div data-testid="sim-panel-risk">
            <RiskPanel spec={spec} onJumpSection={handleJumpSection} />
          </div>
        )}

        {currentGroup === 'report' && (
          <div data-testid="sim-panel-report">
            <Scorecard
              spec={spec}
              proposedFixes={proposedFixes}
              events={sim.events}
              onSeek={sim.resetTo}
              onSendToChat={handleSendToChat}
              sendingChat={sendingChat}
            />
          </div>
        )}
      </div>
    </div>
  );
}
