import { useMemo, useRef, useState } from 'react';
import type { SeedCandidate } from '../types';
import { scoreDetails, type ScoreTile } from '../utils/scoreDetails';

export function ScoreBreakdown({ candidate, gameVersion }: { candidate: SeedCandidate; gameVersion?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<ScoreTile | null>(null);
  const { categories, spatial, totalMax, v3 } = useMemo(() => scoreDetails(candidate, gameVersion), [candidate, gameVersion]);
  const penalty = candidate.deficitPenalty ?? candidate.scoreComponents?.deficit_penalty ?? 0;
  const bonus = candidate.bonusTotal ?? candidate.scoreComponents?.bonus_total;
  const remainder = selected && categories.some(t => t.label === selected.label)
    ? selected.points - selected.rows.reduce((n,row) => n + (row.points ?? 0), 0) : 0;

  const tile = (t: ScoreTile) => (
    <button key={t.label} type="button" aria-haspopup="dialog" aria-label={`${t.label}: ${t.points} points. Show details`}
      onClick={() => { setSelected(t); dialog.current?.showModal(); }}
      className="group relative rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-center font-mono hover:border-indigo-400 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-300">
      <span aria-hidden="true" className="absolute top-1 right-2 text-xs text-slate-400 group-hover:text-indigo-200">↗</span>
      <span className="block px-2 text-[10px] font-semibold uppercase text-indigo-300">{t.label}</span>
      <strong className="block text-base text-white">+{t.points}</strong>
      {t.max !== undefined && <span className="block text-[10px] text-slate-400">+{t.max} max</span>}
      {t.hint && <span className="block text-[10px] text-cyan-300">{t.hint}</span>}
    </button>
  );

  return <section className="space-y-3 rounded-xl border border-indigo-900/40 bg-slate-950/80 p-4">
    <header className="flex flex-wrap items-baseline justify-between gap-2">
      <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-300">
        Player quality score breakdown · {v3 ? 'dynamic-v3' : 'dynamic-v2'}{totalMax != null && ` · ${totalMax.toLocaleString()} pts max`}
      </h4>
      <span className="font-mono text-xs font-bold text-emerald-400">Score: {candidate.score ?? '—'}{bonus != null && ` / Bonus: ${bonus}`}</span>
    </header>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{categories.map(tile)}</div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{spatial.map(tile)}</div>
    {(penalty > 0 || (candidate.unmetRequirements ?? 0) > 0) && <p className="text-xs text-rose-300">
      Deficit penalty: −{penalty} pts · {candidate.unmetRequirements ?? 0} unmet requirements
    </p>}
    <dialog ref={dialog} aria-labelledby="score-detail-heading"
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}
      className="fixed inset-0 m-auto max-h-[80dvh] w-[min(28rem,92vw)] overflow-y-auto rounded-xl border border-slate-600 bg-slate-900 p-0 text-slate-100 shadow-xl backdrop:bg-black/70">
      {selected && <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h5 id="score-detail-heading" className="text-lg font-semibold">{selected.label}</h5>
            <p className="mt-1 font-mono text-sm text-emerald-300">+{selected.points} pts{selected.max != null && ` / ${selected.max} max`}</p>
          </div>
          <button type="button" autoFocus onClick={() => dialog.current?.close()}
            className="rounded border border-slate-600 px-3 py-1.5 text-sm hover:bg-slate-800 focus-visible:outline-indigo-300">Close</button>
        </div>
        <p className="my-3 text-sm text-slate-300">{selected.rule}</p>
        <ul className="divide-y divide-slate-700 border-y border-slate-700">
          {selected.rows.map((row,i) => <li key={i} className="flex items-baseline justify-between gap-3 py-2">
            <div className="min-w-0"><span className="text-sm font-medium">{row.label}</span>
              <p className="break-words text-xs text-slate-400">{row.detail}</p></div>
            {row.points != null && <span className="shrink-0 font-mono text-sm text-emerald-300">+{row.points}</span>}
          </li>)}
        </ul>
        {!selected.rows.length && <p className="mt-3 text-sm text-slate-400">No matching evidence in this preview.</p>}
        {remainder > 0 && <p className="mt-3 text-sm text-slate-300">The saved score includes {remainder} more points than the evidence shown in this preview.</p>}
      </div>}
    </dialog>
  </section>;
}
