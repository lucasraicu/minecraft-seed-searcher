import { useEffect, useRef, useState } from 'react';
import { useDialogFocus } from './useDialogFocus';

type ActionId = 'realm' | 'presets' | 'personalized' | 'rare' | 'favorites' | 'compare' | 'export';
const ACTIONS: { id: ActionId; label: string; description: string }[] = [
  { id: 'realm', label: 'Realm/Server Seeds', description: 'Browse saved worlds for shared survival.' },
  { id: 'presets', label: 'Presets', description: 'Explore fixed play-style selections.' },
  { id: 'personalized', label: 'Personalized Selection', description: 'Choose structures, biomes and world size.' },
  { id: 'rare', label: 'Rare Seeds', description: 'Browse record categories in this catalog.' },
  { id: 'favorites', label: 'Favorites', description: 'Open seeds saved on this device.' },
  { id: 'compare', label: 'Compare', description: 'Review your selected seeds side by side.' },
  { id: 'export', label: 'Export', description: 'Export your catalog selection and results.' },
];

export function QuickActions({ onSelect }: { onSelect: (id: ActionId) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const matching = ACTIONS.filter(action => `${action.label} ${action.description}`.toLowerCase().includes(query.trim().toLowerCase()));
  const show = () => { setQuery(''); setOpen(true); };
  const choose = (id: ActionId) => { setOpen(false); onSelect(id); };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      if (document.querySelector('[role="dialog"]')) return;
      if (event.target instanceof Element && (event.target.closest('input,textarea,select') || (event.target instanceof HTMLElement && event.target.isContentEditable))) return;
      event.preventDefault(); setQuery(''); setOpen(true);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  useDialogFocus(open);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  return <>
    <button type="button" className="catalog-action-trigger" aria-label="Open quick actions" aria-keyshortcuts="Control+k Meta+k" title="Quick actions (Ctrl or Cmd + K)" aria-haspopup="dialog" onClick={show}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
      <span>Actions</span><kbd aria-hidden="true">K</kbd>
    </button>
    {open && <div role="dialog" aria-modal="true" aria-labelledby="catalog-actions-title" className="catalog-actions-overlay" onClick={() => setOpen(false)}
      onKeyDown={event => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); setOpen(false); } }}>
      <div className="catalog-actions-dialog" onClick={event => event.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h2 id="catalog-actions-title" className="text-lg font-semibold">Quick actions</h2>
          <button type="button" className="catalog-icon-button" aria-label="Close quick actions" onClick={() => setOpen(false)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6"/></svg></button>
        </div>
        <label htmlFor="catalog-action-search" className="sr-only">Search catalog actions</label>
        <input ref={input} id="catalog-action-search" type="search" autoComplete="off" placeholder="Find an action…" value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'ArrowDown' && matching.length) { event.preventDefault(); results.current?.querySelector('button')?.focus(); }
            if (event.key === 'Enter' && matching.length) { event.preventDefault(); choose(matching[0].id); }
          }} />
        <p className="sr-only" role="status">{matching.length} matching actions</p>
        <div ref={results} className="catalog-action-results" onKeyDown={event => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          const buttons = Array.from(results.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          if (index < 0) return;
          event.preventDefault();
          if (event.key === 'ArrowUp' && index === 0) input.current?.focus();
          else buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
        }}>
          {matching.map(action => <button type="button" key={action.id} onClick={() => choose(action.id)}><span className="font-medium">{action.label}</span><span className="block text-sm text-slate-400">{action.description}</span></button>)}
          {!matching.length && <p className="py-6 text-sm text-slate-400">No matching actions. Try a pillar name, favorites, compare or export.</p>}
        </div>
        <p className="catalog-action-help text-xs text-slate-400">Arrow keys to navigate &middot; Enter to open &middot; Escape to close</p>
      </div>
    </div>}
  </>;
}
