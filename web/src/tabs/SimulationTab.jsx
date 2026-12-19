import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { NeedMissingNotice } from '../components/NeedMissingNotice.jsx';
import { DriveSimulation } from '../sim/DriveSimulation.jsx';

export function SimulationTab() {
  const { activeCaseId, activeCase, readiness, selectCase } = useCaseContext();
  const [searchParams] = useSearchParams();
  const [spec, setSpec] = useState(null);
  const [error, setError] = useState('');
  const [scenarioParams, setScenarioParams] = useState({
    vehicle: searchParams.get('vehicle') || '',
    hour: searchParams.get('hour') ? Number(searchParams.get('hour')) : '',
    weather: searchParams.get('weather') || '',
    season: searchParams.get('season') || '',
    driver: searchParams.get('driver') || '',
    view: searchParams.get('view') || 'current',
  });
  const [proposedFixes, setProposedFixes] = useState([]);
  const [overrideLimit, setOverrideLimit] = useState(null);

  const queryCase = searchParams.get('case');
  useEffect(() => {
    if (queryCase && queryCase !== activeCaseId) {
      selectCase(queryCase);
    }
  }, [queryCase, activeCaseId, selectCase]);

  const gateStatus = readiness?.simulation?.status || 'locked';
  const missingFields = readiness?.simulation?.missing_hard || ['posted speed limit', 'curve radius or all straight'];

  // Reset per-case proposed fixes & scenario overrides when case changes unless deep-linked
  useEffect(() => {
    if (!activeCaseId) return;
    setProposedFixes(
      Object.keys(activeCase?.whatif_edits || {}).length
        ? activeCase.whatif_edits.street_lit
          ? ['street_lighting_village', 'chevrons', 'solar_studs', 'speed_signs_and_curve_warning']
          : []
        : []
    );
    setOverrideLimit(activeCase?.whatif_edits?.posted_speed_limit_kmh ?? null);
  }, [activeCaseId, activeCase?.whatif_edits]);

  useEffect(() => {
    if (!activeCaseId || gateStatus === 'locked') {
      setSpec(null);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      api
        .getCaseSimulation(activeCaseId, {
          ...scenarioParams,
          lighting_proposed: proposedFixes.includes('street_lighting_village'),
          proposed_fixes: proposedFixes.join(','),
          override_limit_kmh: overrideLimit,
        })
        .then((res) => {
          if (!alive) return;
          setSpec(res);
          setError('');
        })
        .catch((e) => alive && setError(e.message));
    }, 80);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [activeCaseId, activeCase, gateStatus, scenarioParams, proposedFixes, overrideLimit]);

  if (!activeCaseId || gateStatus === 'locked') {
    return <NeedMissingNotice missing={missingFields} />;
  }
  if (error) {
    return <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-4 text-xs text-redDanger-ink">{error}</div>;
  }
  if (!spec) {
    return <div className="p-4 text-xs text-textSecondary">Loading scenario simulation...</div>;
  }

  const handleToggleFix = (fixId) => {
    setProposedFixes((prev) => (prev.includes(fixId) ? prev.filter((x) => x !== fixId) : [...prev, fixId]));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-textPrimary">Case Drive Simulation &mdash; {spec.stretch_name}</h1>
          <p className="text-xs text-textSecondary">
            Single-source physics and engineering spec from backend engines &middot; {spec.world?.length_m} m corridor
          </p>
        </div>
      </div>

      <DriveSimulation
        spec={spec}
        scenarioParams={scenarioParams}
        onChangeScenario={setScenarioParams}
        proposedFixes={proposedFixes}
        onToggleFix={handleToggleFix}
        overrideLimit={overrideLimit}
        onChangeOverrideLimit={setOverrideLimit}
      />
    </div>
  );
}
