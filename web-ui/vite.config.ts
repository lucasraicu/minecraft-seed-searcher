import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

export type BuildMode = 'local' | 'public';

export function resolveMode(mode: string | undefined, command: 'serve' | 'build'): BuildMode {
  if (command === 'serve') {
    if (!mode || mode === 'development' || mode === 'workspace') return 'local';
    if (mode === 'public') return 'public';
    throw new Error(`Unknown dev mode "${mode}". Supported Vite modes are "workspace" or "public".`);
  }
  if (command === 'build') {
    if (!mode || mode === 'production' || mode === 'public') return 'public';
    if (mode === 'workspace') return 'local';
    throw new Error(`Unknown build mode "${mode}". Supported Vite modes are "workspace" or "public".`);
  }
  throw new Error(`Unknown command "${command}".`);
}

export function htmlEntryPlugin(resolvedMode: BuildMode): Plugin {
  return {
    name: 'catalog-entry-selector',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (resolvedMode === 'public') {
          return html.replace('/src/main.tsx', '/src/main.public.tsx');
        }
        return html;
      },
    },
  };
}

export function modeArtifactPlugin(resolvedMode: BuildMode, outDir: string): Plugin {
  return {
    name: 'catalog-mode-artifact',
    generateBundle(_options, bundle) {
      const chunkNames = Object.keys(bundle);
      const artifact = {
        mode: resolvedMode,
        entry: resolvedMode === 'public' ? 'src/main.public.tsx' : 'src/main.tsx',
        outDir,
        timestamp: new Date().toISOString(),
        chunks: chunkNames,
      };
      const source = JSON.stringify(artifact, null, 2);
      this.emitFile({
        type: 'asset',
        fileName: 'mode-artifact.json',
        source,
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => {
  const resolvedMode = resolveMode(mode, command);
  const outDir = resolvedMode === 'public' ? 'dist-public' : 'dist-local';

  return {
    plugins: [
      react(),
      tailwindcss(),
      htmlEntryPlugin(resolvedMode),
      modeArtifactPlugin(resolvedMode, outDir),
    ],
    build: {
      outDir,
      emptyOutDir: true,
    },
    server: {
      port: 5173,
      host: '127.0.0.1',
      strictPort: true,
      proxy: {
        '/api/catalog': {
          target: process.env.SEED_SEARCH_CATALOG_PROXY || 'http://127.0.0.1:3001',
          changeOrigin: true,
        },
        ...(resolvedMode === 'local' ? {
          '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true },
        } : {}),
      },
    },
  };
});
