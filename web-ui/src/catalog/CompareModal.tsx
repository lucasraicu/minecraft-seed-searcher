import { useDialogFocus } from './useDialogFocus';
import type { CatalogCandidate } from './types';
import { featureLabel, getFeatureIcon, ANCHOR_LABELS } from './constants';
import { SvgMap } from './SvgMap';

interface CompareModalProps {
  candidates: CatalogCandidate[];
  isOpen: boolean;
  onClose: () => void;
  onRemove: (candidate: CatalogCandidate) => void;
  onClearAll: () => void;
  onInspect: (candidate: CatalogCandidate) => void;
}

export function CompareModal({
  candidates,
  isOpen,
  onClose,
  onRemove,
  onClearAll,
  onInspect,
}: CompareModalProps) {
  useDialogFocus(isOpen);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 overflow-y-auto"
      role="dialog"
      onKeyDown={e => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      aria-modal="true"
      aria-labelledby="compare-modal-title"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-6xl bg-slate-900 rounded-xl shadow-2xl overflow-hidden flex flex-col my-8 max-h-[92vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-950 border-b border-slate-800">
          <div>
            <h2 id="compare-modal-title" className="text-base font-bold text-slate-100 flex items-center gap-2">
              <span className="text-emerald-400">Seed Comparison & Map Breakdown</span>
              <span className="text-xs font-normal text-slate-400">({candidates.length} of 4 max)</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Side-by-side evaluation of map layout geometry, overworld structures, biomes, and nether anchors
            </p>
          </div>
          <div className="flex items-center gap-3">
            {candidates.length > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="text-xs text-slate-400 hover:text-rose-400 transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-rose-400 rounded px-1.5 py-0.5"
              >
                Clear all
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close seed comparison dialog"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Pillar Differentiation Notice Banner */}
        <div className="px-6 py-2 bg-slate-950/80 border-b border-slate-800 text-[11px] text-slate-400 flex items-center gap-2">
          <span className="text-amber-400 font-semibold">&#9432; Note:</span>
          <span>Pillar scores (Realm out of 1,250 points, Personalized out of 100%, Rare record measures, Presets) reflect distinct evaluation criteria and are not directly comparable across different pillars.</span>
        </div>

        {/* Comparison Grid */}
        <div className="flex-1 overflow-x-auto p-4 sm:p-6">
          {candidates.length === 0 ? (
            <div className="text-center py-16 text-slate-400 text-sm space-y-2">
              <div className="text-2xl">⚖️</div>
              <p>No seeds selected for comparison.</p>
              <p className="text-xs text-slate-500">
                Click "Compare" on any candidate card to add up to 4 seeds for side-by-side layout breakdown.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
              {candidates.map(c => {
                const [lox, loz, hix, hiz] = c.bounds || [
                  -c.border_side / 2,
                  -c.border_side / 2,
                  c.border_side / 2,
                  c.border_side / 2,
                ];

                const anchorCoords = Array.isArray(c.anchor) ? c.anchor : [0, 0];
                const netherAnchor =
                  c.nether_anchor ||
                  (Array.isArray(c.anchor)
                    ? [Math.floor(c.anchor[0] / 8), Math.floor(c.anchor[1] / 8)]
                    : null);

                // Split contributions into Overworld, Biome, and Nether categories
                const contributions = c.contributions || [];

                const overworldContribs = contributions.filter(
                  item =>
                    item.feature?.startsWith('structure.') &&
                    !item.feature.includes('fortress') &&
                    !item.feature.includes('bastion')
                );

                const biomeContribs = contributions.filter(
                  item =>
                    item.feature?.startsWith('biome.') &&
                    !item.feature.includes('nether_') &&
                    !item.feature.includes('crimson') &&
                    !item.feature.includes('warped') &&
                    !item.feature.includes('soul_sand') &&
                    !item.feature.includes('basalt')
                );

                const netherContribs = contributions.filter(
                  item =>
                    item.feature?.includes('fortress') ||
                    item.feature?.includes('bastion') ||
                    item.feature?.includes('nether_') ||
                    item.feature?.includes('crimson') ||
                    item.feature?.includes('warped') ||
                    item.feature?.includes('soul_sand') ||
                    item.feature?.includes('basalt')
                );

                const generalContribs = contributions.filter(
                  item =>
                    !overworldContribs.includes(item) &&
                    !biomeContribs.includes(item) &&
                    !netherContribs.includes(item)
                );

                return (
                  <div
                    key={`${c.world_id}:${c.layout_id}`}
                    className="flex flex-col bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3 shadow-lg"
                  >
                    {/* Seed Header */}
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                          Seed String
                        </span>
                        <div
                          className="font-mono text-xs font-bold text-emerald-400 select-all break-all"
                          title={c.seed}
                        >
                          {c.seed}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemove(c)}
                        aria-label="Remove from comparison"
                        className="catalog-icon-button hover:text-rose-400 p-1 text-slate-400"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                          <path d="M6 6l12 12M6 18 18 6" />
                        </svg>
                      </button>
                    </div>

                    {/* Compact Interactive Mini Map Thumbnail */}
                    <div className="rounded-lg overflow-hidden border border-slate-800/80 bg-slate-900 relative">
                      <SvgMap
                        bounds={[lox, loz, hix, hiz]}
                        borderSide={c.border_side}
                        anchor={c.anchor}
                        compact={true}
                        showCoordinates={false}
                      />
                      <button
                        type="button"
                        onClick={() => onInspect(c)}
                        className="absolute bottom-1 right-1 bg-slate-900/90 hover:bg-slate-800 text-[10px] font-medium text-emerald-400 px-2 py-0.5 rounded border border-slate-700 backdrop-blur transition-colors"
                      >
                        Zoom Map &rarr;
                      </button>
                    </div>

                    {/* Metrics Bar */}
                    <div className="space-y-1.5 pt-2 border-t border-slate-800 text-xs">
                      {c.pillar_id && (
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="text-slate-400">Pillar:</span>
                          <span className="px-1.5 py-0.5 rounded font-semibold uppercase tracking-wider bg-slate-900 border border-slate-700 text-emerald-300">
                            {c.pillar_id === 'realm'
                              ? 'Realm / Server'
                              : c.pillar_id === 'rare'
                              ? 'Rare Record'
                              : c.pillar_id === 'presets'
                              ? 'Preset Start'
                              : 'Personalized'}
                          </span>
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="bg-slate-900/60 p-1.5 rounded border border-slate-800/60">
                          <span className="text-[10px] text-slate-400 block">
                            {c.pillar_id === 'realm'
                              ? 'Realm Score'
                              : c.pillar_id === 'rare'
                              ? 'Record Measure'
                              : c.pillar_id === 'presets'
                              ? 'Preset Match'
                              : 'Custom Score'}
                          </span>
                          <span className="font-bold text-emerald-400">
                            {c.pillar_id === 'realm'
                              ? `${String(c.metric?.score ?? c.score)} / 1250`
                              : c.pillar_id === 'personalized' || !c.pillar_id
                              ? `${typeof c.score === 'number' ? c.score.toFixed(1) : String(c.score)} / 100`
                              : typeof c.score === 'number'
                              ? c.score.toFixed(1)
                              : String(c.score)}
                          </span>
                        </div>
                        <div className="bg-slate-900/60 p-1.5 rounded border border-slate-800/60">
                          <span className="text-[10px] text-slate-400 block">Border Side</span>
                          <span className="font-bold text-slate-200">{c.border_side}m</span>
                        </div>
                      </div>

                      {/* Realm Points Breakdown (Overworld, Biome, Nether) */}
                      {Boolean(c.metric?.group_scores || c.pillar_id === 'realm') && (
                        <div className="bg-emerald-950/40 p-2 rounded-lg border border-emerald-800/70 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between text-emerald-300 font-semibold text-[11px]">
                            <span>Realm Points Breakdown</span>
                            <span className="font-mono text-[10px]">{String(c.metric?.score ?? c.score)}/1250 pts</span>
                          </div>
                          <div className="grid grid-cols-3 gap-1 text-[10px] text-center pt-1 border-t border-emerald-800/60">
                            <div className="bg-slate-900/80 p-1 rounded">
                              <div className="text-slate-400 text-[9px] uppercase">Overworld</div>
                              <div className="font-mono text-emerald-400 font-bold">{(c.metric?.group_scores as any)?.overworld ?? '?'}/845</div>
                            </div>
                            <div className="bg-slate-900/80 p-1 rounded">
                              <div className="text-slate-400 text-[9px] uppercase">Luxury Biomes</div>
                              <div className="font-mono text-emerald-400 font-bold">{(c.metric?.group_scores as any)?.luxury_biomes ?? '?'}/265</div>
                            </div>
                            <div className="bg-slate-900/80 p-1 rounded">
                              <div className="text-slate-400 text-[9px] uppercase">Nether</div>
                              <div className="font-mono text-emerald-400 font-bold">{(c.metric?.group_scores as any)?.nether ?? '?'}/140</div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Anchor & Coordinates Info */}
                    <div className="text-[11px] font-mono bg-slate-900/40 p-2 rounded border border-slate-800/60 text-slate-400 space-y-0.5">
                      <div className="flex justify-between">
                        <span>Center:</span>
                        <span className="text-slate-200">
                          [{anchorCoords[0]}, {anchorCoords[1]}]
                        </span>
                      </div>
                      {c.anchor_evidence && (
                        <div className="text-[10px] text-amber-300 font-sans truncate">
                          {ANCHOR_LABELS[c.anchor_evidence.mode]}
                        </div>
                      )}
                      <div className="flex justify-between text-[10px] text-slate-500 pt-0.5 border-t border-slate-800/60">
                        <span>Bounds:</span>
                        <span>
                          [{lox}, {loz}] &rarr; [{hix}, {hiz}]
                        </span>
                      </div>
                    </div>

                    {/* OVERWORLD BREAKDOWN */}
                    <div className="space-y-1 pt-2 border-t border-slate-800">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                        <span>🌍 Overworld</span>
                        <span className="text-slate-500 font-mono">
                          {overworldContribs.length} criteria
                        </span>
                      </div>
                      {overworldContribs.length === 0 ? (
                        <div className="text-[11px] text-slate-500 italic">No specific structure requirements</div>
                      ) : (
                        <div className="space-y-1">
                          {overworldContribs.map((item, idx) => {
                            const feat = item.feature || item.kind || `Structure ${idx + 1}`;
                            const w = item.max_units ? (item.utility_units * 100) / item.max_units : 0;
                            return (
                              <div
                                key={idx}
                                className="flex items-center justify-between text-[11px] bg-slate-900/60 px-2 py-1 rounded"
                              >
                                <span className="text-slate-300 truncate max-w-[130px] flex items-center gap-1">
                                  <span>{getFeatureIcon(feat)}</span>
                                  <span>{featureLabel(feat)}</span>
                                </span>
                                <span className="font-mono text-emerald-400 text-[10px]">
                                  {item.status === 'unknown' ? '?' : `${w.toFixed(0)}%`}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* BIOME BREAKDOWN */}
                    <div className="space-y-1 pt-2 border-t border-slate-800">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                        <span>🌱 Biomes</span>
                        <span className="text-slate-500 font-mono">
                          {biomeContribs.length} criteria
                        </span>
                      </div>
                      {biomeContribs.length === 0 ? (
                        <div className="text-[11px] text-slate-500 italic">Standard biome mix</div>
                      ) : (
                        <div className="space-y-1">
                          {biomeContribs.map((item, idx) => {
                            const feat = item.feature || item.any_of?.map(featureLabel).join(' or ') || item.kind || `Biome ${idx + 1}`;
                            const w = item.max_units ? (item.utility_units * 100) / item.max_units : 0;
                            return (
                              <div
                                key={idx}
                                className="flex items-center justify-between text-[11px] bg-slate-900/60 px-2 py-1 rounded"
                              >
                                <span className="text-slate-300 truncate max-w-[130px] flex items-center gap-1">
                                  <span>{getFeatureIcon(item.feature || (item.any_of?.[0] ?? ''))}</span>
                                  <span>{featureLabel(feat)}</span>
                                </span>
                                <span className="font-mono text-cyan-400 text-[10px]">
                                  {item.status === 'unknown' ? '?' : `${w.toFixed(0)}%`}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* NETHER BREAKDOWN */}
                    <div className="space-y-1 pt-2 border-t border-slate-800">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-rose-400">
                        <span>🔥 Nether Projection</span>
                        {netherAnchor && (
                          <span className="font-mono text-[10px] text-slate-400">
                            [{netherAnchor[0]}, {netherAnchor[1]}]
                          </span>
                        )}
                      </div>
                      {netherContribs.length > 0 ? (
                        <div className="space-y-1">
                          {netherContribs.map((item, idx) => {
                            const feat = item.feature || item.kind || `Nether ${idx + 1}`;
                            const w = item.max_units ? (item.utility_units * 100) / item.max_units : 0;
                            return (
                              <div
                                key={idx}
                                className="flex items-center justify-between text-[11px] bg-slate-900/60 px-2 py-1 rounded text-rose-300"
                              >
                                <span className="truncate max-w-[130px] flex items-center gap-1">
                                  <span>{getFeatureIcon(feat)}</span>
                                  <span>{featureLabel(feat)}</span>
                                </span>
                                <span className="font-mono text-rose-400 text-[10px]">
                                  {item.status === 'unknown' ? '?' : `${w.toFixed(0)}%`}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-400 bg-slate-900/40 p-1.5 rounded">
                          Fixed 1024m scope centered at projected Nether coordinates
                        </div>
                      )}
                    </div>

                    {/* Additional Preferences if Any */}
                    {generalContribs.length > 0 && (
                      <div className="space-y-1 pt-1 text-[11px]">
                        {generalContribs.map((item, idx) => {
                          const feat = item.feature || item.any_of?.map(featureLabel).join(' or ') || item.kind || `Other ${idx + 1}`;
                          return (
                            <div key={idx} className="flex justify-between text-slate-400 text-[10px]">
                              <span className="truncate max-w-[120px]">{featureLabel(feat)}</span>
                              <span className="text-slate-300 font-mono">
                                {item.status === 'unknown' ? '?' : `${item.utility_units.toFixed(1)}u`}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Action Button */}
                    <div className="pt-3 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => onInspect(c)}
                        className="w-full py-1.5 text-xs font-semibold rounded catalog-primary transition-colors flex items-center justify-center gap-1.5"
                      >
                        <span>Inspect Full Details & Map</span>
                        <span>&rarr;</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-950 border-t border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
