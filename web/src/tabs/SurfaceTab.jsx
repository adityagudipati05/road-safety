import React, { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import { api } from '../api/client.js';
import { TagChip } from '../components/TagChip.jsx';

export function SurfaceTab({ stretchId }) {
  const [budgetTier, setBudgetTier] = useState('moderate');
  const [useLlm, setUseLlm] = useState(false);
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    api.getSurface(stretchId, budgetTier, useLlm).then((res) => alive && setData(res)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [stretchId, budgetTier, useLlm]);

  if (!data) return <div className="p-6 text-sm text-[#9CA3AF]">Loading surface rules...</div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#E6E8EB]">Surface &amp; Materials Decision Support</h1>
          <p className="text-xs text-[#9CA3AF]">Deterministic IRC-inspired rules decide; explanation strictly quotes input values &amp; rules fired.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setUseLlm((v) => !v)}
            aria-pressed={useLlm}
            className={`rounded-lg border px-3 py-1.5 font-medium ${
              useLlm ? 'border-[#E8B923] bg-[#E8B923] text-[#0A0A0A] font-semibold' : 'border-zinc-700 bg-[#151515] text-zinc-200'
            }`}
          >
            {useLlm ? 'Groq LLM Phrasing: ON (Verified)' : 'Phrase with Groq LLM'}
          </button>
          <div className="flex gap-1.5 rounded-lg border border-zinc-700 bg-[#151515] p-1">
            {[
              ['tight', 'Tight Budget'],
              ['moderate', 'Moderate'],
              ['long_life', 'Long-Life Priority'],
            ].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setBudgetTier(k)}
                aria-pressed={budgetTier === k}
                className={`rounded-md px-2.5 py-1 ${budgetTier === k ? 'bg-[#E8B923] text-[#0A0A0A] font-semibold' : 'text-zinc-300'}`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Explanation Card */}
      <div className="rounded-xl border border-[#E8B923]/60 bg-[#18160F] p-4 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#E8B923] flex items-center gap-1.5">
            <Layers className="h-4 w-4" /> Top Ranked: {data.recommended_surface.name}
          </span>
          <TagChip tag="Suggested" />
        </div>
        <p className="text-sm text-[#E6E8EB] leading-relaxed">{data.explanation}</p>
        <p className="text-[11px] text-[#9CA3AF]">Source: {data.explanation_source} · {data.disclaimer}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Ranked Shortlist */}
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-2.5">
          <h2 className="text-sm font-semibold text-[#E6E8EB]">Ranked Surface Shortlist</h2>
          {data.shortlist.map((s, idx) => (
            <div key={s.id} className="rounded-lg border border-zinc-800 bg-[#1A1A1D] p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-[#E6E8EB]">#{idx + 1} {s.name}</span>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#E8B923]">Score {s.rule_score}</span>
                  <TagChip tag={s.tag || 'Suggested'} />
                </div>
              </div>
              <div className="mt-1 text-xs text-[#9CA3AF]">{s.irc_reference} · Capex: {s.relative_capex}</div>
              <div className="mt-1 text-xs text-zinc-300">{s.design_life_note}</div>
            </div>
          ))}
        </div>

        {/* Rules Fired + Inputs */}
        <div className="rounded-xl border border-zinc-800 bg-[#151515] p-4 space-y-3">
          <h2 className="text-sm font-semibold text-[#E6E8EB]">Rules Fired</h2>
          <ul className="space-y-1.5 text-xs text-zinc-200">
            {data.rules_fired.map((r, i) => (
              <li key={i} className="rounded-lg bg-[#1A1A1D] px-3 py-2">• {r}</li>
            ))}
          </ul>
          <h3 className="pt-2 text-xs font-semibold uppercase text-[#9CA3AF]">Measured / Derived Inputs</h3>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded bg-[#101012] p-2">Heavy share: <strong>{Math.round(data.inputs.heavy_vehicle_share * 100)}%</strong></div>
            <div className="rounded bg-[#101012] p-2">Rainfall: <strong>{data.inputs.annual_rainfall_mm} mm</strong></div>
            <div className="rounded bg-[#101012] p-2">AADT: <strong>{data.inputs.aadt.toLocaleString('en-IN')}</strong></div>
            <div className="rounded bg-[#101012] p-2">Waterlogging: <strong>{data.inputs.waterlogging_risk ? 'Yes' : 'No'}</strong></div>
          </div>
        </div>
      </div>
    </div>
  );
}
