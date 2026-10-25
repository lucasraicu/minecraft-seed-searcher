import { StrictMode, useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { CatalogWorkspace } from './catalog/CatalogWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';

type PublicRoute = 'catalog' | 'unavailable';

function getRoute(hash: string): PublicRoute {
  if (!hash || hash === '#' || hash === '#catalog' || hash.startsWith('#catalog?')) {
    return 'catalog';
  }
  return 'unavailable';
}

export function PublicCatalogApp() {
  const [route, setRoute] = useState<PublicRoute>(() => getRoute(typeof window !== 'undefined' ? window.location.hash : ''));

  useEffect(() => {
    if (typeof window !== 'undefined' && (!window.location.hash || window.location.hash === '#')) {
      window.location.hash = '#catalog';
    }
    const onHashChange = () => {
      setRoute(getRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('popstate', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('popstate', onHashChange);
    };
  }, []);

  if (route === 'unavailable') {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-6 text-center select-none font-sans">
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900 p-8 space-y-4">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xl font-bold">
            !
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">Route Unavailable</h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            This page is unavailable. Open the catalog to browse saved seeds.
          </p>
          <div className="pt-2">
            <a
              href="#catalog"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-medium text-sm transition-colors"
            >
              Go to Public Catalog
            </a>
          </div>
        </div>
      </main>
    );
  }

  return <CatalogWorkspace />;
}

if (typeof document !== 'undefined') {
  const rootElement = document.getElementById('root');
  if (rootElement) {
    createRoot(rootElement).render(
      <StrictMode>
        <ErrorBoundary>
          <PublicCatalogApp />
        </ErrorBoundary>
      </StrictMode>,
    );
  }
}
