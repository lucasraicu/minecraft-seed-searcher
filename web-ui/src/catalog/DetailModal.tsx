import { useDialogFocus } from './useDialogFocus';
import { useState } from 'react';
import type { CatalogDetailResponse, BorderSide, AnchorMode } from './types';
import { SvgMap } from './SvgMap';
import { EvidenceSummary } from './EvidenceSummary';
import { ANCHOR_LABELS, featureLabel, getFeatureIcon, getFeatureColor } from './constants';

interface DetailModalProps {
  detail: CatalogDetailResponse | null;
  seedString: string;
  snapshotId: string;
  worldId: string;
  layoutId: string;
  isOpen: boolean;
  onClose: () => void;
  isLoading?: boolean;
  error?: string | null;
}

export function DetailModal({
  detail,
  seedString,
  snapshotId,
  worldId,
  layoutId,
  isOpen,
  onClose,
  isLoading = false,
  error = null,
}: DetailModalProps) {
  const [copyError, setCopyError] = useState('');
  const [copiedShare, setCopiedShare] = useState(false);
  const [copiedSeed, setCopiedSeed] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [activeTab, setActiveTab] = useState<'map' | 'overworld' | 'biomes' | 'nether' | 'raw'>('map');

  useDialogFocus(isOpen);

  if (!isOpen) return null;

  const handleCopyJson = async () => {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(JSON.stringify(detail, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      setCopyError('Clipboard unavailable.');
    }
  };

  const handleCopySeed = async () => {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(
        typeof detail?.identity?.seed === 'string' ? detail.identity.seed : seedString
      );
      setCopiedSeed(true);
      setTimeout(() => setCopiedSeed(false), 2000);
    } catch {
      setCopyError('Clipboard unavailable. Select and copy the seed manually.');
    }
  };

  const handleCopyShareLink = async () => {
    setCopyError('');
    const effectiveLayoutId = typeof detail?.layout?.layout_id === 'string' ? detail.layout.layout_id : String(layoutId || '');
    const shareUrl = `${window.location.origin}${window.location.pathname}#catalog?snapshot=${encodeURIComponent(
      snapshotId
    )}&world=${encodeURIComponent(worldId)}&layout=${encodeURIComponent(effectiveLayoutId)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2500);
    } catch {
      setCopyError('Clipboard unavailable. Select and copy the deep link manually.');
    }
  };

  const layout = detail?.layout;
  const borderSide = (layout?.border_side as BorderSide) || 4096;
  const anchor = (layout?.anchor as [number, number] | string) || [0, 0];
  const anchorMode: AnchorMode =
    detail?.anchor_evidence?.mode ||
    detail?.anchor_roles?.[0]?.mode ||
    layout?.anchor_mode ||
    (Array.isArray(anchor) && anchor[0] === 0 && anchor[1] === 0 ? 'origin' : 'recommended');

  // Compute bounds from layout side and anchor if not explicit
  let bounds: [number, number, number, number] = [
    -borderSide / 2,
    -borderSide / 2,
    borderSide / 2,
    borderSide / 2,
  ];
  if (Array.isArray(anchor) && anchor.length === 2 && typeof anchor[0] === 'number') {
    const half = borderSide / 2;
    bounds = [anchor[0] - half, anchor[1] - half, anchor[0] + half, anchor[1] + half];
  }

  const structures = detail?.structures || {};
  const biomeWitnesses = detail?.biome_witnesses || [];
  const totalStructurePoints = Object.values(structures).reduce((acc, pts) => acc + pts.length, 0);

  // Nether structures and witnesses
  const netherStructures = detail?.nether_structures || {};
  const totalNetherStructures = Object.values(netherStructures).reduce((acc, pts) => acc + pts.length, 0);
  const netherBiomeWitnesses = detail?.nether_biome_witnesses || [];
  const netherBounds = detail?.nether_bounds;

  // Extract spawn coordinate and distance if available in anchor roles / evidence
  const spawnEvidence =
    detail?.anchor_roles?.find(r => r.mode.startsWith('world_spawn_')) ||
    (detail?.anchor_evidence?.mode.startsWith('world_spawn_') ? detail.anchor_evidence : null) ||
    (detail as unknown as { anchor_sources?: Array<{ mode: string; coordinate: [number, number] }> })
      ?.anchor_sources?.find(s => s.mode?.startsWith('world_spawn_'));

  const spawnPoint: [number, number] | null = spawnEvidence?.coordinate || null;
  const spawnDist =
    spawnPoint && Array.isArray(anchor) && typeof anchor[0] === 'number'
      ? Math.round(Math.hypot(spawnPoint[0] - anchor[0], spawnPoint[1] - anchor[1]))
      : null;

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
      aria-labelledby="detail-modal-title"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-5xl bg-slate-900 rounded-xl shadow-2xl overflow-hidden flex flex-col my-8 max-h-[92vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between px-4 sm:px-6 py-4 bg-slate-950 border-b border-slate-800 gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-emerald-950 text-emerald-400 border border-emerald-800">
                Seed Inspection
              </span>
              <span className="text-xs text-slate-400 font-mono break-all">
                Snapshot: {snapshotId}
              </span>
            </div>
            <h2
              id="detail-modal-title"
              className="text-base sm:text-lg font-bold text-slate-100 mt-1 flex flex-wrap items-center gap-2"
            >
              <span className="font-mono text-emerald-400 select-all break-all">
                {typeof detail?.identity?.seed === 'string' ? detail.identity.seed : seedString}
              </span>
              <button
                type="button"
                onClick={handleCopySeed}
                className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                {copiedSeed ? '✓ Copied' : 'Copy'}
              </button>
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center px-3 py-1.5 text-xs font-medium rounded bg-emerald-900/40 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              {copiedShare ? '✓ Link Copied!' : 'Share Deep Link'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close seed detail dialog"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {copyError && <p role="alert" className="px-6 py-2 text-xs text-amber-300">{copyError}</p>}

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {isLoading && (
            <div className="py-20 text-center text-slate-400 space-y-3">
              <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
              <p className="text-sm">Loading saved seed layout details…</p>
            </div>
          )}

          {error && !isLoading && (
            <div className="p-4 rounded-lg bg-rose-950/40 border border-rose-800 text-rose-300 text-sm">
              <div className="font-semibold mb-1">Failed to load seed details</div>
              <div>{error}</div>
            </div>
          )}

          {!isLoading && !error && detail && (
            <>
              {/* Evidence & Integrity Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span className="font-medium text-slate-300">
                    Evidence Source: <strong className="text-emerald-400">{detail.evidence_label || 'Immutable predictor observation'}</strong>
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Precomputed observation geometry &bull; No on-the-fly generation &bull; Pure public serving
                </div>
              </div>

              {/* Accuracy & BDS Notices */}
              {detail.structure_evidence && (
                <section aria-label="BDS checks for this selected border" className="space-y-2">
                  <p className="text-xs text-slate-400">BDS checks for the selected center and border. Map points remain predictor observations.</p>
                  {Object.entries(detail.structure_evidence)
                    .filter(([, value]) => value.tested_count > 0)
                    .map(([feature, summary]) => (
                      <div key={feature} className="p-2.5 rounded bg-slate-950 border border-slate-800 text-xs">
                        <p className="text-slate-300 font-semibold mb-1">
                          {feature.replace('structure.', '').replaceAll('_', ' ')}: BDS verification check
                        </p>
                        <EvidenceSummary summary={summary} />
                      </div>
                    ))}
                  {!Object.values(detail.structure_evidence).some(value => value.tested_count > 0) && (
                    <p className="text-xs text-slate-400">These structure predictions have not been checked in BDS.</p>
                  )}
                </section>
              )}

              {detail.biome_evidence && detail.biome_evidence.checks.length > 0 && (
                <p className="text-xs text-amber-300 px-3 py-1.5 rounded bg-amber-950/30 border border-amber-900/60">
                  {detail.biome_evidence.checks.length} BDS biome API observations recorded inside this border.{' '}
                  {detail.biome_evidence.interpretation}
                </p>
              )}

              {/* Layout metadata summary cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Border Size</div>
                  <div className="text-sm font-bold text-slate-100 mt-0.5">
                    {borderSide} &times; {borderSide}m
                  </div>
                </div>

                <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-[11px]">
                    {detail?.anchor_evidence || layout?.anchor_mode ? ANCHOR_LABELS[anchorMode] : 'Center Anchor'}
                  </div>
                  <div className="text-sm font-mono font-bold text-slate-100 mt-0.5">
                    {Array.isArray(anchor) ? `${anchor[0]}, ${anchor[1]}` : anchor}
                  </div>
                </div>

                {spawnPoint ? (
                  <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                    <div className="text-slate-400 text-[11px]">World Spawn</div>
                    <div className="text-sm font-mono font-bold text-amber-300 mt-0.5">
                      {spawnPoint[0]}, {spawnPoint[1]}
                      {spawnDist != null && <span className="text-xs text-slate-400 ml-1">({spawnDist}m)</span>}
                    </div>
                  </div>
                ) : (
                  <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                    <div className="text-slate-400 text-[11px]">World Spawn</div>
                    <div className="text-xs text-slate-500 mt-1">Unverified</div>
                  </div>
                )}

                <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Overworld Starts</div>
                  <div className="text-sm font-bold text-emerald-400 mt-0.5">
                    {totalStructurePoints} points
                  </div>
                </div>

                <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Nether Structures</div>
                  <div className="text-sm font-bold text-rose-400 mt-0.5">
                    {totalNetherStructures} points
                  </div>
                </div>

                <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Biome Witnesses</div>
                  <div className="text-sm font-bold text-cyan-400 mt-0.5">
                    {biomeWitnesses.length + netherBiomeWitnesses.length} samples
                  </div>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="flex flex-wrap border-b border-slate-800 text-xs font-medium gap-x-6 gap-y-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('map')}
                  className={`pb-2 border-b-2 transition-colors flex items-center gap-1.5 ${
                    activeTab === 'map'
                      ? 'border-emerald-500 text-emerald-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>🗺️</span>
                  <span>Interactive Map Canvas</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('overworld')}
                  className={`pb-2 border-b-2 transition-colors flex items-center gap-1.5 ${
                    activeTab === 'overworld'
                      ? 'border-emerald-500 text-emerald-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>🌍</span>
                  <span>Overworld Breakdown ({totalStructurePoints})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('biomes')}
                  className={`pb-2 border-b-2 transition-colors flex items-center gap-1.5 ${
                    activeTab === 'biomes'
                      ? 'border-emerald-500 text-emerald-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>🌱</span>
                  <span>Biome Breakdown ({biomeWitnesses.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('nether')}
                  className={`pb-2 border-b-2 transition-colors flex items-center gap-1.5 ${
                    activeTab === 'nether'
                      ? 'border-emerald-500 text-emerald-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>🔥</span>
                  <span>Nether Breakdown ({totalNetherStructures})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('raw')}
                  className={`pb-2 border-b-2 transition-colors flex items-center gap-1.5 ${
                    activeTab === 'raw'
                      ? 'border-emerald-500 text-emerald-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>📄</span>
                  <span>Technical Specs</span>
                </button>
              </div>

              {/* Tab 1: Enhanced Interactive Centerpiece Map */}
              {activeTab === 'map' && (
                <div className="space-y-2">
                  <SvgMap
                    bounds={bounds}
                    borderSide={borderSide}
                    anchor={anchor}
                    anchorMode={anchorMode}
                    structures={structures}
                    biomeWitnesses={biomeWitnesses}
                    netherStructures={netherStructures}
                    netherBounds={netherBounds}
                    netherBiomeWitnesses={netherBiomeWitnesses}
                    coverage={detail.coverage}
                    accuracyTiles={detail.accuracy?.tiles}
                    spawnPoint={spawnPoint}
                    spawnDistance={spawnDist}
                  />
                  <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-between px-1">
                    <span>
                      💡 Tip: Click any structure or biome icon to inspect its exact coordinates and distance. Drag to pan, scroll to zoom.
                    </span>
                    <span>Toggle Overworld / Nether with the switch in the top-left toolbar.</span>
                  </div>
                </div>
              )}

              {/* Tab 2: Overworld Structures Breakdown */}
              {activeTab === 'overworld' && (
                <div className="bg-slate-950 rounded-lg border border-slate-800 p-4 max-h-[500px] overflow-y-auto space-y-4">
                  {Object.keys(structures).length === 0 ? (
                    <p className="text-slate-400 text-xs">No Overworld structure starts recorded in this border layout.</p>
                  ) : (
                    <div className="space-y-4">
                      {Object.entries(structures).map(([feat, coords]) => {
                        const icon = getFeatureIcon(feat);
                        const color = getFeatureColor(feat);

                        return (
                          <div key={feat} className="space-y-2 pb-3 border-b border-slate-800/80 last:border-b-0">
                            <div className="flex items-center justify-between text-xs font-semibold">
                              <span className="flex items-center gap-2" style={{ color }}>
                                <span className="text-sm">{icon}</span>
                                <span>{featureLabel(feat)}</span>
                              </span>
                              <span className="text-slate-400 font-mono text-[11px]">
                                {coords.length} {coords.length === 1 ? 'location' : 'locations'}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                              {coords.map(([sx, sz], i) => {
                                const distCenter = Array.isArray(anchor) && typeof anchor[0] === 'number'
                                  ? Math.round(Math.hypot(sx - anchor[0], sz - anchor[1]))
                                  : null;

                                return (
                                  <div
                                    key={i}
                                    className="text-[11px] font-mono bg-slate-900 p-2 rounded border border-slate-800 text-slate-300 space-y-0.5"
                                  >
                                    <div className="text-emerald-400 font-bold">
                                      X: {sx}, Z: {sz}
                                    </div>
                                    {distCenter !== null && (
                                      <div className="text-[10px] text-slate-400">
                                        {distCenter}m to Center
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Biome Witnesses Breakdown */}
              {activeTab === 'biomes' && (
                <div className="bg-slate-950 rounded-lg border border-slate-800 p-4 max-h-[500px] overflow-y-auto space-y-4">
                  {detail.accuracy && (
                    <div className="text-xs p-3 rounded bg-slate-900 border border-slate-800 space-y-1.5">
                      <div className="font-semibold text-emerald-400">Exact Biome Refinement Coverage</div>
                      <p className="text-slate-300 text-[11px]">{detail.accuracy.interpretation}</p>
                      {detail.accuracy.tiles.length > 0 && (
                        <div className="text-[11px] text-slate-400 font-mono">
                          Saved Exact-Scope Tiles: {detail.accuracy.tiles.length} tile(s)
                        </div>
                      )}
                    </div>
                  )}

                  {biomeWitnesses.length === 0 ? (
                    <p className="text-slate-400 text-xs">No Overworld biome witness samples recorded inside this border.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs text-slate-300">
                        <thead className="bg-slate-900 text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="py-2 px-3">Biome Feature</th>
                            <th className="py-2 px-3">X</th>
                            <th className="py-2 px-3">Y (Height)</th>
                            <th className="py-2 px-3">Z</th>
                            <th className="py-2 px-3">Evidence State</th>
                            <th className="py-2 px-3">Dist to Center</th>
                            <th className="py-2 px-3">Dist² from Anchor</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 font-mono">
                          {biomeWitnesses.map((bw, i) => {
                            const yHeight = Number.isSafeInteger(bw.y) ? bw.y : undefined;
                            const evidenceState = yHeight === undefined ? 'Height unavailable' : `Predicted sample at Y=${yHeight}`;
                            const dist = Math.round(Math.sqrt(bw.distance_squared));

                            return (
                              <tr key={i} className="hover:bg-slate-900/50">
                                <td className="py-2 px-3 font-sans font-medium text-emerald-400 flex items-center gap-1.5">
                                  <span>{getFeatureIcon(bw.feature)}</span>
                                  <span>{featureLabel(bw.feature)}</span>
                                </td>
                                <td className="py-2 px-3">{bw.x}</td>
                                <td className="py-2 px-3 text-cyan-300 font-semibold">{yHeight ?? 'Unknown'}</td>
                                <td className="py-2 px-3">{bw.z}</td>
                                <td className="py-2 px-3 font-sans text-[11px] text-slate-400">{evidenceState}</td>
                                <td className="py-2 px-3 text-slate-300 font-sans">{dist}m</td>
                                <td className="py-2 px-3 text-slate-400">{bw.distance_squared}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 4: Nether Breakdown */}
              {activeTab === 'nether' && (
                <div className="bg-slate-950 rounded-lg border border-slate-800 p-4 max-h-[500px] overflow-y-auto space-y-4">
                  {/* Nether Anchor & Conversion banner */}
                  <div className="p-3 bg-rose-950/30 border border-rose-900/60 rounded-lg text-xs space-y-1">
                    <div className="font-semibold text-rose-300">
                      Nether Observations &bull; Fixed 1024 &times; 1024 Blocks Scope
                    </div>
                    <p className="text-slate-300 text-[11px]">
                      Projected Nether Center: X={Array.isArray(anchor) ? Math.floor(anchor[0] / 8) : 0}, Z=
                      {Array.isArray(anchor) ? Math.floor(anchor[1] / 8) : 0}. Coordinates calculated by dividing
                      the Overworld anchor by 8.
                    </p>
                    {netherBounds && (
                      <p className="text-slate-400 font-mono text-[10px]">
                        Bounds: X [{netherBounds[0]}, {netherBounds[2]}), Z [{netherBounds[1]}, {netherBounds[3]})
                      </p>
                    )}
                  </div>

                  {/* Nether Structures */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold text-rose-400 uppercase tracking-wider">
                      Nether Structure Starts
                    </h4>
                    {Object.keys(netherStructures).length === 0 ? (
                      <p className="text-xs text-slate-400">No Nether structures recorded in this layout.</p>
                    ) : (
                      <div className="space-y-3">
                        {Object.entries(netherStructures).map(([feat, coords]) => (
                          <div key={feat} className="space-y-2">
                            <div className="flex items-center justify-between text-xs font-medium text-slate-200">
                              <span className="flex items-center gap-1.5">
                                <span>{getFeatureIcon(feat)}</span>
                                <span className="font-semibold">{featureLabel(feat)}</span>
                              </span>
                              <span className="text-slate-400 font-mono">{coords.length} found</span>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {coords.map(([nx, nz], i) => (
                                <div
                                  key={i}
                                  className="text-[11px] font-mono bg-slate-900 px-2.5 py-1.5 rounded border border-slate-800 text-rose-300"
                                >
                                  X: {nx}, Z: {nz}
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Nether Biome Witnesses */}
                  <div className="space-y-2 pt-2 border-t border-slate-800">
                    <h4 className="text-xs font-semibold text-rose-400 uppercase tracking-wider">
                      Nether Biome Witnesses ({netherBiomeWitnesses.length})
                    </h4>
                    {netherBiomeWitnesses.length === 0 ? (
                      <p className="text-xs text-slate-400">No saved Nether biome witnesses in this layout.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {netherBiomeWitnesses.map((w, i) => (
                          <div
                            key={i}
                            className="text-xs bg-slate-900 p-2 rounded border border-slate-800 flex items-center justify-between"
                          >
                            <span className="text-slate-200 font-medium flex items-center gap-1.5">
                              <span>{getFeatureIcon(w.feature)}</span>
                              <span>{featureLabel(w.feature)}</span>
                            </span>
                            <span className="font-mono text-slate-400 text-[11px]">
                              X: {w.x}, Y: {w.y}, Z: {w.z}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Tab 5: Technical Specs & Provenance */}
              {activeTab === 'raw' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-200">Catalog Provenance & Specs</h4>
                      <p className="text-xs text-slate-400">Deterministic hashes and generation parameters for this seed record.</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyJson}
                      className="px-3 py-1.5 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors flex items-center gap-1.5"
                    >
                      <span>{copiedJson ? '✓' : '📋'}</span>
                      <span>{copiedJson ? 'Receipt Copied!' : 'Copy Verification Receipt'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 space-y-1">
                      <div className="text-slate-400 font-medium">Snapshot ID</div>
                      <div className="font-mono text-emerald-400 text-[11px] break-all">{detail?.snapshot_id || snapshotId}</div>
                    </div>
                    <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 space-y-1">
                      <div className="text-slate-400 font-medium">World ID</div>
                      <div className="font-mono text-slate-300 text-[11px] break-all">{detail?.world_id || worldId}</div>
                    </div>
                    <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 space-y-1">
                      <div className="text-slate-400 font-medium">Layout ID</div>
                      <div className="font-mono text-slate-300 text-[11px] break-all">{typeof detail?.layout?.layout_id === 'string' ? detail.layout.layout_id : String(layoutId || '')}</div>
                    </div>
                    <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 space-y-1">
                      <div className="text-slate-400 font-medium">Anchor & Border</div>
                      <div className="font-mono text-slate-300 text-[11px]">
                        Center: [{Array.isArray(anchor) ? anchor.join(', ') : String(anchor)}] · Border: {borderSide}m ({anchorMode})
                      </div>
                    </div>
                  </div>

                  <div className="p-3 bg-slate-950/80 rounded-lg border border-slate-800 text-xs space-y-2">
                    <div className="text-slate-400 font-medium">Verification Status & Protocol</div>
                    <div className="text-slate-300 space-y-1">
                      <div><strong className="text-slate-400">Evidence Method:</strong> {detail?.biome_evidence?.method || 'saved_predicted_xyz_v3'}</div>
                      <div><strong className="text-slate-400">Interpretation:</strong> {detail?.biome_evidence?.interpretation || 'Predicted biome presence at sampled heights.'}</div>
                      <div><strong className="text-slate-400">Policy Revision:</strong> <span className="font-mono text-[11px] text-slate-400">{detail?.sampling_profile_revision || 'Standard Dynamic Envelope'}</span></div>
                    </div>
                  </div>

                  <details className="text-xs group">
                    <summary className="cursor-pointer text-slate-400 hover:text-slate-200 transition-colors py-1">
                      ▸ View Raw JSON Payload (Advanced)
                    </summary>
                    <pre className="mt-2 p-3 bg-slate-950 rounded border border-slate-800 text-slate-400 font-mono text-[10px] max-h-48 overflow-auto">
                      {JSON.stringify(detail, null, 2)}
                    </pre>
                  </details>
                </div>
              )}
            </>
          )}
        </div>

        {/* Modal Footer */}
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
