import React, { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { api } from './api/client.js';
import { Navbar } from './components/Navbar.jsx';
import { OverviewTab } from './tabs/OverviewTab.jsx';
import { PriorityListTab } from './tabs/PriorityListTab.jsx';
import { StretchDetailTab } from './tabs/StretchDetailTab.jsx';
import { NightVisibilityTab } from './tabs/NightVisibilityTab.jsx';
import { SafeSpeedTab } from './tabs/SafeSpeedTab.jsx';
import { SurfaceTab } from './tabs/SurfaceTab.jsx';
import { BudgetPlannerTab } from './tabs/BudgetPlannerTab.jsx';
import { WhatIfTab } from './tabs/WhatIfTab.jsx';
import { SimulationTab } from './tabs/SimulationTab.jsx';
import { AnalyticsTab } from './tabs/AnalyticsTab.jsx';
import { ModelLabTab } from './tabs/ModelLabTab.jsx';
import { AboutTab } from './tabs/AboutTab.jsx';

export default function App() {
  const [selectedStretchId, setSelectedStretchId] = useState('SYN-00001');
  const [mode, setMode] = useState('dry');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [roadClassFilter, setRoadClassFilter] = useState('ALL');
  const [states, setStates] = useState([]);
  const [roadClasses, setRoadClasses] = useState(['NH', 'SH', 'DR']);

  useEffect(() => {
    Promise.all([
      api.getSummary(),
      api.getStretches({ limit: 1, sort: 'risk' }),
    ])
      .then(([sum, top]) => {
        setStates(sum.states || []);
        setRoadClasses(sum.road_classes || ['NH', 'SH', 'DR']);
        if (top.items?.[0]?.stretch_id) {
          setSelectedStretchId(top.items[0].stretch_id);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-[#0A0A0A] text-[#E6E8EB]">
        <Navbar
          selectedStretchId={selectedStretchId}
          mode={mode}
          onModeChange={setMode}
          states={states}
          roadClasses={roadClasses}
          stateFilter={stateFilter}
          onStateChange={setStateFilter}
          roadClassFilter={roadClassFilter}
          onRoadClassChange={setRoadClassFilter}
        />

        <main className="mx-auto max-w-[1440px] px-4 py-5">
          <Routes>
            <Route
              path="/"
              element={
                <OverviewTab
                  stateFilter={stateFilter}
                  roadClassFilter={roadClassFilter}
                  mode={mode}
                  onSelectStretch={setSelectedStretchId}
                />
              }
            />
            <Route
              path="/priority"
              element={
                <PriorityListTab
                  stateFilter={stateFilter}
                  roadClassFilter={roadClassFilter}
                  mode={mode}
                  onSelectStretch={setSelectedStretchId}
                />
              }
            />
            <Route path="/twin" element={<StretchDetailTab stretchId={selectedStretchId} />} />
            <Route path="/night" element={<NightVisibilityTab stretchId={selectedStretchId} mode={mode} />} />
            <Route path="/safespeed" element={<SafeSpeedTab stretchId={selectedStretchId} mode={mode} />} />
            <Route path="/surface" element={<SurfaceTab stretchId={selectedStretchId} />} />
            <Route
              path="/budget"
              element={
                <BudgetPlannerTab
                  stateFilter={stateFilter}
                  roadClassFilter={roadClassFilter}
                  mode={mode}
                  onSelectStretch={setSelectedStretchId}
                />
              }
            />
            <Route path="/whatif" element={<WhatIfTab stretchId={selectedStretchId} mode={mode} />} />
            <Route path="/simulation" element={<SimulationTab stretchId={selectedStretchId} />} />
            <Route
              path="/analytics"
              element={<AnalyticsTab stateFilter={stateFilter} roadClassFilter={roadClassFilter} mode={mode} />}
            />
            <Route path="/modellab" element={<ModelLabTab />} />
            <Route path="/about" element={<AboutTab />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
