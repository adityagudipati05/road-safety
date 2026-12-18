import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { DriveSimulation } from '../sim/DriveSimulation.jsx';

export function SimulationTab({ stretchId }) {
  const [twin, setTwin] = useState(null);

  useEffect(() => {
    let alive = true;
    api.getStretch(stretchId).then((t) => alive && setTwin(t)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [stretchId]);

  return <DriveSimulation stretch={twin} />;
}
