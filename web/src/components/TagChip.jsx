import React from 'react';
import {
  Calculator,
  CheckCircle2,
  Cpu,
  HelpCircle,
  Sparkles,
  Tag,
  AlertCircle,
} from 'lucide-react';
import { TAG_STYLES } from '../utils/format.js';

const TAG_ICONS = {
  Stated: CheckCircle2,
  Measured: CheckCircle2,
  Inferred: Tag,
  Calculated: Calculator,
  Imputed: HelpCircle,
  Assumed: AlertCircle,
  Suggested: Sparkles,
  Model: Cpu,
  Unknown: HelpCircle,
  'Unknown-confirmed': HelpCircle,
};

export function TagChip({ tag = 'Calculated', className = '', title = '' }) {
  const style = TAG_STYLES[tag] || TAG_STYLES.Calculated;
  const Icon = TAG_ICONS[tag] || Tag;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-none tracking-wide ${style} ${className}`}
      title={title || `Provenance: ${tag}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{tag}</span>
    </span>
  );
}
