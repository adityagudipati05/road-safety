import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Contrast,
  Lock,
  Palette,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { useCaseContext } from '../context/CaseContext.jsx';
import { ColorLegend } from './ColorLegend.jsx';

export const NAV_TABS = [
  { to: '/', label: 'Assess', key: 'assess', alwaysOpen: true, activeClass: 'border-gold text-gold-ink bg-gold-soft' },
  { to: '/twin', label: 'Case Twin & Fixes', key: 'twin', activeClass: 'border-blueGeom text-blueGeom-ink bg-blueGeom-soft' },
  { to: '/night', label: 'Night Visibility', key: 'night_visibility', activeClass: 'border-amberAccent text-amberAccent-ink bg-amberAccent-soft' },
  { to: '/safespeed', label: 'Safe Speed & Trap', key: 'safe_speed', activeClass: 'border-blueGeom text-blueGeom-ink bg-blueGeom-soft' },
  { to: '/surface', label: 'Surface & Defects', key: 'surface_defects', activeClass: 'border-magentaSurface text-magentaSurface-ink bg-magentaSurface-soft' },
  { to: '/whatif', label: 'What-If & Severity', key: 'whatif', activeClass: 'border-violetSim text-violetSim-ink bg-violetSim-soft' },
  { to: '/budget', label: 'Budget Planner', key: 'budget', activeClass: 'border-gold text-gold-ink bg-gold-soft' },
  { to: '/simulation', label: 'Simulation', key: 'simulation', activeClass: 'border-blueGeom text-blueGeom-ink bg-blueGeom-soft' },
  { to: '/modellab', label: 'Model Lab & Explorer', key: 'model_lab', alwaysOpen: true, activeClass: 'border-indigoMl text-indigoMl-ink bg-indigoMl-soft' },
  { to: '/about', label: 'About', key: 'about', alwaysOpen: true, activeClass: 'border-slateCalc text-slateCalc-ink bg-slateCalc-soft' },
];

export function Navbar() {
  const {
    health,
    cases,
    activeCaseId,
    activeCase,
    readiness,
    mode,
    setMode,
    theme,
    toggleTheme,
    selectCase,
    resetSession,
  } = useCaseContext();

  const [showLegend, setShowLegend] = useState(false);

  const prov = health?.data_provenance;
  const bannerText = prov
    ? `${prov.is_simulated ? 'Simulated training corpus' : `Real data (${(prov.source_names || []).join(', ')})`}. ${prov.years_label || ''} (${(prov.row_counts?.stretch_year || 0).toLocaleString('en-IN')} stretch-year rows). ${prov.is_simulated ? 'Replace with iRAD/eDAR records for deployment.' : ''}`
    : 'Connecting to Road Safety Digital Twin backend...';

  return (
    <header className="sticky top-0 z-40 border-b border-borderTone bg-bg/95 backdrop-blur">
      {/* Dynamic data provenance banner */}
      <div className="border-b border-amberAccent-line bg-amberAccent-soft px-4 py-1.5 text-center text-xs text-amberAccent-ink">
        {bannerText}
      </div>

      <div className="mx-auto max-w-[1440px] px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold text-bg">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="text-base font-bold leading-tight text-textPrimary">
                Road Safety Digital Twin
              </div>
              <div className="text-[11px] text-textSecondary">
                Intake-First Road Engineer · Active Case:{' '}
                <span className="font-semibold text-gold-ink">
                  {activeCase?.label || activeCaseId || 'None — describe a road on Assess'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {cases.length > 0 && (
              <div className="flex items-center gap-1.5">
                <label htmlFor="case-switcher" className="text-textMuted">Case:</label>
                <select
                  id="case-switcher"
                  value={activeCaseId || ''}
                  onChange={(e) => selectCase(e.target.value)}
                  className="rounded-lg border border-borderStrong bg-panel px-2.5 py-1.5 text-textPrimary"
                >
                  {cases.map((c) => (
                    <option key={c.case_id} value={c.case_id}>
                      {c.label || c.case_id}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="inline-flex rounded-lg border border-borderStrong bg-panel p-0.5" role="group" aria-label="Seasonal risk mode">
              <button
                type="button"
                onClick={() => setMode('dry')}
                aria-pressed={mode === 'dry'}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  mode === 'dry' ? 'bg-gold text-bg font-semibold' : 'text-textSecondary hover:text-textPrimary'
                }`}
              >
                Dry
              </button>
              <button
                type="button"
                onClick={() => setMode('monsoon')}
                aria-pressed={mode === 'monsoon'}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  mode === 'monsoon' ? 'bg-blueGeom text-bg font-semibold' : 'text-textSecondary hover:text-textPrimary'
                }`}
              >
                Monsoon
              </button>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-pressed={theme === 'high-contrast'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-borderStrong bg-panel px-2.5 py-1.5 text-textSecondary hover:text-textPrimary"
              title="Toggle Night / High-Contrast accessibility theme"
            >
              <Contrast className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{theme === 'high-contrast' ? 'High Contrast' : 'Night'}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowLegend((v) => !v)}
                aria-expanded={showLegend}
                className="inline-flex items-center gap-1.5 rounded-lg border border-borderStrong bg-panel px-2.5 py-1.5 text-textSecondary hover:text-textPrimary"
              >
                <Palette className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                <span>Colour Guide</span>
              </button>
              {showLegend && (
                <div className="absolute right-0 top-10 z-50 w-80 rounded-xl border border-borderStrong bg-panelRaised p-3 shadow-2xl">
                  <ColorLegend />
                </div>
              )}
            </div>

            {cases.length > 0 && (
              <button
                type="button"
                onClick={resetSession}
                className="inline-flex items-center gap-1 rounded-lg border border-borderStrong bg-panel px-2.5 py-1.5 text-textSecondary hover:border-redDanger-line hover:text-redDanger-ink"
                title="Clear session and start a fresh empty assessment"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New Session</span>
              </button>
            )}
          </div>
        </div>

        <nav aria-label="Main dashboard sections" className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1">
          {NAV_TABS.map((tab) => {
            const tabState = tab.alwaysOpen ? null : readiness[tab.key];
            const status = tabState?.status || (activeCase ? 'locked' : 'locked');
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.to === '/'}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border-b-2 px-3 py-1.5 text-xs font-medium transition ${
                    isActive
                      ? tab.activeClass
                      : 'border-transparent text-textSecondary hover:bg-panelRaised hover:text-textPrimary'
                  }`
                }
              >
                {!tab.alwaysOpen && (
                  <>
                    {status === 'ready' && <CheckCircle2 className="h-3.5 w-3.5 text-tealSafe-ink" aria-label="Ready" />}
                    {status === 'partial' && <AlertTriangle className="h-3.5 w-3.5 text-amberAccent-ink" aria-label="Partial inputs" />}
                    {status === 'locked' && <Lock className="h-3 w-3 text-textMuted" aria-label="Locked" />}
                  </>
                )}
                <span>{tab.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
