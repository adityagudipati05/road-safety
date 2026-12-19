import React from 'react';
import { NavLink } from 'react-router-dom';
import { Car, LayoutDashboard, RotateCcw, ShieldAlert } from 'lucide-react';
import { useCaseContext } from '../context/CaseContext.jsx';

export const NAV_TABS = [
  {
    to: '/',
    label: 'Assess & Plan',
    subtitle: 'Intake, Risk, Fixes, Safe Speed & Budget',
    icon: LayoutDashboard,
    activeClass: 'border-gold text-gold-ink bg-gold-soft',
  },
  {
    to: '/simulation',
    label: 'Simulation',
    subtitle: 'Live Corridor Drive & Stopping Distance',
    icon: Car,
    activeClass: 'border-blueGeom text-blueGeom-ink bg-blueGeom-soft',
  },
];

export function Navbar() {
  const { activeCase, activeResult, resetSession } = useCaseContext();
  const scored = Boolean(activeResult?.scored);

  return (
    <header className="sticky top-0 z-40 border-b border-borderTone backdrop-blur-md">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-bg opacity-80" />
      <div className="relative z-10 mx-auto max-w-[1440px] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gold text-bg">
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

          <div className="flex items-center gap-2">
            {scored && (
              <span className="hidden rounded-full border border-tealSafe-line bg-tealSafe-soft px-2.5 py-1 text-[11px] font-semibold text-tealSafe-ink sm:inline-flex">
                Case Active
              </span>
            )}
            <button
              type="button"
              onClick={resetSession}
              className="inline-flex items-center gap-1.5 rounded-lg border border-borderStrong bg-panel px-3 py-1.5 text-xs text-textSecondary hover:text-textPrimary"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New session</span>
            </button>
          </div>
        </div>

        <nav aria-label="Main Navigation" className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.to === '/'}
                className={({ isActive }) =>
                  `flex items-center justify-between gap-3 rounded-xl border px-4 py-2 text-xs transition-colors ${
                    isActive
                      ? `${tab.activeClass} font-semibold`
                      : 'border-borderTone bg-panel text-textSecondary hover:border-borderStrong hover:text-textPrimary'
                  }`
                }
              >
                <div className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="text-left">
                    <div className="text-sm font-semibold leading-tight">{tab.label}</div>
                    <div className="text-[11px] opacity-85">{tab.subtitle}</div>
                  </div>
                </div>
              </NavLink>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
