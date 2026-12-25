import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { NeedMissingNotice } from '../components/NeedMissingNotice.jsx';
import { DriveSimulation } from '../sim/DriveSimulation.jsx';

function fixesFromWhatIf(edits) {
  if (!edits || !Object.keys(edits).length) return [];
  const ids = [];
  if (edits.street_lit) ids.push('street_lighting_village');
  if (edits.has_chevrons) ids.push('chevrons');
  if (edits.has_solar_studs) ids.push('solar_studs');
  if (edits.has_rumble_strips) ids.push('rumble_strips');
  if (edits.has_speed_signs) ids.push('speed_signs_and_curve_warning');
  if (edits.surface_type === 'bitumen_hfst') ids.push('high_friction_surfacing');
  if (edits.shoulder_paved) ids.push('shoulder_paving');
  return ids;
}

export function SimulationTab() {
  const { activeCaseId, activeCase, activeResult, readiness, selectCase } = useCaseContext();
  const [searchParams] = useSearchParams();
  const [spec, setSpec] = useState(null);
  const [error, setError] = useState('');
  const [scenarioParams, setScenarioParams] = useState({
    vehicle: searchParams.get('vehicle') || '',
    hour: searchParams.get('hour') ? Number(searchParams.get('hour')) : '',
    weather: searchParams.get('weather') || '',
    season: searchParams.get('season') || '',
    driver: searchParams.get('driver') || '',
    progressive_layout: false,
  });
  const [viewMode, setViewMode] = useState(() => searchParams.get('view') || 'current');
  const [cameraLock, setCameraLock] = useState('synced');
  const [proposedFixes, setProposedFixes] = useState([]);
  const [overrideLimit, setOverrideLimit] = useState(null);
  const initCaseRef = useRef(null);
  const userPickedViewRef = useRef(Boolean(searchParams.get('view')));

  const queryCase = searchParams.get('case');
  useEffect(() => {
    if (queryCase && queryCase !== activeCaseId) {
      selectCase(queryCase);
    }
  }, [queryCase, activeCaseId, selectCase]);

  const gateStatus = readiness?.simulation?.status || 'locked';
  const missingFields = readiness?.simulation?.missing_hard || ['posted speed limit', 'curve radius or all straight'];

  // Initialize proposedFixes from whatif_edits (if specified) or all recommended_fixes for this case
  useEffect(() => {
    if (!activeCaseId || gateStatus === 'locked') {
      initCaseRef.current = null;
      return;
    }
    const recIds = (activeResult?.twin?.fixes?.recommended_fixes || []).map((f) => f.id);
    const wiIds = fixesFromWhatIf(activeCase?.whatif_edits);
    if (initCaseRef.current !== activeCaseId) {
      userPickedViewRef.current = Boolean(searchParams.get('view'));
      if (wiIds.length > 0) {
        initCaseRef.current = activeCaseId;
        setProposedFixes(wiIds);
        if (!userPickedViewRef.current) setViewMode('split');
      } else if (recIds.length > 0) {
        initCaseRef.current = activeCaseId;
        setProposedFixes(recIds);
        if (!userPickedViewRef.current) setViewMode('split');
      } else if (!userPickedViewRef.current) {
        setViewMode('current');
      }
      setOverrideLimit(activeCase?.whatif_edits?.posted_speed_limit_kmh ?? null);
    }
  }, [activeCaseId, gateStatus, activeResult?.twin?.fixes?.recommended_fixes, activeCase?.whatif_edits, searchParams]);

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
          if (initCaseRef.current !== activeCaseId && (res.furniture?.proposed || []).length > 0) {
            initCaseRef.current = activeCaseId;
            setProposedFixes(res.furniture.proposed.map((f) => f.id));
            if (!userPickedViewRef.current) setViewMode('split');
          }
          setSpec(res);
          setError('');
        })
        .catch((e) => alive && setError(e.message));
    }, 80);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [activeCaseId, gateStatus, scenarioParams, proposedFixes, overrideLimit]);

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

  const handleChangeViewMode = (nextView) => {
    userPickedViewRef.current = true;
    setViewMode(nextView);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h1 className="text-title font-bold text-textPrimary">6. Simulate &mdash; {spec.stretch_name}</h1>
          <span className="text-caption text-textSecondary">
            {spec.world?.length_m} m corridor &middot; single-source backend physics
          </span>
        </div>
      </div>

      <DriveSimulation
        spec={spec}
        scenarioParams={scenarioParams}
        onChangeScenario={setScenarioParams}
        viewMode={viewMode}
        onChangeViewMode={handleChangeViewMode}
        cameraLock={cameraLock}
        onChangeCameraLock={setCameraLock}
        proposedFixes={proposedFixes}
        onToggleFix={handleToggleFix}
        overrideLimit={overrideLimit}
        onChangeOverrideLimit={setOverrideLimit}
      />
    </div>
  );
}
