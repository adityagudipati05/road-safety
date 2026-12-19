import React from 'react';

export function Minimap({ spec, sM, propSM = null, viewMode = 'current', onSeek, inline = false }) {
  if (!spec?.sections?.length) return null;
  const worldLen = Number(spec.world?.length_m || 1500);
  const w = 220;
  const h = 58;
  const toX = (m) => Math.max(2, Math.min(w - 2, (m / worldLen) * w));
  const isSplit = viewMode === 'split' && propSM != null;

  return (
    <div
      data-testid="sim-F22-risk"
      className={
        inline
          ? 'w-full rounded-xl border border-borderTone bg-panel p-2.5'
          : 'absolute bottom-3 left-3 rounded-xl border border-borderStrong bg-panel/90 p-2 backdrop-blur'
      }
    >
      <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-textSecondary">
        <span>Corridor Minimap</span>
        {isSplit ? (
          <span className="flex items-center gap-2">
            <span className="text-redDanger-ink">Before {Math.round((sM / worldLen) * 100)}%</span>
            <span className="text-tealSafe-ink">After {Math.round((propSM / worldLen) * 100)}%</span>
          </span>
        ) : (
          <span>{Math.round((sM / worldLen) * 100)}%</span>
        )}
      </div>
      <svg
        width={inline ? undefined : w}
        height={inline ? undefined : h - 18}
        viewBox={`0 0 ${w} ${h - 18}`}
        className={`${inline ? 'h-10 w-full' : ''} cursor-pointer rounded bg-panelInset`}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          onSeek(Math.round(frac * worldLen));
        }}
        role="img"
        aria-label="Corridor minimap click to seek"
      >
        {(spec.sections || []).map((sec) => {
          const x0 = toX(sec.start_m);
          const x1 = toX(sec.end_m);
          const col = sec.limit_exceeds_safe ? 'var(--red)' : sec.type === 'curve' ? 'var(--orange)' : sec.type === 'village' ? 'var(--gold)' : 'var(--teal)';
          return <rect key={sec.id} x={x0} y={12} width={Math.max(3, x1 - x0)} height={12} fill={col} rx={2} />;
        })}
        {(spec.defects?.potholes || []).slice(0, 16).map((ph) => (
          <circle key={ph.id} cx={toX(ph.at_m)} cy={30} r={2} fill="var(--orange-ink)" />
        ))}
        {isSplit ? (
          <>
            <circle cx={toX(sM)} cy={14} r={4.5} fill="var(--red)" stroke="var(--bg)" strokeWidth={1.5} />
            <circle cx={toX(propSM)} cy={22} r={4.5} fill="var(--teal)" stroke="var(--bg)" strokeWidth={1.5} />
          </>
        ) : (
          <circle cx={toX(sM)} cy={18} r={5} fill="var(--text)" stroke="var(--bg)" strokeWidth={1.5} />
        )}
      </svg>
    </div>
  );
}
