import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { CaseProvider } from './context/CaseContext.jsx';
import { Navbar } from './components/Navbar.jsx';
import { AssessTab } from './tabs/AssessTab.jsx';
import { FixesTab } from './tabs/FixesTab.jsx';
import { SafeSpeedTab } from './tabs/SafeSpeedTab.jsx';
import { PlanTab } from './tabs/PlanTab.jsx';
import { SimulationTab } from './tabs/SimulationTab.jsx';

export default function App() {
  return (
    <CaseProvider>
      <BrowserRouter>
        <div className="flex min-h-screen flex-col bg-bg text-textPrimary">
          <Navbar />

          <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5">
            <Routes>
              <Route path="/" element={<AssessTab />} />
              <Route path="/fixes" element={<FixesTab />} />
              <Route path="/speed" element={<SafeSpeedTab />} />
              <Route path="/plan" element={<PlanTab />} />
              <Route path="/simulation" element={<SimulationTab />} />
            </Routes>
          </main>

          <footer className="border-t border-borderTone bg-bg px-4 py-2.5 text-center text-xs text-textMuted">
            Simulated training data - replace with iRAD/eDAR before deployment
          </footer>
        </div>
      </BrowserRouter>
    </CaseProvider>
  );
}
