import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { NeedMissingNotice } from '../components/NeedMissingNotice.jsx';
import { DriveSimulation } from '../sim/DriveSimulation.jsx';
import { riskBand } from '../utils/format.js';

export function SimulationTab() {
  const { activeCaseId, activeCase, activeResult, readiness } = useCaseContext();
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

  const risk = activeResult?.twin?.risk || twin?.risk;
  const bandInfo = risk ? riskBand(risk.risk_score) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-borderTone bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-borderStrong bg-panelInset px-2.5 py-1.5 font-medium text-textPrimary hover:border-gold-line hover:text-gold-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Assess &amp; Plan</span>
          </Link>
          {twin?.display_name && (
            <span className="font-semibold text-textPrimary">{twin.display_name}</span>
          )}
          {risk && bandInfo && (
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${bandInfo.softClass}`}>
              {bandInfo.label} · {risk.risk_score}/100
            </span>
          )}
        </div>
        <div className="text-xs text-textSecondary">
          Interactive 600 m corridor physics &amp; stopping-distance simulation
        </div>
      </div>

      <DriveSimulation stretch={twin} />
    </div>
  );
}
