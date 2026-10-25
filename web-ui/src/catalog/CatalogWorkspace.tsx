import { useState } from 'react';
import { QuickActions } from './QuickActions';
import { ActiveCriteria } from './ActiveCriteria';
import { PillarNavigation, ProductPillar } from './pillars';
import { useCatalogState } from './useCatalogState';
import { FilterBuilder } from './FilterBuilder';
import { CandidateCard } from './CandidateCard';
import { DetailModal } from './DetailModal';
import { CompareModal } from './CompareModal';
import { FavoritesDrawer } from './FavoritesDrawer';
import { QueryExportModal } from './QueryExportModal';
import { SeedRollModal } from './SeedRollModal';
import { ANCHOR_LABELS, MAX_COMPARE_SEEDS } from './constants';
import type { CatalogCandidate } from './types';

export function CatalogWorkspace() {
  const [pillar, setPillar] = useState<'realm'|'presets'|'personalized'|'rare'>('personalized');
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [tier, setTier] = useState<'owner' | 'free' | 'plus'>(() => {
    if (typeof localStorage !== 'undefined') {
      return (localStorage.getItem('catalog_tier_mode') as 'owner' | 'free' | 'plus') || 'owner';
    }
    return 'owner';
  });
  const [isRollModalOpen, setIsRollModalOpen] = useState(false);

  const handleSetTier = (newTier: 'owner' | 'free' | 'plus') => {
    setTier(newTier);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('catalog_tier_mode', newTier);
    }
  };
  const {
    capabilities,
    snapshots,
    selectedSnapshotId,
    setSelectedSnapshotId,
    borderSide,
    setBorderSide,
    anchorMode,
    setAnchorMode,
    setActivePresetId,
    filterRows,
    setFilterRows,
    selectPreset,
    results,
    nextCursor,
    totalMatched,
    unresolvedWorlds,
    unresolvedCandidates,
    isTruncated,
    isQueryLoading,
    isFetchingMore,
    queryError,
    storageError,
    evidenceLabel,
    hasQueried,
    runQuery,
    clearFiltersAndQuery,
    loadMore,
    comparedCandidates,
    isCompareOpen,
    setIsCompareOpen,
    toggleCompare,
    removeCompared,
    clearCompared,
    favorites,
    isFavoritesOpen,
    setIsFavoritesOpen,
    toggleFavorite,
    removeFavorite,
    clearFavorites,
    importFavorites,
    inspectedCandidate,
    detailData,
    isDetailLoading,
    detailError,
    inspectCandidate,
    closeDetail,
    isExportOpen,
    setIsExportOpen,
    currentQueryPayload,
    isInitializing,
    initError,
  } = useCatalogState();

  const borderSides = capabilities?.border_sides ?? [];
  const anchorModes = snapshots.find(s => s.snapshot_id === selectedSnapshotId)?.anchor_modes ?? [];
  const isAvailable = !initError && !!capabilities && !!selectedSnapshotId;

  const preferredCount = filterRows.filter(r => r.rule === 'preferred').length;
  const requiredCount = filterRows.filter(r => r.rule === 'required').length;

  return (
    <div className="catalog-workspace min-h-screen bg-slate-900 text-slate-100 flex flex-col font-sans">
      {storageError && <p role="alert" className="bg-amber-950 text-amber-200 p-3">Saved favorites: {storageError}</p>}
      {/* Top Navbar */}
      <a href="#catalog" onClick={event => { event.preventDefault(); document.getElementById('catalog-main')?.focus(); }} className="catalog-skip-link">Skip to catalog</a>
      <header className="catalog-header border-b border-slate-800 px-4 sm:px-6 py-3 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Title & Technical Badge */}
          <div className="flex items-center gap-3">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-white flex items-center gap-2">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-emerald-300" aria-hidden="true"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></svg>
              <span>Seed Catalog</span>
            </h1>
            <span className="catalog-edition text-xs text-slate-400">
              Bedrock Edition
            </span>
          </div>

          {/* Status badge & Quick Actions */}
          <div className="flex items-center gap-2 sm:gap-4 flex-wrap">
            {/* Availability status badge */}
            <div role="status" aria-label={isInitializing ? 'Connecting to catalog' : isAvailable ? 'Catalog Ready' : 'Catalog Unavailable'} className="catalog-status flex items-center gap-1.5 text-xs">
              <span
                className={`w-2 h-2 rounded-full ${
                  isInitializing
                    ? 'bg-amber-400 animate-pulse'
                    : isAvailable
                    ? 'bg-emerald-400'
                    : 'bg-rose-500'
                }`}
                aria-hidden="true"
              ></span>
              <span className="text-slate-300 text-[11px] hidden sm:inline">
                {isInitializing
                  ? 'Connecting...'
                  : isAvailable
                  ? 'Catalog Ready'
                  : 'Catalog Unavailable'}
              </span>
            </div>

            {/* Tier Mode Switcher */}
            <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[11px]" role="group" aria-label="Catalog Access Tier">
              <button
                type="button"
                onClick={() => handleSetTier('owner')}
                className={`px-2 py-1 rounded transition-colors font-medium flex items-center gap-1 ${
                  tier === 'owner' ? 'bg-slate-800 text-emerald-400 shadow-sm font-semibold' : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Owner Mode: Unrestricted full access to all seeds and technical details"
              >
                <span>👑</span>
                <span>Owner</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetTier('free')}
                className={`px-2 py-1 rounded transition-colors font-medium flex items-center gap-1 ${
                  tier === 'free' ? 'bg-slate-800 text-amber-300 shadow-sm font-semibold' : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Customer Free Tier: 3 criteria, top 5 results, 5 daily rolls"
              >
                <span>Free</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetTier('plus')}
                className={`px-2 py-1 rounded transition-colors font-medium flex items-center gap-1 ${
                  tier === 'plus' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800 shadow-sm font-semibold' : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Customer Plus Tier: Unlimited rolls, 12 criteria, 50 results"
              >
                <span>⭐ Plus</span>
              </button>
            </div>

            {/* Quick Actions (Roll, Compare, Favorites, Export) */}
            <div className="catalog-tools flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setIsRollModalOpen(true)}
                aria-label="Roll a random seed matching criteria"
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-colors flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <span>🎲</span>
                <span>Roll a Seed</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCompareOpen(true)}
                aria-label="Open compare tray"
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  comparedCandidates.length > 0
                    ? 'bg-emerald-950/80 text-emerald-300 border-emerald-600'
                    : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
                }`}
              >
                <span>Compare</span>
                <span className="catalog-tool-count px-1.5 py-0.2 rounded bg-slate-800 text-xs font-mono">
                  {comparedCandidates.length}/{MAX_COMPARE_SEEDS}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsFavoritesOpen(true)}
                aria-label="Open saved favorites"
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  favorites.length > 0
                    ? 'bg-slate-900 text-slate-200 border-slate-700'
                    : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
                }`}
              >
                <span>Favorites</span>
                <span className="catalog-tool-count px-1.5 py-0.2 rounded bg-slate-800 text-xs font-mono">
                  {favorites.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsExportOpen(true)}
                aria-label="Export query and feedback"
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                Export
              </button>
              <QuickActions onSelect={action => {
                if (action === 'favorites') setIsFavoritesOpen(true);
                else if (action === 'compare') setIsCompareOpen(true);
                else if (action === 'export') setIsExportOpen(true);
                else setPillar(action);
              }} />
            </div>
          </div>
        </div>
      </header>

      <PillarNavigation value={pillar} onChange={setPillar} />
      {pillar !== 'personalized' && (
        <ProductPillar
          pillarId={pillar}
          snapshotId={selectedSnapshotId}
          comparedCandidates={comparedCandidates}
          favorites={favorites}
          onToggleCompare={toggleCompare}
          onToggleFavorite={toggleFavorite}
          onInspect={c =>
            inspectCandidate(c.seed, c.snapshot_id || selectedSnapshotId, c.world_id, c.layout_id)
          }
          onCustomizePreset={preset => {
            selectPreset(preset);
            setPillar('personalized');
          }}
        />
      )}

      {/* Main Container */}
      <main id={pillar === 'personalized' ? 'catalog-main' : undefined} tabIndex={-1} hidden={pillar !== 'personalized'} className="catalog-main max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex-1 space-y-6">
        {/* Concise intro hero with stored results explanation & expandable catalog details */}
        <section className="catalog-intro space-y-3">
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            Explore saved Minecraft Bedrock seeds
          </h2>
          <p className="text-sm text-slate-400 max-w-prose leading-relaxed">
            Browse saved seeds by structures, biomes and world size. Results come from stored catalog snapshots; browsing never starts a seed sweep.
          </p>

          {/* Expandable Catalog Details & Snapshot Selector */}
          <details className="catalog-disclosure text-sm text-slate-400 group">
            <summary className="cursor-pointer font-medium text-slate-300 hover:text-emerald-400 select-none flex items-center gap-1.5 transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400 rounded">
              <svg className="catalog-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>
              <span>Catalog details &amp; snapshot selector</span>
            </summary>
            <div className="mt-3 p-3 bg-slate-900/80 rounded-lg border border-slate-800 space-y-3">
              {snapshots.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <label htmlFor="snapshot-selector" className="text-slate-300 font-medium">
                    Catalog Snapshot:
                  </label>
                  <select
                    id="snapshot-selector"
                    value={selectedSnapshotId}
                    onChange={e => setSelectedSnapshotId(e.target.value)}
                    aria-label="Pinned catalog snapshot"
                    className="bg-slate-950 border border-slate-700 text-emerald-400 font-mono font-medium rounded-lg px-2.5 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    {snapshots.map(s => {
                      const hasLayouts = s.layouts != null;
                      return (
                        <option key={s.snapshot_id} value={s.snapshot_id} className="bg-slate-900 text-slate-200">
                          {s.snapshot_id.slice(0, 12)}… ({s.worlds} worlds{hasLayouts ? `, ${s.layouts} layouts` : ''})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-[11px] text-slate-400 pt-1">
                <div>Active Snapshot: <span className="font-mono text-slate-200 break-all">{selectedSnapshotId || 'None'}</span></div>
                <div>Status: <span className="text-slate-200">{isAvailable ? 'Available (Read-Only)' : 'Unavailable'}</span></div>
                <div>Evidence Policy: <span className="text-slate-200">{evidenceLabel}</span></div>
              </div>
            </div>
          </details>
        </section>

        {/* Initialization Error Banner */}
        {initError && (
          <div role="alert" className="p-4 rounded-lg bg-rose-950/40 border border-rose-800 text-rose-300 text-xs">
            <div className="font-bold mb-1">Catalog Connection Issue:</div>
            <div>{initError}</div>
            <button type="button" className="mt-3 underline" onClick={() => window.location.reload()}>Reload catalog</button>
          </div>
        )}

        {/* Search Query Control Panel */}
        <section className="catalog-query-panel space-y-4">
          {/* Mobile Filter Toggle */}
          <div className="flex sm:hidden items-center justify-between pb-2 border-b border-slate-800">
            <span className="catalog-label">Search filters</span>
            <button
              type="button"
              onClick={() => setIsMobileFilterOpen(open => !open)}
              aria-expanded={isMobileFilterOpen}
              aria-controls="catalog-filters"
              className="px-3 py-1 text-xs font-medium rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              {isMobileFilterOpen ? 'Hide filters' : 'Show filters'}
            </button>
          </div>

          <div id="catalog-filters" className={`${isMobileFilterOpen ? 'block' : 'hidden'} sm:block space-y-4`}>
            {/* World Size, Anchor & Custom Scoring Controls */}
            <div className="catalog-scope-controls pt-2 grid grid-cols-1 lg:grid-cols-3 gap-5 text-sm">
              {/* Border Side Selector */}
              <fieldset className="min-w-0 space-y-2">
                <legend className="catalog-label">Border side dimension</legend>
                <div className="flex gap-2">
                  {borderSides.map(side => (
                    <label
                      key={side}
                      className={`flex-1 py-1.5 px-2 rounded-lg border font-mono text-center font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        borderSide === side
                          ? 'bg-emerald-950 text-emerald-300 border-emerald-500'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <input className="sr-only" type="radio" name="catalog-border" value={side} checked={borderSide === side} onChange={() => setBorderSide(side)} />
                      {side}m
                    </label>
                  ))}
                </div>
              </fieldset>

              {/* Anchor Mode Selector */}
              <fieldset className="min-w-0 space-y-2">
                <legend className="catalog-label">Anchor mode</legend>
                <div className="flex gap-2">
                  {anchorModes.map(mode => (
                    <label
                      key={mode}
                      className={`flex-1 py-1.5 px-2 rounded-lg border text-center font-medium capitalize transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        anchorMode === mode
                          ? 'bg-emerald-950 text-emerald-300 border-emerald-500'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <input className="sr-only" type="radio" name="catalog-anchor" value={mode} checked={anchorMode === mode} onChange={() => setAnchorMode(mode)} />
                      {ANCHOR_LABELS[mode]}
                    </label>
                  ))}
                </div>
              </fieldset>

              {/* Explicit Ranking & Scoring Explanation */}
              <div className="space-y-1.5">
                <span className="catalog-label block">Ranking &amp; scoring logic</span>
                <div className="p-2.5 rounded-lg border border-slate-700 bg-slate-950 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                    <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                    <span>
                      {preferredCount > 0
                        ? `Custom Preference Score (${preferredCount} preferred ${preferredCount === 1 ? 'rule' : 'rules'})`
                        : requiredCount > 0
                        ? `Requirement Proximity (${requiredCount} required ${requiredCount === 1 ? 'rule' : 'rules'})`
                        : 'Neutral Balanced Baseline'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-normal">
                    {preferredCount > 0
                      ? 'Scores (0–100) are computed strictly from your chosen preferred rules, weighted by importance (1–5). Ties broken by distance.'
                      : requiredCount > 0
                      ? 'All returned seeds strictly fulfill 100% of required rules. Ranked by horizontal distance to requested features.'
                      : 'No custom preferred rules set. Using neutral balanced survival baseline. Add preferred rules below to rank seeds by your custom priorities.'}
                  </p>
                </div>
              </div>

              {/* Anchor Note in Accessible Expandable Details */}
              <details className="text-xs text-slate-400 lg:col-span-3">
                <summary className="cursor-pointer font-medium text-slate-400 hover:text-slate-300 select-none">
                  Anchor &amp; coordinate semantics
                </summary>
                <p className="mt-1 text-slate-400 leading-relaxed">
                  Origin is (0, 0), not world spawn. Recommended settlement selects the best saved center for your request. World spawn modes appear when this snapshot has saved anchors. An estimate is not game-observed spawn; neither mode establishes player landing, terrain height or safety.
                </p>
              </details>

              {unresolvedWorlds>0 && <details className="text-xs text-amber-200 lg:col-span-3">
                <summary>{unresolvedWorlds} additional retained worlds need refinement</summary>
                <p>Required evidence is incomplete. These are potential candidates, separate from matches under the selected evidence policy. Inspecting a world reads saved data; it does not start a game check.</p>
                <ul>{unresolvedCandidates.map(candidate=><li key={candidate.world_id} className="mt-1"><button type="button" className="underline" onClick={()=>inspectCandidate(candidate.seed,selectedSnapshotId,candidate.world_id,candidate.layout_id)}>Inspect {candidate.seed}</button> · center {candidate.anchor.join(', ')}</li>)}</ul>
                {unresolvedWorlds>unresolvedCandidates.length && <p>Showing the first {unresolvedCandidates.length} potential candidates.</p>}
              </details>}
            </div>

            {/* Editable Filter Rules */}
            <div className="pt-4 border-t border-slate-800/80">
              <FilterBuilder
                features={capabilities?.registry_v3?.features ?? []}
                rows={filterRows}
                onChangeRows={rows => {
                  setFilterRows(rows);
                  setActivePresetId(null); // Custom changes detach from active preset
                }}
                onResetRows={() => {
                  setFilterRows([]);
                  setActivePresetId(null);
                }}
              />
            </div>
          </div>

          <ActiveCriteria rows={filterRows} onRemove={id => {
            setFilterRows(filterRows.filter(row => row.id !== id));
            setActivePresetId(null);
          }} />

          {/* Query Action Bar */}
          <div className="catalog-query-actions pt-5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div className="text-sm text-slate-400">
              <span className="font-medium text-slate-200">{borderSide.toLocaleString()}m</span> &middot; {ANCHOR_LABELS[anchorMode]} &middot;{' '}
              <span className="text-emerald-300 font-medium">
                {preferredCount > 0
                  ? `Ranked by ${preferredCount} Preferred ${preferredCount === 1 ? 'Rule' : 'Rules'}`
                  : requiredCount > 0
                  ? `${requiredCount} Requirements Satisfied`
                  : 'Neutral Baseline Ranking'}
              </span>
            </div>

            <button
              type="button"
              id="catalog-query-submit"
              onClick={runQuery}
              disabled={isQueryLoading || !isAvailable}
              className="catalog-primary px-6 py-3 rounded-lg font-semibold text-sm disabled:opacity-50 flex items-center gap-2"
            >
              {isQueryLoading ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-slate-950 border-t-transparent rounded-full animate-spin"></span>
                  <span>Searching seeds...</span>
                </>
              ) : (
                <span>Find matching seeds</span>
              )}
            </button>
          </div>
        </section>

        {/* Results Area */}
        <section className="space-y-4" aria-label="Catalog results" aria-busy={isQueryLoading}>
          <p role="status" aria-live="polite" className="sr-only">{isQueryLoading ? 'Searching the saved catalog.' : hasQueried ? `${totalMatched} worlds matched.` : 'Ready to search the saved catalog.'}</p>
          {/* Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-slate-100">
                Catalog Results
              </h2>
              {hasQueried && !isQueryLoading && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-800 text-emerald-400 border border-slate-700">
                    {totalMatched} worlds matched
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-950 text-emerald-300 border border-emerald-800">
                    {preferredCount > 0
                      ? `Custom score: weighted by ${preferredCount} preferred ${preferredCount === 1 ? 'rule' : 'rules'}`
                      : requiredCount > 0
                      ? `Sorted by proximity to ${requiredCount} required features`
                      : 'Neutral baseline ranking'}
                  </span>
                </div>
              )}
            </div>

            <div className="catalog-evidence text-sm text-slate-400">
              <span>Evidence: <strong className="text-slate-400 font-normal">{evidenceLabel}</strong></span>
              <span className="block mt-1">No actual game certification</span>
            </div>
          </div>

          {/* Query Error State */}
          {queryError && (
            <div role="alert" className="p-4 rounded-lg bg-rose-950/40 border border-rose-800 text-rose-300 text-xs flex items-center justify-between gap-4">
              <div>
                <span className="font-bold">Query Error:</span> {queryError}
              </div>
              <button
                type="button"
                onClick={runQuery}
                className="px-3 py-1 rounded bg-rose-900/60 hover:bg-rose-900 text-rose-200 border border-rose-700 shrink-0 font-semibold"
              >
                Retry
              </button>
            </div>
          )}

          {/* Loading Skeleton */}
          {isQueryLoading && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map(i => (
                <div
                  key={i}
                  className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 animate-pulse space-y-3"
                >
                  <div className="h-4 bg-slate-800 rounded w-1/3"></div>
                  <div className="h-6 bg-slate-800 rounded w-4/5"></div>
                  <div className="h-4 bg-slate-800 rounded w-1/2"></div>
                  <div className="h-10 bg-slate-800 rounded mt-4"></div>
                </div>
              ))}
            </div>
          )}

          {/* Empty Results State */}
          {!isQueryLoading && hasQueried && results.length === 0 && !queryError && (
            <div className="p-12 bg-slate-950 rounded-xl border border-slate-800 text-center space-y-3">
              <div className="text-base font-semibold text-slate-300">
                {unresolvedWorlds>0 ? 'No evidence-backed matches yet' : 'No matching seeds found'}
              </div>
              <p className="text-sm text-slate-400 max-w-prose">
                {unresolvedWorlds>0 ? 'Potential worlds remain in the refinement list. Missing coarse witnesses do not establish absence.' : `No indexed worlds have matching evidence for the selected ${borderSide}-block border and anchor mode. Try preferred rules or different requirements.`}
              </p>
              <button
                type="button"
                onClick={clearFiltersAndQuery}
                className="mt-2 px-4 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
              >
                Clear Filters &amp; Query All
              </button>
            </div>
          )}

          {/* Pre-query Idle State */}
          {!isQueryLoading && !hasQueried && (
            <div className="catalog-idle py-8 space-y-2">
              <div className="text-base font-semibold text-slate-300">
                Ready to explore the catalog
              </div>
              <p className="text-sm text-slate-400 max-w-prose">
                Choose a category preset or build custom structure and biome criteria, then choose “Find matching seeds” to search the saved catalog.
              </p>
            </div>
          )}

          {/* Candidates Grid */}
          {!isQueryLoading && results.length > 0 && (
            <div className="space-y-4">
              {tier === 'free' && results.length > 5 && (
                <div className="p-3.5 bg-amber-950/40 border border-amber-800/80 rounded-xl text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <strong className="text-amber-100">Free Tier Preview:</strong> Showing top 5 seeds out of {totalMatched} matches. Upgrade to Plus Access to view up to 50 results and run complete exports.
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSetTier('plus')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors shrink-0 shadow-sm"
                  >
                    Upgrade to Plus ($4.99/mo)
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {(tier === 'free' ? results.slice(0, 5) : results).map((candidate: CatalogCandidate) => {
                const favId = `${selectedSnapshotId}:${candidate.world_id}:${candidate.layout_id}`;
                const isFav = favorites.some(f => f.id === favId);
                const isComp = comparedCandidates.some(
                  c => c.world_id === candidate.world_id && c.layout_id === candidate.layout_id && c.snapshot_id === candidate.snapshot_id
                );
                const canComp = comparedCandidates.length < MAX_COMPARE_SEEDS;

                return (
                  <CandidateCard
                    key={`${candidate.world_id}:${candidate.layout_id}`}
                    candidate={candidate}
                    snapshotId={selectedSnapshotId}
                    isCompared={isComp}
                    canCompare={canComp}
                    isFavorite={isFav}
                    onToggleCompare={toggleCompare}
                    onToggleFavorite={toggleFavorite}
                    onInspect={c =>
                      inspectCandidate(c.seed, selectedSnapshotId, c.world_id, c.layout_id)
                    }
                  />
                );
              })}
              </div>
            </div>
          )}

          {/* Pagination Controls */}
          {!isQueryLoading && results.length > 0 && (
            <div className="pt-4 flex flex-col items-center justify-center space-y-2">
              {nextCursor ? (
                <button
                  type="button"
                  onClick={loadMore}
                  disabled={isFetchingMore}
                  className="px-6 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 shadow-sm transition-colors flex items-center gap-2"
                >
                  {isFetchingMore ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-slate-300 border-t-transparent rounded-full animate-spin"></span>
                      <span>Loading Next Page...</span>
                    </>
                  ) : (
                    <span>Load More Candidates &darr;</span>
                  )}
                </button>
              ) : (
                <div className="text-xs text-slate-400 font-mono">
                  {isTruncated ? `Top ${results.length} ranked worlds loaded out of ${totalMatched} matches; narrow your filters to see other worlds.` : `All ${totalMatched} candidate results loaded.`}
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      <footer className="catalog-footer max-w-7xl mx-auto w-full px-4 sm:px-6 py-8 text-xs text-slate-400 space-y-2 border-t border-slate-800">
        <p>Favorites stay in this browser. Exports save a file to your device; no account is required.</p>
        <p>Not an official Minecraft service. Not approved by or associated with Mojang or Microsoft.</p>
      </footer>

      {/* Overlays / Modals */}
      <DetailModal
        detail={detailData}
        seedString={inspectedCandidate?.seedString || ''}
        snapshotId={inspectedCandidate?.snapshotId || selectedSnapshotId}
        worldId={inspectedCandidate?.worldId || ''}
        layoutId={inspectedCandidate?.layoutId || ''}
        isOpen={inspectedCandidate !== null}
        onClose={closeDetail}
        isLoading={isDetailLoading}
        error={detailError}
      />

      <CompareModal
        candidates={comparedCandidates}
        isOpen={isCompareOpen}
        onClose={() => setIsCompareOpen(false)}
        onRemove={removeCompared}
        onClearAll={clearCompared}
        onInspect={c => {
          setIsCompareOpen(false);
          inspectCandidate(c.seed, c.snapshot_id || selectedSnapshotId, c.world_id, c.layout_id);
        }}
      />

      <FavoritesDrawer
        favorites={favorites}
        isOpen={isFavoritesOpen}
        onClose={() => setIsFavoritesOpen(false)}
        onRemoveFavorite={removeFavorite}
        onClearFavorites={clearFavorites}
        onImportFavorites={importFavorites}
        onInspectFavorite={fav => {
          setIsFavoritesOpen(false);
          inspectCandidate(fav.seed, fav.snapshot_id, fav.world_id, fav.layout_id);
        }}
      />

      <QueryExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        queryPayload={currentQueryPayload}
        evidenceLabel={evidenceLabel}
        results={results}
        totalMatched={totalMatched}
      />

      <SeedRollModal
        isOpen={isRollModalOpen}
        onClose={() => setIsRollModalOpen(false)}
        candidates={results}
        onInspect={cand => {
          setIsRollModalOpen(false);
          inspectCandidate(cand.seed, cand.snapshot_id || selectedSnapshotId, cand.world_id, cand.layout_id);
        }}
        tier={tier}
        onUpgradeToPlus={() => handleSetTier('plus')}
      />
    </div>
  );
}
export default CatalogWorkspace;
