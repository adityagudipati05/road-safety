import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { LockedTabGate, PartialReadinessBanner } from '../components/LockedTabGate.jsx';
import { DriveSimulation } from '../sim/DriveSimulation.jsx';

export function SimulationTab() {
  const { activeCaseId, activeCase, readiness } = useCaseContext();
  const [twin, setTwin] = useState(null);
  const gateStatus = readiness?.simulation?.status || 'locked';

  useEffect(() => {
    if (!activeCaseId || gateStatus === 'locked') {
      setTwin(null);
      return;
    }
    let alive = true;
    api
      .getCaseTwin(activeCaseId)
      .then((res) => alive && setTwin(res.twin))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [activeCaseId, activeCase, gateStatus]);

  if (!activeCaseId || gateStatus === 'locked') {
    return <LockedTabGate tabKey="simulation" title="Drive Simulation" accentClass="text-blueGeom-ink" />;
  }

  return (
    <div className="space-y-4">
      <PartialReadinessBanner tabKey="simulation" />
      <DriveSimulation stretch={twin} />
    </div>
  );
}
