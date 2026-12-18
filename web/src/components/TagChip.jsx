import React from 'react';
import { TAG_STYLES } from '../utils/format.js';

export function TagChip({ tag = 'Measured', className = '' }) {
  const style = TAG_STYLES[tag] || TAG_STYLES.Measured;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-none tracking-wide ${style} ${className}`}
      title={`Data provenance: ${tag}`}
    >
      {tag === 'Assumed' && (
        <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#E8B923]/20 text-[9px] font-bold text-[#E8B923]">
          A
        </span>
      )}
      {tag}
    </span>
  );
}
