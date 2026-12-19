import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CaseProvider } from './context/CaseContext.jsx';
import { Navbar } from './components/Navbar.jsx';
import { WorkspaceTab } from './tabs/WorkspaceTab.jsx';
import { SimulationTab } from './tabs/SimulationTab.jsx';
import bgRoad from './assets/bg-road.jpg';

function ScrollResetOnRoute() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      const id = requestAnimationFrame(() => window.scrollTo(0, 0));
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [pathname, hash]);
  return null;
}

export default function App() {
  return (
    <CaseProvider>
      <BrowserRouter>
        <ScrollResetOnRoute />
        <div className="relative flex min-h-screen flex-col text-textPrimary">
          {/* Toned-down blurred full-viewport background layer */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-bg select-none"
          >
            <img
              src={bgRoad}
              alt=""
              className="h-full w-full scale-105 object-cover object-center opacity-15 blur-xl"
            />
            <div className="absolute inset-0 bg-bg opacity-75" />
            <div
              className="absolute inset-0"
              style={{ backgroundImage: 'var(--grad-night)' }}
            />
          </div>

          <div className="relative z-10 flex min-h-screen flex-col">
            <Navbar />

            <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5">
              <Routes>
                <Route path="/" element={<WorkspaceTab />} />
                <Route path="/simulation" element={<SimulationTab />} />
                <Route path="/fixes" element={<Navigate to="/" replace />} />
                <Route path="/speed" element={<Navigate to="/" replace />} />
                <Route path="/plan" element={<Navigate to="/" replace />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </main>

            <footer className="relative border-t border-borderTone px-4 py-2.5 text-center text-xs text-textMuted backdrop-blur-md">
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-bg opacity-80" />
              <span className="relative z-10">Simulated training data - replace with iRAD/eDAR before deployment</span>
            </footer>
          </div>
        </div>
      </BrowserRouter>
    </CaseProvider>
  );
}
