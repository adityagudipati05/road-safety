import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckSquare, FileText, Layers, Square } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { BeforeAfterRoad } from '../components/BeforeAfterRoad.jsx';
import { NeedMissingNotice } from '../components/NeedMissingNotice.jsx';
import { Card, Disclosure, SectionHeader } from '../components/ui.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';

export function FixesTab({ embedded = false }) {
  const { activeCaseId, activeCase, readiness, patchCaseField } = useCaseContext();
  const [twin, setTwin] = useState(null);
  const [error, setError] = useState('');
  const [selectedIds, setSelectedIds] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [rankByLifecycle, setRankByLifecycle] = useState(false);
  const [togglingOffGrid, setTogglingOffGrid] = useState(false);

  const gateStatus = readiness?.twin?.status || 'locked';
  const missingFields = readiness?.twin?.missing_hard || readiness?.fixes_cost?.missing_hard || [];

  useEffect(() => {
    if (!activeCaseId || gateStatus === 'locked') {
      setTwin(null);
      return;
    }
    let alive = true;
    api
      .getCaseTwin(activeCaseId)
      .then((res) => {
        if (!alive) return;
        setTwin(res.twin);
        setSelectedIds(null);
        setShowAll(false);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [activeCaseId, activeCase, gateStatus]);

  const rankedFixes = useMemo(() => {
    if (rankByLifecycle && Array.isArray(twin?.fixes?.recommended_fixes_by_lifecycle)) {
      return twin.fixes.recommended_fixes_by_lifecycle;
    }
    const raw = twin?.fixes?.recommended_fixes || [];
    return [...raw].sort((a, b) => {
      const diffEff = Number(b.efficiency_avoided_per_lakh || 0) - Number(a.efficiency_avoided_per_lakh || 0);
      if (Math.abs(diffEff) > 1e-6) return diffEff;
      return Number(a.cost_inr || 0) - Number(b.cost_inr || 0);
    });
  }, [twin, rankByLifecycle]);

  const offGridEnabled = Boolean(twin?.off_grid?.enabled || activeCase?.fields?.off_grid_mode?.value);
  const excludedOffGrid = twin?.off_grid?.excluded || twin?.fixes?.excluded_off_grid || [];
  const busAudit = twin?.bus_stop_audit;
  const gravelAlert = twin?.gravel_skid;
  const vehicleSideFixes = twin?.fixes?.vehicle_side_fixes || [];

  const handleToggleOffGrid = async () => {
    if (!activeCaseId || togglingOffGrid) return;
    setTogglingOffGrid(true);
    try {
      await patchCaseField({ off_grid_mode: !offGridEnabled });
    } catch (e) {
      setError(e.message || 'Could not toggle off-grid mode');
    } finally {
      setTogglingOffGrid(false);
    }
  };

  const activeFixIds = useMemo(() => {
    if (selectedIds !== null) return selectedIds;
    return rankedFixes.slice(0, 4).map((f) => f.id);
  }, [selectedIds, rankedFixes]);

  if (!activeCaseId || gateStatus === 'locked') {
    return (
      <NeedMissingNotice
        missing={missingFields}
        inline={embedded}
        title={embedded ? '3. Fix' : null}
      />
    );
  }
  if (error) {
    return <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-4 text-caption text-redDanger-ink">{error}</div>;
  }
  if (!twin) {
    return <Card className="text-caption text-textSecondary">Loading recommended fixes...</Card>;
  }

  const toggleFixId = (fixId) => {
    const base = activeFixIds;
    setSelectedIds(base.includes(fixId) ? base.filter((x) => x !== fixId) : [...base, fixId]);
  };

  const visibleFixes = showAll ? rankedFixes : rankedFixes.slice(0, 5);
  const defectFlags = twin.defects?.flags || [];
  const topSurface = twin.surface?.shortlist?.[0] || null;

  return (
    <Card className="space-y-4">
      <SectionHeader
        number={3}
        title="Fix"
        subtitle={`${twin.display_name} · Toggle low-cost fixes to preview the Before / After road change`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="offgrid-mode-toggle"
              disabled={togglingOffGrid}
              onClick={handleToggleOffGrid}
              aria-pressed={offGridEnabled}
              className={`rounded-lg border px-2.5 py-1.5 text-caption font-semibold ${
                offGridEnabled ? 'border-gold bg-gold-soft text-gold-ink' : 'border-borderStrong bg-panelInset text-textSecondary'
              }`}
            >
              Off-grid mode: {offGridEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              data-testid="lifecycle-rank-toggle"
              onClick={() => setRankByLifecycle((v) => !v)}
              aria-pressed={rankByLifecycle}
              className={`rounded-lg border px-2.5 py-1.5 text-caption font-semibold ${
                rankByLifecycle ? 'border-gold bg-gold-soft text-gold-ink' : 'border-borderStrong bg-panelInset text-textSecondary'
              }`}
            >
              Rank by life-cycle value
            </button>
            <a
              href={`/api/case/${encodeURIComponent(activeCaseId)}/work_order?format=html`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-borderStrong bg-panelInset px-3 py-1.5 text-caption font-semibold text-textPrimary hover:border-gold-line"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Printable Summary</span>
            </a>
          </div>
        }
      />

      {/* Row 2: LEFT 7 cols = Before/After road view; RIGHT 5 cols = Cause -> Fix -> Cost -> Effect */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-7">
          <BeforeAfterRoad twin={twin} activeFixIds={activeFixIds} />
        </div>

        <div className="space-y-2.5 lg:col-span-5">
          <div className="flex items-center justify-between text-caption">
            <span className="font-semibold text-textPrimary">
              Top fixes ({rankedFixes.length}) &middot; cause &rarr; fix &rarr; cost &rarr; effect
            </span>
            <TagChip tag="Assumed" />
          </div>

          {rankedFixes.length === 0 ? (
            <div className="rounded-xl border border-borderTone bg-panelInset p-4 text-caption text-textSecondary">
              No additional untreated fixes apply based on the currently stated treatments and road features.
            </div>
          ) : (
            <div className="space-y-2">
              {visibleFixes.map((f) => {
                const on = activeFixIds.includes(f.id);
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleFixId(f.id)}
                    className={`flex w-full items-start justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${
                      on ? 'border-gold-line bg-gold-soft' : 'border-borderTone bg-panelInset hover:border-borderStrong'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      {on ? (
                        <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
                      ) : (
                        <Square className="mt-0.5 h-4 w-4 shrink-0 text-textMuted" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <div className="text-caption text-textSecondary">{f.targeted_cause}</div>
                        <div className="text-body font-semibold text-textPrimary">{f.name}</div>
                        <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                          <span className="rounded border border-borderStrong bg-panel px-1.5 py-0.5 text-textSecondary">
                            {f.off_grid_compatible ? 'Off-grid OK' : 'Needs power/servicing'} &middot; maint: {f.maintenance_burden || 'low'}
                          </span>
                          {f.annualised_cost_inr != null && (
                            <span className="rounded border border-borderTone bg-panel px-1.5 py-0.5 text-textMuted">
                              Life-cycle: {formatINR(f.annualised_cost_inr)}/yr ({Number(f.avoided_fs_per_lakh_per_year || 0).toFixed(2)} FS/₹L/yr)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="num-tabular text-caption font-bold text-gold-ink">
                        {f.cost_inr != null ? formatINR(f.cost_inr) : 'Needs input'}
                      </div>
                      <div className="num-tabular text-caption font-semibold text-tealSafe-ink">
                        -{Number(f.expected_fs_avoided_yr || 0).toFixed(2)} FS/yr
                      </div>
                    </div>
                  </button>
                );
              })}

              {rankedFixes.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAll((s) => !s)}
                  className="w-full rounded-lg border border-borderStrong bg-panelInset py-1.5 text-caption font-semibold text-textSecondary hover:border-gold-line hover:text-textPrimary"
                >
                  {showAll ? 'Show top 5' : `Show all (${rankedFixes.length})`}
                </button>
              )}

              {offGridEnabled && excludedOffGrid.length > 0 && (
                <div data-testid="excluded-offgrid-card" className="rounded-xl border border-borderTone bg-panelInset p-3 text-caption">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-textPrimary">Excluded in off-grid mode ({excludedOffGrid.length})</span>
                    <TagChip tag="Assumed" />
                  </div>
                  <ul className="mt-1.5 space-y-1 text-textSecondary">
                    {excludedOffGrid.map((ex) => (
                      <li key={ex.id}>
                        <strong className="text-textPrimary">{ex.name}:</strong> {ex.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {busAudit?.active && (
                <div
                  data-testid="bus-stop-audit-card"
                  className={`rounded-xl border p-3 text-caption ${
                    busAudit.severity === 'High' ? 'border-redDanger-line bg-redDanger-soft' : 'border-gold-line bg-gold-soft'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-semibold ${busAudit.severity === 'High' ? 'text-redDanger-ink' : 'text-gold-ink'}`}>
                      Bus Stop &amp; Safe Pull-Off Audit &middot; Severity: {busAudit.severity}
                    </span>
                    <TagChip tag={busAudit.tag || 'Calculated'} />
                  </div>
                  <div className="mt-1 text-textPrimary">{busAudit.reason}</div>
                  {busAudit.needs_count_input && (
                    <div className="mt-1 font-medium text-textSecondary">Needs input: number of informal bus stops to estimate pack cost.</div>
                  )}
                </div>
              )}

              {gravelAlert && (gravelAlert.status === 'triggered' || gravelAlert.status === 'needs_input') && (
                <div data-testid="gravel-skid-card" className="rounded-xl border border-gold-line bg-gold-soft p-3 text-caption">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-gold-ink">Two-Wheeler Skid &amp; Loose Gravel Alert</span>
                    <TagChip tag={gravelAlert.tag || 'Assumed'} />
                  </div>
                  <div className="mt-1 text-textPrimary">{gravelAlert.reason}</div>
                  {gravelAlert.status === 'triggered' && gravelAlert.two_wheeler_gravel_safe_speed_kmh != null && (
                    <div className="mt-1 text-textSecondary">
                      Two-wheeler safe corner speed drops from {gravelAlert.two_wheeler_normal_safe_speed_kmh} km/h to{' '}
                      <strong className="text-redDanger-ink">{gravelAlert.two_wheeler_gravel_safe_speed_kmh} km/h</strong>.
                    </div>
                  )}
                </div>
              )}

              {vehicleSideFixes.length > 0 && (
                <div data-testid="vehicle-side-fixes-card" className="rounded-xl border border-borderTone bg-panelInset p-3 text-caption">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-textPrimary">Vehicle-Side Conspicuity Option</span>
                    <TagChip tag="Suggested" />
                  </div>
                  {vehicleSideFixes.map((vf) => (
                    <div key={vf.id} className="mt-1 text-textSecondary">
                      <span className="font-semibold text-gold-ink">{vf.name}</span> ({vf.vehicle_side_label}) —{' '}
                      {vf.cost_inr != null ? `${formatINR(vf.cost_inr)} (${vf.village_count} village(s))` : 'Needs input: village count'}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Surface advisories & full fix breakdown tucked in closed Details */}
      <Disclosure title={`Details: surface advisories & full fix table (${rankedFixes.length})`} defaultOpen={false}>
        <div className="space-y-4">
          {(topSurface || defectFlags.length > 0) && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {topSurface && (
                <div className="rounded-xl border border-borderTone bg-panel p-3 text-caption">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 font-semibold text-gold-ink">
                      <Layers className="h-3.5 w-3.5" aria-hidden="true" /> Surface Recommendation
                    </span>
                    <TagChip tag="Suggested" />
                  </div>
                  <div className="mt-1 text-body font-bold text-textPrimary">{topSurface.name}</div>
                  <div className="text-textSecondary">
                    {topSurface.irc_reference} &middot; {topSurface.relative_capex} capex
                  </div>
                </div>
              )}
              {defectFlags.length > 0 && (
                <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-3 text-caption">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 font-semibold text-redDanger-ink">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Defect Advisories ({defectFlags.length})
                    </span>
                    <TagChip tag="Suggested" />
                  </div>
                  <div className="mt-1 font-semibold text-textPrimary">{defectFlags[0].title}</div>
                  <div className="text-textSecondary">{defectFlags[0].rule}</div>
                </div>
              )}
            </div>
          )}

          {rankedFixes.length > 0 && (
            <div className="overflow-x-auto">
              <table data-testid="fixes-table" className="w-full text-left text-caption">
                <thead className="border-b border-borderTone text-textSecondary">
                  <tr>
                    <th className="py-2 pr-3">Fix</th>
                    <th className="py-2 pr-3 text-right">Initial Cost (₹)</th>
                    <th className="py-2 pr-3 text-right">Annualised / yr</th>
                    <th className="py-2 pr-3 text-right">FS Avoided / yr</th>
                    <th className="py-2 pr-3 text-right">FS / ₹L (Yr 1)</th>
                    <th className="py-2 pr-3 text-right">FS / ₹L / yr</th>
                    <th className="py-2">Cost Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderTone">
                  {rankedFixes.map((f) => {
                    const isPlaceholder = !f.cost_source_type || f.cost_source_type === 'assumed';
                    return (
                      <tr key={f.id} className="hover:bg-panelRaised">
                        <td className="py-2 pr-3">
                          <div className="font-semibold text-textPrimary">{f.name}</div>
                          <div className="text-textMuted">Target: {f.targeted_cause}</div>
                        </td>
                        <td className="num-tabular py-2 pr-3 text-right font-semibold text-gold-ink">
                          {f.cost_inr != null ? formatINR(f.cost_inr) : 'Needs input'}
                        </td>
                        <td className="num-tabular py-2 pr-3 text-right text-textSecondary">
                          {f.annualised_cost_inr != null ? `${formatINR(f.annualised_cost_inr)}/yr` : '--'}
                        </td>
                        <td className="num-tabular py-2 pr-3 text-right font-semibold text-textPrimary">
                          {Number(f.expected_fs_avoided_yr || 0).toFixed(3)} FS/yr
                        </td>
                        <td className="num-tabular py-2 pr-3 text-right font-semibold text-tealSafe-ink">
                          {Number(f.efficiency_avoided_per_lakh || 0).toFixed(3)}
                        </td>
                        <td className="num-tabular py-2 pr-3 text-right text-tealSafe-ink">
                          {f.avoided_fs_per_lakh_per_year != null ? Number(f.avoided_fs_per_lakh_per_year).toFixed(3) : '--'}
                        </td>
                        <td className="py-2">
                          <span className="rounded-full border border-gold-line bg-gold-soft px-2 py-0.5 text-caption text-gold-ink">
                            {isPlaceholder ? 'Assumed placeholder' : f.cost_source_type}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Disclosure>
    </Card>
  );
}
