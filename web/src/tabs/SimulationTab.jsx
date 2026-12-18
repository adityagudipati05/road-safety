import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { NeedMissingNotice } from '../components/NeedMissingNotice.jsx';
import { DriveSimulation } from '../sim/DriveSimulation.jsx';

export function SimulationTab() {
  const { activeCaseId, activeCase, readiness } = useCaseContext();
  const [twin, setTwin] = useState(null);
  const gateStatus = readiness?.simulation?.status || 'locked';
  const missingFields = readiness?.simulation?.missing_hard || ['posted speed limit', 'curve or straight alignment'];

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
    return <NeedMissingNotice missing={missingFields} />;
  }

  return (
    <div className="space-y-4">
      <DriveSimulation stretch={twin} />
    </div>
  );
}
