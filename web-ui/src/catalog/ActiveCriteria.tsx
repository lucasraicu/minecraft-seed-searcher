import { featureLabel } from './constants';
import type { FilterRow } from './types';

/** An editable view of the actual draft; it never submits a catalog query. */
export function ActiveCriteria({ rows, onRemove }: { rows: FilterRow[]; onRemove: (id: string) => void }) {
  if (!rows.length) return null;
  return <div className="catalog-active-criteria">
    <p className="catalog-label" role="status">{rows.length} active {rows.length === 1 ? 'rule' : 'rules'}</p>
    <details open={rows.length <= 3 ? true : undefined} className="catalog-rule-details">
    <summary hidden={rows.length <= 3}>Review and edit all {rows.length} rules</summary>
    <ul className="catalog-rule-list">
      {rows.map((row, index) => {
        const label = row.kind === 'structure_count' ? `${featureLabel(row.feature)} ≥ ${row.at_least}` : row.any_of.map(featureLabel).join(' or ');
        return <li key={row.id}>
          <span className="min-w-0"><span className="block font-medium break-words">{label}</span><span className="text-xs text-slate-400">{row.rule === 'required' ? 'Required' : 'Preferred'} &middot; {row.scope.kind === 'near_base' ? `within ${row.scope.radius}m` : 'inside border'}</span></span>
          <button type="button" aria-label={`Remove rule ${index + 1}: ${label}`} className="catalog-icon-button" onClick={event => {
            const buttons = Array.from(event.currentTarget.closest('ul')?.querySelectorAll<HTMLButtonElement>('button') ?? []);
            (buttons[index + 1] || buttons[index - 1] || document.getElementById('catalog-query-submit'))?.focus();
            onRemove(row.id);
          }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6"/></svg></button>
        </li>;
      })}
    </ul>
    </details>
    <p className="text-xs text-slate-400">Changes apply when you choose Find matching seeds.</p>
  </div>;
}
