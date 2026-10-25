import type { CatalogPreset } from './types';

interface CategoryPresetsProps {
  presets: CatalogPreset[];
  activePresetId: string | null;
  onSelectPreset: (preset: CatalogPreset) => void;
  onCustomize?: (preset: CatalogPreset) => void;
}

export function CategoryPresets({
  presets,
  activePresetId,
  onSelectPreset,
  onCustomize,
}: CategoryPresetsProps) {
  const highPriority = presets.filter(p => p.priority !== 'low' && p.priority !== 'optional');
  const lowerPriority = presets.filter(p => p.priority === 'low' || p.priority === 'optional');

  const renderCard = (p: CatalogPreset) => {
    const isActive = activePresetId === p.id;
    return (
      <div
        key={p.id}
        className={`catalog-preset flex flex-col justify-between p-3.5 rounded-xl border text-left transition-colors ${
          isActive
            ? 'bg-emerald-950/70 border-emerald-500 text-emerald-200'
            : 'bg-slate-950 border-slate-800 hover:border-slate-700 text-slate-300'
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectPreset(p)}
          aria-pressed={isActive}
          className="text-left w-full space-y-1.5 focus:outline-none"
        >
          <div className="flex items-center justify-between w-full gap-2">
            <span className="font-semibold text-sm text-slate-100">{p.label}</span>
            {isActive ? (
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"></span>
            ) : p.priority === 'optional' ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">Optional</span>
            ) : p.priority === 'low' ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-800">Specialized</span>
            ) : null}
          </div>
          {p.description && (
            <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
              {p.description}
            </p>
          )}
          {p.disclaimer && (
            <p className="text-[11px] text-amber-300/90 italic leading-snug">
              {p.disclaimer}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400 pt-1">
            <span className="font-mono text-emerald-400">{p.rows.length} {p.rows.length === 1 ? 'rule' : 'rules'}</span>
            <span>&bull;</span>
            <span className="capitalize">{p.fallback_profile.replaceAll('_', ' ')}</span>
          </div>
        </button>
        {onCustomize && (
          <div className="pt-2 mt-2 border-t border-slate-800/80 flex justify-end">
            <button
              type="button"
              onClick={() => onCustomize(p)}
              className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 transition-colors"
            >
              Customize in Personalized Selection &rarr;
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="catalog-label text-base font-semibold text-slate-100">Play-Style Presets</h3>
          <p className="text-xs text-slate-400 mt-0.5">Pre-configured criteria templates for common survival and exploration play styles.</p>
        </div>
        <span className="text-xs text-slate-400">{presets.length} presets</span>
      </div>

      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {highPriority.map(renderCard)}
        </div>

        {lowerPriority.length > 0 && (
          <div className="pt-2 space-y-2">
            <div className="text-xs font-medium text-slate-400 flex items-center gap-2">
              <span>Specialized &amp; Secondary Starts</span>
              <span className="h-px bg-slate-800 flex-1"></span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {lowerPriority.map(renderCard)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
