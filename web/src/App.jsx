import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { CaseProvider } from './context/CaseContext.jsx';
import { Navbar } from './components/Navbar.jsx';
import { AssessTab } from './tabs/AssessTab.jsx';
import { StretchDetailTab } from './tabs/StretchDetailTab.jsx';
import { NightVisibilityTab } from './tabs/NightVisibilityTab.jsx';
import { SafeSpeedTab } from './tabs/SafeSpeedTab.jsx';
import { SurfaceTab } from './tabs/SurfaceTab.jsx';
import { WhatIfTab } from './tabs/WhatIfTab.jsx';
import { BudgetPlannerTab } from './tabs/BudgetPlannerTab.jsx';
import { SimulationTab } from './tabs/SimulationTab.jsx';
import { ModelLabTab } from './tabs/ModelLabTab.jsx';
import { AboutTab } from './tabs/AboutTab.jsx';

export default function App() {
  return (
    <CaseProvider>
      <BrowserRouter>
        <div className="min-h-screen bg-bg text-textPrimary">
          <Navbar />

          <main className="mx-auto max-w-[1440px] px-4 py-5">
            <Routes>
              <Route path="/" element={<AssessTab />} />
              <Route path="/twin" element={<StretchDetailTab />} />
              <Route path="/night" element={<NightVisibilityTab />} />
              <Route path="/safespeed" element={<SafeSpeedTab />} />
              <Route path="/surface" element={<SurfaceTab />} />
              <Route path="/whatif" element={<WhatIfTab />} />
              <Route path="/budget" element={<BudgetPlannerTab />} />
              <Route path="/simulation" element={<SimulationTab />} />
              <Route path="/modellab" element={<ModelLabTab />} />
              <Route path="/about" element={<AboutTab />} />
            </Routes>
          </main>
        </div>
      </BrowserRouter>
    </CaseProvider>
  );
}
