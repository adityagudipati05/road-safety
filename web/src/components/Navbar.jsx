import React from 'react';
import { NavLink } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';

export const NAV_TABS = [
  { to: '/', label: 'Overview' },
  { to: '/priority', label: 'Priority List' },
  { to: '/twin', label: 'Stretch Detail' },
  { to: '/night', label: 'Night Visibility' },
  { to: '/safespeed', label: 'Safe Speed & Trap' },
  { to: '/surface', label: 'Surface' },
  { to: '/budget', label: 'Budget Planner' },
  { to: '/whatif', label: 'What-If' },
  { to: '/simulation', label: 'Simulation' },
  { to: '/analytics', label: 'Analytics' },
  { to: '/modellab', label: 'Model Lab' },
  { to: '/about', label: 'About' },
];

export function Navbar({ selectedStretchId, mode, onModeChange, states, roadClasses, stateFilter, onStateChange, roadClassFilter, onRoadClassChange }) {
  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800 bg-[#0A0A0A]/95 backdrop-blur">
      {/* Persistent synthetic data warning banner (Rule 1) */}
      <div className="border-b border-[#E8B923]/30 bg-[#1B170B] px-4 py-1.5 text-center text-xs text-[#FDE68A]">
        <strong>Simulated data. Not real findings.</strong> Synthetic rural-road data (seed 2026). Replace with iRAD/eDAR records for deployment.
      </div>

      <div className="mx-auto max-w-[1440px] px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E8B923] text-[#0A0A0A]">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold leading-tight text-[#E6E8EB]">
                Road Safety Digital Twin
              </div>
              <div className="text-[11px] text-[#9CA3AF]">
                Budget-to-Action Planner · Active Stretch: <span className="text-[#E8B923] font-semibold">{selectedStretchId}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="sr-only" htmlFor="state-filter">Filter by state</label>
            <select
              id="state-filter"
              value={stateFilter}
              onChange={(e) => onStateChange(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-[#151515] px-2.5 py-1.5 text-[#E6E8EB]"
            >
              <option value="ALL">All States</option>
              {states.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <label className="sr-only" htmlFor="rc-filter">Filter by road class</label>
            <select
              id="rc-filter"
              value={roadClassFilter}
              onChange={(e) => onRoadClassChange(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-[#151515] px-2.5 py-1.5 text-[#E6E8EB]"
            >
              <option value="ALL">All Classes (NH/SH/DR)</option>
              {roadClasses.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            <div className="inline-flex rounded-lg border border-zinc-700 bg-[#151515] p-0.5" role="group" aria-label="Seasonal risk mode">
              <button
                type="button"
                onClick={() => onModeChange('dry')}
                aria-pressed={mode === 'dry'}
                className={`rounded-md px-2.5 py-1 font-medium ${mode === 'dry' ? 'bg-[#E8B923] text-[#0A0A0A]' : 'text-zinc-300 hover:text-white'}`}
              >
                Dry Season
              </button>
              <button
                type="button"
                onClick={() => onModeChange('monsoon')}
                aria-pressed={mode === 'monsoon'}
                className={`rounded-md px-2.5 py-1 font-medium ${mode === 'monsoon' ? 'bg-[#E8B923] text-[#0A0A0A]' : 'text-zinc-300 hover:text-white'}`}
              >
                Monsoon Mode
              </button>
            </div>
          </div>
        </div>

        <nav aria-label="Main dashboard sections" className="mt-2.5 flex gap-1 overflow-x-auto pb-1">
          {NAV_TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.to === '/'}
              className={({ isActive }) =>
                `whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-[#E8B923] text-[#0A0A0A] font-semibold'
                    : 'bg-[#151515] text-[#9CA3AF] hover:bg-zinc-800 hover:text-[#E6E8EB]'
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
