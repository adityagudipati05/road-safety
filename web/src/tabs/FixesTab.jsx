import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, FileText, Layers } from 'lucide-react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';
import { BeforeAfterRoad } from '../components/BeforeAfterRoad.jsx';
import { NeedMissingNotice } from '../components/NeedMissingNotice.jsx';
import { TagChip } from '../components/TagChip.jsx';
import { formatINR } from '../utils/format.js';

export function FixesTab({ embedded = false }) {
  const { activeCaseId, activeCase, readiness } = useCaseContext();
  const [twin, setTwin] = useState(null);
  const [error, setError] = useState('');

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
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [activeCaseId, activeCase, gateStatus]);

  const rankedFixes = useMemo(() => {
    const raw = twin?.fixes?.recommended_fixes || [];
    return [...raw].sort((a, b) => {
      const diffEff = Number(b.efficiency_avoided_per_lakh || 0) - Number(a.efficiency_avoided_per_lakh || 0);
      if (Math.abs(diffEff) > 1e-6) return diffEff;
      return Number(a.cost_inr || 0) - Number(b.cost_inr || 0);
    });
  }, [twin]);

  if (!activeCaseId || gateStatus === 'locked') {
    return (
      <NeedMissingNotice
        missing={missingFields}
        inline={embedded}
        title={embedded ? 'Recommended Fixes & Road View' : null}
      />
    );
  }
  if (error) {
    return <div className="rounded-xl border border-redDanger-line bg-redDanger-soft p-4 text-xs text-redDanger-ink">{error}</div>;
  }
  if (!twin) {
    return <div className="rounded-xl border border-borderTone bg-panel p-4 text-xs text-textSecondary">Loading recommended fixes...</div>;
  }

  const topFixIds = rankedFixes.slice(0, 4).map((f) => f.id);
  const studSummary = twin.stud_plan;
  const defectFlags = twin.defects?.flags || [];
  const topSurface = twin.surface?.shortlist?.[0] || null;

  return (
    <div className="space-y-4 rounded-2xl border border-borderTone bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-textPrimary">2. Recommended Fixes &amp; Road View — {twin.display_name}</h2>
          <p className="text-xs text-textSecondary">
            Ranked by fatal + serious (FS) crashes avoided per ₹ lakh (night visibility, signage, speed calming, and surface/pothole repairs).
          </p>
        </div>
        <a
          href={`/api/case/${encodeURIComponent(activeCaseId)}/work_order?format=html`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-3 py-1.5 text-xs font-bold text-bg"
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Printable Work Order
        </a>
      </div>

      {/* Before vs After Road View */}
      <BeforeAfterRoad twin={twin} activeFixIds={topFixIds} />

      {/* Engineering & Surface Advisories Strip */}
      {(studSummary?.stud_count || topSurface || defectFlags.length > 0) && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {studSummary?.stud_count ? (
            <div className="rounded-xl border border-borderTone bg-panelInset p-3 text-xs">
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold text-amberAccent-ink">IRC:35 Stud Plan</span>
                <TagChip tag="Calculated" />
              </div>
              <div className="mt-1 font-bold text-textPrimary">
                {studSummary.stud_count} studs @ {studSummary.spacing_m} m
              </div>
              {studSummary.solar_total_cost_inr != null && (
                <div className="text-[11px] text-textSecondary">
                  Solar est.: {formatINR(studSummary.solar_total_cost_inr)}
                </div>
              )}
            </div>
          ) : null}

          {topSurface ? (
            <div className="rounded-xl border border-borderTone bg-panelInset p-3 text-xs">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 font-semibold text-magentaSurface-ink">
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" /> Surface Recommendation
                </span>
                <TagChip tag="Suggested" />
              </div>
              <div className="mt-1 font-bold text-textPrimary">{topSurface.name}</div>
              <div className="text-[11px] text-textSecondary">
                {topSurface.irc_reference} · {topSurface.relative_capex} capex
              </div>
            </div>
          ) : null}

          {defectFlags.length > 0 ? (
            <div className="rounded-xl border border-magentaSurface-line bg-magentaSurface-soft p-3 text-xs">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 font-semibold text-magentaSurface-ink">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Defect Advisories ({defectFlags.length})
                </span>
                <TagChip tag="Suggested" />
              </div>
              <div className="mt-1 font-semibold text-textPrimary">{defectFlags[0].title}</div>
              <div className="text-[11px] text-textSecondary">{defectFlags[0].rule}</div>
            </div>
          ) : null}
        </div>
      )}

      {/* Ranked Fix List */}
      <section className="rounded-xl border border-borderTone bg-panelInset p-4">
        <h3 className="mb-3 text-sm font-semibold text-textPrimary">
          Ranked Engineering &amp; Surface Fixes ({rankedFixes.length})
        </h3>
        {rankedFixes.length === 0 ? (
          <p className="text-xs text-textSecondary">
            No additional untreated fixes apply based on the currently stated treatments and road features.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table data-testid="fixes-table" className="w-full text-left text-xs">
              <thead className="border-b border-borderTone text-textSecondary">
                <tr>
                  <th className="py-2 pr-3">Fix</th>
                  <th className="py-2 pr-3 text-right">Cost (₹)</th>
                  <th className="py-2 pr-3 text-right">FS Avoided / yr</th>
                  <th className="py-2 pr-3 text-right">FS Avoided / ₹ lakh</th>
                  <th className="py-2">Cost Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderTone">
                {rankedFixes.map((f) => {
                  const isPlaceholder = !f.cost_source_type || f.cost_source_type === 'assumed';
                  return (
                    <tr key={f.id} className="hover:bg-panelRaised">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-textPrimary">{f.name}</div>
                        <div className="text-textMuted">Target: {f.targeted_cause}</div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-gold-ink">
                        {formatINR(f.cost_inr)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-textPrimary">
                        {Number(f.expected_fs_avoided_yr || 0).toFixed(3)} FS/yr
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-gold-ink">
                        {Number(f.efficiency_avoided_per_lakh || 0).toFixed(3)} FS/₹L
                      </td>
                      <td className="py-2.5">
                        <span className="rounded-full border border-gold-line bg-gold-soft px-2 py-0.5 text-xs text-gold-ink">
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
        <p className="mt-2 text-xs text-textMuted">
          Sorted highest FS crashes avoided per ₹ lakh first (effect sizes and unit costs from config/fixes.yaml).
        </p>
      </section>
    </div>
  );
}
