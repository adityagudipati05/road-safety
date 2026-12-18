import React from 'react';
import { PlanView } from './PlanView.jsx';
import { LongProfileView } from './LongProfileView.jsx';
import { CrossSectionView } from './CrossSectionView.jsx';

export function TwinDrawer({ twin, activeFixIds = [] }) {
  if (!twin) return null;
  return (
    <section aria-label="Synchronized Data-Driven Twin Views" className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-textPrimary">
          Data-Driven Digital Twin Views (Single Source of Truth)
        </h3>
        <span className="text-xs text-textSecondary">{twin.display_name}</span>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <PlanView twin={twin} activeFixIds={activeFixIds} />
        <LongProfileView twin={twin} />
        <CrossSectionView twin={twin} activeFixIds={activeFixIds} />
      </div>
    </section>
  );
}
