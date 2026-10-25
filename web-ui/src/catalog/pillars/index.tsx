import { useEffect, useRef, useState } from 'react';
import { requestJson } from '../../utils/network';
import { LaunchProductList } from '../LaunchProductList';
import { CategoryPresets } from '../CategoryPresets';
import { CATEGORY_PRESETS as IMPORTED_CATEGORY_PRESETS, RARE_RECORD_ADDITIONS as IMPORTED_RARE_ADDITIONS } from '../constants';
import type { CatalogCandidate, CatalogFavorite, CatalogPreset } from '../types';

export type PillarId = 'realm' | 'presets' | 'personalized' | 'rare';
export interface Product {
  id: string; pillar_id: PillarId; kind: string; label: string; category: string;
  criteria_summary: string; availability_status: string;
  missing_dependencies: string[]; evidence_needed: string[];
  scope?: Record<string, unknown>;
  ranking?: Record<string, unknown>;
}
export interface Registry { ok: boolean; revision: string; products: Product[]; evidence_label: string }
const PILLARS: [PillarId, string][] = [
  ['realm', 'Realm/Server Seeds'], ['presets', 'Presets'],
  ['personalized', 'Personalized Selection'], ['rare', 'Rare Seeds'],
];
const BUTTON = 'catalog-pillar px-4 py-3 text-sm font-medium transition-colors';

const CATEGORY_PRESETS: CatalogPreset[] = (typeof IMPORTED_CATEGORY_PRESETS !== 'undefined' && Array.isArray(IMPORTED_CATEGORY_PRESETS))
  ? IMPORTED_CATEGORY_PRESETS
  : [];

const RARE_RECORD_ADDITIONS: Product[] = (typeof IMPORTED_RARE_ADDITIONS !== 'undefined' && Array.isArray(IMPORTED_RARE_ADDITIONS))
  ? (IMPORTED_RARE_ADDITIONS as unknown as Product[])
  : [];

export function PillarNavigation({value, onChange}: {value: PillarId; onChange: (id: PillarId) => void}) {
  return <nav aria-label="Catalog pillars" className="catalog-pillars max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4 grid grid-cols-2 sm:flex gap-1">
    {PILLARS.map(([id, label]) => <button key={id} type="button" aria-current={id === value ? 'page' : undefined}
      onClick={() => onChange(id)} className={`${BUTTON} ${id === value ? 'catalog-pillar-current text-emerald-200' : 'text-slate-400 hover:text-slate-100'}`}>
      {label}</button>)}
  </nav>;
}

export function ProductPillar({
  pillarId,
  snapshotId,
  initialRegistry,
  initialSelected,
  comparedCandidates = [],
  favorites = [],
  onToggleCompare,
  onToggleFavorite,
  onInspect,
  onCustomizePreset,
}: {
  pillarId: PillarId;
  snapshotId: string;
  initialRegistry?: Registry;
  initialSelected?: string;
  comparedCandidates?: CatalogCandidate[];
  favorites?: CatalogFavorite[];
  onToggleCompare?: (candidate: CatalogCandidate) => void;
  onToggleFavorite?: (candidate: CatalogCandidate) => void;
  onInspect?: (candidate: CatalogCandidate) => void;
  onCustomizePreset?: (preset: CatalogPreset) => void;
}) {
  const [registry, setRegistry] = useState<Registry | null>(initialRegistry || null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(initialSelected || null);
  const inspector = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const closeCriteria = () => {setSelected(null); opener.current?.focus();};
  useEffect(() => {
    if (initialRegistry) return;
    const controller = new AbortController();
    setRegistry(null);setSelected(null);setError('');
    if (!snapshotId) { setError('Choose an available catalog snapshot.'); return () => controller.abort(); }
    requestJson<Registry>(`/api/catalog/products?snapshot_id=${encodeURIComponent(snapshotId)}`, {method: 'GET', timeoutMs: 12000, signal: controller.signal})
      .then(({data}) => {if (!controller.signal.aborted) {
        if (!data.ok || data.revision !== 'catalog-products-v2' || !Array.isArray(data.products) || data.products.some(p => !['predicted', 'gated'].includes(p.availability_status)))
          throw new Error('Catalog product definitions are unavailable.');
        setRegistry(data);
      }})
      .catch(e => {if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Catalog unavailable.');});
    return () => controller.abort();
  }, [initialRegistry,snapshotId]);
  useEffect(() => {if (!initialSelected) setSelected(null);}, [pillarId, initialSelected]);
  useEffect(() => {if (selected) inspector.current?.focus();}, [selected]);

  const rawProducts = registry?.products.filter(p => p.pillar_id === pillarId) || [];
  const rareAdditions = pillarId === 'rare'
    ? RARE_RECORD_ADDITIONS.filter(add => !rawProducts.some(p => p.id === add.id))
    : [];
  const products = [...rawProducts, ...rareAdditions];
  const chosen = products.find(p => p.id === selected);
  const categories = [...new Set(products.map(p => p.category))];

  return <main id="catalog-main" tabIndex={-1} className="catalog-main catalog-product-main max-w-7xl mx-auto w-full p-4 sm:p-6 space-y-6">
    <h2 className="text-xl font-semibold">{PILLARS.find(([id]) => id === pillarId)?.[1]}</h2>
    {pillarId === 'realm' && <p className="text-slate-400 max-w-prose leading-relaxed">Find saved worlds for shared survival play. Choose a 2048, 4096 or 8192-block Overworld board; each uses its own criteria and a fixed 1024-block Nether square. Open a board for its scoring details and saved results.</p>}
    {pillarId === 'presets' && <p className="text-slate-400 max-w-prose leading-relaxed">Sixteen fixed play-style presets. Open a card to inspect its exact criteria and browse saved results.</p>}
    {pillarId === 'rare' && <p className="text-slate-400 max-w-prose leading-relaxed">Seventeen record categories based on saved structure counts, proximity, clusters and biome witnesses. Rankings describe this catalog; these are not global Minecraft records.</p>}
    {pillarId === 'personalized' && <p className="text-slate-300">Personalized selection and criteria.</p>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {!registry && !error && <p role="status">Loading catalog definitions…</p>}

    {pillarId === 'presets' && CATEGORY_PRESETS.length > 0 && (
      <section className="catalog-preset-catalog pb-6 border-b border-slate-800">
        <CategoryPresets
          presets={CATEGORY_PRESETS}
          activePresetId={selected}
          onSelectPreset={p => {
            const match = products.find(prod => prod.id.includes(p.id) || p.id.includes(prod.id.replace('preset.v2.', '')));
            if (match) setSelected(match.id);
          }}
          onCustomize={onCustomizePreset}
        />
      </section>
    )}

    {categories.map(category => <section key={category} className="space-y-3">
      <h3 className="font-semibold text-emerald-300">{category}</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{products.filter(p => p.category === category).map(p =>
        <button key={p.id} type="button" aria-expanded={chosen?.id === p.id} onClick={e => {opener.current = e.currentTarget; setSelected(p.id);}}
          className="catalog-product-card text-left rounded-xl border border-slate-700 bg-slate-950 p-5 hover:border-emerald-500 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <span className="block font-semibold">{p.label}</span>
            {p.availability_status === 'predicted' && (
              <span className="text-xs font-medium text-slate-400">
                Saved
              </span>
            )}
            {p.availability_status !== 'predicted' && (
              <span className="text-xs font-medium text-amber-300">
                Gated
              </span>
            )}
          </div>
          <span className="block text-sm text-slate-400 leading-relaxed">{p.criteria_summary}</span>
          <span className={`block text-xs ${p.availability_status === 'predicted' ? 'text-emerald-300' : 'text-amber-300'}`}>
            {p.availability_status === 'predicted' ? 'Browse saved results' : 'Evidence pending · View criteria'}
          </span>
        </button>)}</div>
    </section>)}
    {chosen && <section ref={inspector} tabIndex={-1} aria-label={`${chosen.label} criteria`} onKeyDown={e => {if (e.key === 'Escape') {e.stopPropagation(); closeCriteria();}}}
      className="rounded-xl border border-emerald-700 p-5 bg-slate-950 space-y-3 outline-none focus:ring-2 focus:ring-emerald-500">
      <div className="flex justify-between gap-3"><h3 className="font-bold">{chosen.label}</h3>
        <button type="button" className="text-sm underline" onClick={closeCriteria}>Close criteria</button></div>
      <p>{chosen.criteria_summary}</p>
      {chosen.availability_status !== 'predicted' && <>
        <p className="text-amber-300">Matching results are unavailable until the required evidence is implemented.</p>
        <ul className="list-disc pl-5 text-sm text-slate-300">{chosen.evidence_needed?.map(e => <li key={e}>{e}</li>)}</ul>
        {chosen.missing_dependencies?.length > 0 && (
          <p className="text-xs text-slate-400">Pending: {chosen.missing_dependencies.join(', ').replaceAll('_', ' ')}</p>
        )}
      </>}
      {chosen.availability_status === 'predicted' && (
        <LaunchProductList
          key={chosen.id}
          product={chosen}
          snapshotId={snapshotId}
          comparedCandidates={comparedCandidates}
          favorites={favorites}
          onToggleCompare={onToggleCompare}
          onToggleFavorite={onToggleFavorite}
          onInspect={onInspect}
        />
      )}
    </section>}
  </main>;
}
