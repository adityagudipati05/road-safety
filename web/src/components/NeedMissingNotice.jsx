import React from 'react';
import { Link } from 'react-router-dom';

export function NeedMissingNotice({ missing = [] }) {
  const list = Array.isArray(missing) && missing.length > 0
    ? missing.map((m) => m.replace(/_/g, ' ')).join(', ')
    : 'road description';

  return (
    <div className="rounded-xl border border-borderTone bg-panel p-5 text-sm">
      <div className="font-semibold text-textPrimary">Need: {list}</div>
      <div className="mt-2">
        <Link to="/" className="font-semibold text-gold-ink underline hover:opacity-80">
          Back to Assess
        </Link>
      </div>
    </div>
  );
}
