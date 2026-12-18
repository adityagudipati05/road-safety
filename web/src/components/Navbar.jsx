import React from 'react';
import { NavLink } from 'react-router-dom';
import { RotateCcw, ShieldAlert } from 'lucide-react';
import { useCaseContext } from '../context/CaseContext.jsx';

export const NAV_TABS = [
  { to: '/', label: 'Assess', activeClass: 'border-gold text-gold-ink bg-gold-soft' },
  { to: '/fixes', label: 'Fixes', activeClass: 'border-gold text-gold-ink bg-gold-soft' },
  { to: '/speed', label: 'Safe Speed', activeClass: 'border-blueGeom text-blueGeom-ink bg-blueGeom-soft' },
  { to: '/plan', label: 'What-if & Budget', activeClass: 'border-violetSim text-violetSim-ink bg-violetSim-soft' },
  { to: '/simulation', label: 'Simulation', activeClass: 'border-blueGeom text-blueGeom-ink bg-blueGeom-soft' },
];

export function Navbar() {
  const { activeCase, resetSession } = useCaseContext();

  return (
    <header className="sticky top-0 z-40 border-b border-borderTone bg-bg/95 backdrop-blur">
      <div className="mx-auto max-w-[1440px] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold text-bg">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="text-base font-bold leading-tight text-textPrimary">
                Road Safety Digital Twin
              </div>
              <div className="text-xs text-textSecondary">
                {activeCase?.label || 'Describe a road stretch to assess fatal & serious crash risk'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={resetSession}
            className="inline-flex items-center gap-1.5 rounded-lg border border-borderStrong bg-panel px-3 py-1.5 text-xs text-textSecondary hover:text-textPrimary"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New session</span>
          </button>
        </div>

        <nav aria-label="Main Navigation" className="mt-3 flex flex-wrap gap-2">
          {NAV_TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.to === '/'}
              className={({ isActive }) =>
                `inline-flex items-center rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? `${tab.activeClass} font-semibold`
                    : 'border-borderTone bg-panel text-textSecondary hover:border-borderStrong hover:text-textPrimary'
                }`
              }
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  );
}
