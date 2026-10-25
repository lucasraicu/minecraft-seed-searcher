const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const webDir = path.join(__dirname, '../web-ui');
const webRequire = createRequire(path.join(webDir, 'package.json'));
const ts = webRequire('typescript');
const React = webRequire('react');
const { renderToStaticMarkup } = webRequire('react-dom/server');

// =========================================================================
// PART 1: Import Graph Separation & Static Source Contracts
// =========================================================================

console.log('--- Testing Part 1: Import Graph Separation & Static Contracts ---');

// 1.1 Trace import graph starting from main.public.tsx
const visitedFiles = new Set();
const FORBIDDEN_PUBLIC_DEPENDENCIES = [
  'src/App.tsx',
  'src/catalog/PublicHarvestStatus.tsx',
  'src/utils/network_operator.ts',
  'src/components/MapCanvas.tsx',
  'src/components/CandidateFeed.tsx',
  'src/components/TelemetryBar.tsx',
  'src/components/FilterSidebar.tsx',
  'src/components/SeedDetailModal.tsx',
  'src/components/FunnelModal.tsx',
  'src/utils/sweep.ts',
];

function resolveImportPath(fromFile, importSpecifier) {
  if (!importSpecifier.startsWith('.')) return null; // third-party / external
  const dir = path.dirname(fromFile);
  const extensions = ['.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts'];
  const base = path.resolve(dir, importSpecifier);
  for (const ext of ['', ...extensions]) {
    const candidate = base + ext;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function extractImports(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const importRegex = /(?:import|export)\s+(?:[\w*\s{},]*\s+from\s+)?['"]([^'"]+)['"]/g;
  const matches = [];
  let m;
  while ((m = importRegex.exec(content)) !== null) {
    matches.push(m[1]);
  }
  // also check dynamic import()
  const dynRegex = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((m = dynRegex.exec(content)) !== null) {
    matches.push(m[1]);
  }
  return matches;
}

function walkGraph(currentFile) {
  if (visitedFiles.has(currentFile)) return;
  visitedFiles.add(currentFile);

  const rel = path.relative(webDir, currentFile);
  for (const forbidden of FORBIDDEN_PUBLIC_DEPENDENCIES) {
    assert.ok(
      !rel.endsWith(forbidden),
      `Public graph violation: "${rel}" reached forbidden personal file "${forbidden}"`
    );
  }

  const imports = extractImports(currentFile);
  for (const specifier of imports) {
    const resolved = resolveImportPath(currentFile, specifier);
    if (resolved && resolved.startsWith(webDir)) {
      walkGraph(resolved);
    }
  }
}

const publicEntry = path.join(webDir, 'src/main.public.tsx');
assert.ok(fs.existsSync(publicEntry), 'main.public.tsx must exist');

// Verify main.public.tsx itself does not import App, PublicHarvestStatus, or network_operator
const directImports = extractImports(publicEntry);
assert.ok(!directImports.some(i => i.includes('App')), 'main.public.tsx must never import App');
assert.ok(!directImports.some(i => i.includes('PublicHarvestStatus')), 'main.public.tsx must never import PublicHarvestStatus');
assert.ok(!directImports.some(i => i.includes('network_operator')), 'main.public.tsx must never import network_operator');

walkGraph(publicEntry);
assert.ok(visitedFiles.size > 2, `Expected multiple files in public graph, visited: ${visitedFiles.size}`);
console.log(`✓ Public entry import graph verified clean: ${visitedFiles.size} files reachable, 0 forbidden dependencies.`);

// 1.2 Verify network.ts does not export resolvePublicCatalogRoot
const networkTs = fs.readFileSync(path.join(webDir, 'src/utils/network.ts'), 'utf8');
assert.ok(
  !networkTs.includes('resolvePublicCatalogRoot'),
  'web-ui/src/utils/network.ts must NOT contain resolvePublicCatalogRoot'
);
console.log('✓ network.ts verified free of resolvePublicCatalogRoot.');

// 1.3 Verify network_operator.ts exists and exports resolvePublicCatalogRoot
const networkOperatorTs = fs.readFileSync(path.join(webDir, 'src/utils/network_operator.ts'), 'utf8');
assert.ok(
  networkOperatorTs.includes('export async function resolvePublicCatalogRoot'),
  'web-ui/src/utils/network_operator.ts must export resolvePublicCatalogRoot'
);
console.log('✓ network_operator.ts verified.');

// 1.4 Verify api.ts does not export fetchCatalogStatus
const apiTs = fs.readFileSync(path.join(webDir, 'src/catalog/api.ts'), 'utf8');
assert.ok(
  !apiTs.includes('fetchCatalogStatus'),
  'web-ui/src/catalog/api.ts must NOT contain fetchCatalogStatus'
);
console.log('✓ api.ts verified free of fetchCatalogStatus.');

// 1.5 Verify App.tsx contracts
const appTsx = fs.readFileSync(path.join(webDir, 'src/App.tsx'), 'utf8');
assert.ok(
  appTsx.includes("from './utils/network_operator'"),
  'App.tsx must import resolvePublicCatalogRoot from network_operator'
);
assert.ok(
  appTsx.includes('PublicHarvestStatus'),
  'App.tsx must mount PublicHarvestStatus in local app'
);
assert.ok(
  appTsx.includes('Personal Search') && appTsx.includes('Public Catalog'),
  'App.tsx nav must have Personal Search and Public Catalog labels'
);
console.log('✓ App.tsx verified: local operator mounted, nav labels updated.');

// 1.6 Verify vite.config.ts modes & artifacts
function transpileModule(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  return ts.transpileModule(content, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    }
  }).outputText;
}

const viteConfigCode = transpileModule(path.join(webDir, 'vite.config.ts'));
const viteMod = { exports: {} };
vm.runInNewContext(viteConfigCode, {
  module: viteMod,
  exports: viteMod.exports,
  require: (id) => {
    if (id === '@vitejs/plugin-react' || id === '@tailwindcss/vite') {
      return () => ({ name: id });
    }
    if (id === 'vite') {
      return { defineConfig: (fn) => fn };
    }
    return require(id);
  },
  process,
});

const { resolveMode, htmlEntryPlugin, modeArtifactPlugin } = viteMod.exports;
assert.equal(resolveMode(undefined, 'serve'), 'local', 'dev mode default must be local');
assert.equal(resolveMode('development', 'serve'), 'local', 'development must resolve to local');
assert.equal(resolveMode('workspace', 'serve'), 'local');
assert.equal(resolveMode('public', 'serve'), 'public');
assert.throws(() => resolveMode('unknown', 'serve'), /Unknown dev mode/, 'reject unknown dev mode');

assert.equal(resolveMode(undefined, 'build'), 'public', 'build mode default must be public');
assert.equal(resolveMode('production', 'build'), 'public', 'production must resolve to public');
assert.equal(resolveMode('public', 'build'), 'public');
assert.equal(resolveMode('workspace', 'build'), 'local');
assert.throws(() => resolveMode('unknown', 'build'), /Unknown build mode/, 'reject unknown build mode');

const publicConfig = viteMod.exports.default({mode:'public',command:'serve'});
assert.deepEqual(Object.keys(publicConfig.server.proxy), ['/api/catalog']);
assert.ok(viteMod.exports.default({mode:'workspace',command:'serve'}).server.proxy['/api']);

// Test htmlEntryPlugin
const publicPlugin = htmlEntryPlugin('public');
const transformedHtml = publicPlugin.transformIndexHtml.handler('<script type="module" src="/src/main.tsx"></script>');
assert.ok(transformedHtml.includes('/src/main.public.tsx'), 'public htmlEntryPlugin must rewrite entry to /src/main.public.tsx');

const localPlugin = htmlEntryPlugin('local');
const unchangedHtml = localPlugin.transformIndexHtml.handler('<script type="module" src="/src/main.tsx"></script>');
assert.ok(unchangedHtml.includes('/src/main.tsx'), 'local htmlEntryPlugin must keep /src/main.tsx');

// Test package.json scripts
const pkg = JSON.parse(fs.readFileSync(path.join(webDir, 'package.json'), 'utf8'));
assert.equal(pkg.scripts['build:public'], 'tsc -b && vite build --mode public');
assert.equal(pkg.scripts['build:local'], 'tsc -b && vite build --mode workspace');
console.log('✓ vite.config.ts and package.json scripts verified.');

// 1.7 Verify verify_chunks.cjs works
const { verifyChunks, FORBIDDEN_PUBLIC_PATTERNS } = require(path.join(webDir, 'scripts/verify_chunks.cjs'));
assert.ok(FORBIDDEN_PUBLIC_PATTERNS.length >= 10, 'Must have extensive forbidden patterns');

// Test verifyChunks logic using in-memory fs overrides or verification
const origExists = fs.existsSync;
const origRead = fs.readFileSync;
const origReaddir = fs.readdirSync;

try {
  // Test clean public chunks
  const mockFiles = {
    '/mock-dist-public/mode-artifact.json': JSON.stringify({ mode: 'public' }),
    '/mock-dist-public/clean-chunk.js': 'console.log("public catalog bundle");',
  };

  fs.existsSync = (p) => p in mockFiles || p === '/mock-dist-public';
  fs.readFileSync = (p) => mockFiles[p] || '';
  fs.readdirSync = (p, opts) => {
    if (opts && opts.withFileTypes) {
      return [{ name: 'clean-chunk.js', isDirectory: () => false, isFile: () => true }];
    }
    return ['clean-chunk.js'];
  };

  const cleanRes = verifyChunks('/mock-dist-public', 'public');
  assert.equal(cleanRes.success, true);
  assert.equal(cleanRes.chunksInspected, 1);

  // Test dirty public chunks with forbidden operator token
  mockFiles['/mock-dist-public/dirty-chunk.js'] = 'const p = "/api/catalog/automation-status";';
  fs.readdirSync = (p, opts) => {
    return [
      { name: 'clean-chunk.js', isDirectory: () => false, isFile: () => true },
      { name: 'dirty-chunk.js', isDirectory: () => false, isFile: () => true },
    ];
  };

  assert.throws(() => verifyChunks('/mock-dist-public', 'public'), /contains forbidden personal\/operator tokens/);
} finally {
  fs.existsSync = origExists;
  fs.readFileSync = origRead;
  fs.readdirSync = origReaddir;
}

console.log('✓ verify_chunks script verified with mock in-memory chunks.');

// =========================================================================
// PART 2: Actual Bootstrap & Hook Harness
// =========================================================================

console.log('--- Testing Part 2: Actual Bootstrap & Hook Contracts ---');

function createHarness(hookCode, mockApi, initialHash = '#catalog') {
  let stateArray = [];
  let stateIndex = 0;
  let effectArray = [];
  let effectIndex = 0;
  let refArray = [];
  let refIndex = 0;

  const mockListeners = {};
  const mockWindow = {
    location: {
      hash: initialHash,
      get href() { return 'http://localhost/' + mockWindow.location.hash; },
      set href(v) { mockWindow.location.hash = v; }
    },
    history: {
      pushState(state, title, url) {
        mockWindow.location.hash = url;
        if (mockListeners['popstate']) mockListeners['popstate'].forEach(fn => fn());
      }
    },
    addEventListener(event, fn) {
      if (!mockListeners[event]) mockListeners[event] = [];
      mockListeners[event].push(fn);
    },
    removeEventListener(event, fn) {
      if (!mockListeners[event]) return;
      mockListeners[event] = mockListeners[event].filter(f => f !== fn);
    },
    trigger(event) {
      if (mockListeners[event]) mockListeners[event].forEach(fn => fn());
    }
  };

  const mockLocalStorage = {
    getItem() { return '[]'; },
    setItem() {}
  };

  const reactMock = {
    useState(initial) {
      const idx = stateIndex++;
      if (idx >= stateArray.length) {
        stateArray[idx] = typeof initial === 'function' ? initial() : initial;
      }
      const setState = (next) => {
        stateArray[idx] = typeof next === 'function' ? next(stateArray[idx]) : next;
      };
      return [stateArray[idx], setState];
    },
    useEffect(fn, deps) {
      const idx = effectIndex++;
      const prev = effectArray[idx];
      let hasChanged = true;
      if (prev && prev.deps && deps) {
        hasChanged = deps.some((d, i) => !Object.is(d, prev.deps[i]));
      }
      effectArray[idx] = { fn, deps, hasChanged, cleanup: prev?.cleanup };
    },
    useRef(initial) {
      const idx = refIndex++;
      if (idx >= refArray.length) {
        refArray[idx] = { current: initial };
      }
      return refArray[idx];
    },
    useCallback(fn) {
      return fn;
    },
    useMemo(fn) {
      return fn();
    }
  };

  const validationCode = transpileModule(path.join(webDir, 'src/catalog/validation.ts'));
  const validationMod = { exports: {} };
  vm.runInNewContext(validationCode, { module: validationMod, exports: validationMod.exports });

  const constantsCode = transpileModule(path.join(webDir, 'src/catalog/constants.ts'));
  const constantsMod = { exports: {} };
  vm.runInNewContext(constantsCode, { module: constantsMod, exports: constantsMod.exports });

  const hookMod = { exports: {} };
  const sandbox = {
    module: hookMod,
    exports: hookMod.exports,
    require: (id) => {
      if (id === 'react') return reactMock;
      if (id.endsWith('/api') || id === './api') return mockApi;
      if (id.endsWith('/validation') || id === './validation') return validationMod.exports;
      if (id.endsWith('/constants') || id === './constants') return constantsMod.exports;
      if (id.endsWith('/types') || id === './types') return {};
      return {};
    },
    window: mockWindow,
    history: mockWindow.history,
    localStorage: mockLocalStorage,
    queueMicrotask: (fn) => queueMicrotask(fn),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    AbortController: globalThis.AbortController,
    URLSearchParams: globalThis.URLSearchParams,
    console,
  };

  vm.runInNewContext(hookCode, sandbox);
  const useCatalogState = hookMod.exports.useCatalogState;

  let currentResult = null;
  function render() {
    stateIndex = 0;
    effectIndex = 0;
    refIndex = 0;
    currentResult = useCatalogState();
    return currentResult;
  }

  async function flushEffects() {
    for (let i = 0; i < effectArray.length; i++) {
      const effect = effectArray[i];
      if (effect && effect.hasChanged) {
        if (typeof effect.cleanup === 'function') effect.cleanup();
        effect.cleanup = effect.fn();
        effect.hasChanged = false;
      }
    }
  }

  async function step() {
    render();
    await flushEffects();
    // Allow Promise.allSettled and microtasks to complete
    await new Promise(r => setTimeout(r, 10));
    return render();
  }

  return {
    render,
    step,
    mockWindow,
    getResult: () => currentResult,
  };
}

const hookSource = transpileModule(path.join(webDir, 'src/catalog/useCatalogState.ts'));

async function testHarnessScenarios() {
  // Scenario 2.1: Valid Current Snapshot v3 Bootstrap
  {
    const mockApi = {
      fetchCatalogCapabilities: async () => ({
        ok: true,
        current_snapshot_id: 'snap-v3-active',
        border_sides: [2048, 4096, 8192],
        anchor_modes: ['recommended', 'origin'],
      }),
      fetchCatalogSnapshots: async () => ({
        ok: true,
        snapshots: [
          {
            snapshot_id: 'snap-v3-active',
            revision: 'catalog-snapshot-v3',
            worlds: 100,
            layouts: 200,
            header: { game_build_id: '1.21.0', world_settings_id: 'default' },
            anchor_modes: ['recommended', 'origin'],
          }
        ],
      }),
      postCatalogQuery: async () => ({ ok: true, snapshot_id: 'snap-v3-active', results: [], matched_worlds: 0, next_cursor: null }),
      fetchCatalogDetail: async () => ({ ok: true }),
    };

    const harness = createHarness(hookSource, mockApi, '#catalog');
    const result = await harness.step();

    assert.equal(result.isInitializing, false, 'isInitializing should be false');
    assert.equal(result.initError, null, 'initError should be null');
    assert.equal(result.selectedSnapshotId, 'snap-v3-active', 'selectedSnapshotId should be current_snapshot_id');
    assert.equal(result.isV3Snapshot, true, 'isV3Snapshot should be true');
    assert.equal(result.currentQueryPayload.request_revision, 'catalog-query-v3');
    assert.equal(result.currentQueryPayload.evidence_policy, 'predicted_observations_v3');
    console.log('✓ Scenario 2.1 Passed: Valid current v3 snapshot bootstrapped.');
  }

  // Scenario 2.2: Strict Failure on Missing current_snapshot_id (NO fallback to legacy snapshot_id)
  {
    const mockApi = {
      fetchCatalogCapabilities: async () => ({
        ok: true,
        snapshot_id: 'legacy-id-only', // Missing current_snapshot_id
      }),
      fetchCatalogSnapshots: async () => ({
        ok: true,
        snapshots: [
          {
            snapshot_id: 'legacy-id-only',
            revision: 'catalog-snapshot-v3',
            worlds: 100,
            layouts: 200,
            header: { game_build_id: '1.21.0', world_settings_id: 'default' }
          }
        ],
      }),
    };

    const harness = createHarness(hookSource, mockApi, '#catalog');
    const result = await harness.step();

    assert.equal(result.isInitializing, false);
    assert.ok(result.initError && result.initError.includes('missing required current_snapshot_id'),
      `Should fail on missing current_snapshot_id, got: ${result.initError}`);
    assert.equal(result.selectedSnapshotId, '', 'Must not fall back to legacy snapshot_id');
    console.log('✓ Scenario 2.2 Passed: Strict missing current_snapshot_id failure without fallback.');
  }

  // Scenario 2.3: Strict Failure on Missing Saved Metadata
  {
    const mockApi = {
      fetchCatalogCapabilities: async () => ({
        ok: true,
        current_snapshot_id: 'snap-unlisted',
      }),
      fetchCatalogSnapshots: async () => ({
        ok: true,
        snapshots: [
          {
            snapshot_id: 'snap-other',
            revision: 'catalog-snapshot-v3',
            worlds: 100,
            layouts: 200,
            header: { game_build_id: '1.21.0', world_settings_id: 'default' }
          }
        ],
      }),
    };

    const harness = createHarness(hookSource, mockApi, '#catalog');
    const result = await harness.step();

    assert.equal(result.isInitializing, false);
    assert.ok(result.initError && result.initError.includes('not found in saved snapshots metadata'),
      `Should fail when current_snapshot_id is not in snapshots, got: ${result.initError}`);
    console.log('✓ Scenario 2.3 Passed: Strict missing saved metadata failure.');
  }

  // Scenario 2.4: Unsupported Older Format (e.g. catalog-snapshot-v2)
  {
    const mockApi = {
      fetchCatalogCapabilities: async () => ({
        ok: true,
        current_snapshot_id: 'snap-v2-historical',
      }),
      fetchCatalogSnapshots: async () => ({
        ok: true,
        snapshots: [
          {
            snapshot_id: 'snap-v2-historical',
            revision: 'catalog-snapshot-v2', // Older unsupported revision
            worlds: 50,
            layouts: 100,
            header: { game_build_id: '1.20.0', world_settings_id: 'default' }
          }
        ],
      }),
    };

    const harness = createHarness(hookSource, mockApi, '#catalog');
    const result = await harness.step();

    assert.equal(result.isInitializing, false);
    assert.ok(result.initError && result.initError.includes('Only catalog-snapshot-v3 is supported'),
      `Should reject non-v3 snapshot, got: ${result.initError}`);
    console.log('✓ Scenario 2.4 Passed: Strict rejection of unsupported older format (v2).');
  }

  // Scenario 2.5: Explicit Pinned v3 Snapshot via Hash
  {
    const mockApi = {
      fetchCatalogCapabilities: async () => ({
        ok: true,
        current_snapshot_id: 'snap-v3-default',
      }),
      fetchCatalogSnapshots: async () => ({
        ok: true,
        snapshots: [
          {
            snapshot_id: 'snap-v3-default',
            revision: 'catalog-snapshot-v3',
            worlds: 10,
            layouts: 10,
            header: { game_build_id: '1', world_settings_id: '1' }
          },
          {
            snapshot_id: 'snap-v3-pinned',
            revision: 'catalog-snapshot-v3',
            worlds: 20,
            layouts: 20,
            header: { game_build_id: '2', world_settings_id: '2' },
            anchor_modes: ['recommended', 'origin']
          }
        ],
      }),
      fetchCatalogDetail: async (sid, wid, lid) => ({
        ok: true,
        snapshot_id: sid,
        world_id: wid,
        layout: { layout_id: lid, border_side: 2048, anchor: [0, 0] },
        structures: {},
        biome_witnesses: [],
        coverage: {},
        evidence_label: 'Mock detail',
      }),
    };

    const harness = createHarness(
      hookSource,
      mockApi,
      '#catalog?snapshot=snap-v3-pinned&world=w1&layout=l1'
    );
    const result = await harness.step();

    assert.equal(result.isInitializing, false);
    assert.equal(result.initError, null);
    assert.equal(result.selectedSnapshotId, 'snap-v3-pinned', 'Should pin requested snapshot');
    assert.equal(result.isV3Snapshot, true);
    console.log('✓ Scenario 2.5 Passed: Explicit pinned v3 snapshot via hash.');
  }

  // Scenario 2.6: Explicit Pinned Older Snapshot fails strictly
  {
    const mockApi = {
      fetchCatalogCapabilities: async () => ({
        ok: true,
        current_snapshot_id: 'snap-v3-default',
      }),
      fetchCatalogSnapshots: async () => ({
        ok: true,
        snapshots: [
          {
            snapshot_id: 'snap-v3-default',
            revision: 'catalog-snapshot-v3',
            worlds: 10,
            layouts: 10,
            header: { game_build_id: '1', world_settings_id: '1' }
          },
          {
            snapshot_id: 'snap-v1-legacy',
            revision: 'catalog-snapshot-v1',
            worlds: 20,
            layouts: 20,
            header: {}
          }
        ],
      }),
    };

    const harness = createHarness(
      hookSource,
      mockApi,
      '#catalog?snapshot=snap-v1-legacy&world=w1&layout=l1'
    );
    const result = await harness.step();

    assert.equal(result.isInitializing, false);
    assert.ok(result.initError && result.initError.includes('Only catalog-snapshot-v3 is supported'),
      `Should reject pinned non-v3 snapshot, got: ${result.initError}`);
    console.log('✓ Scenario 2.6 Passed: Explicit pinned older snapshot fails strictly.');
  }

  // Scenario 2.7: Unsupported anchor mode fails clearly instead of silent substitution
  {
    const mockApi = {
      fetchCatalogCapabilities: async () => ({
        ok: true,
        current_snapshot_id: 'snap-v3-anchor',
        anchor_modes: ['recommended'],
      }),
      fetchCatalogSnapshots: async () => ({
        ok: true,
        snapshots: [
          {
            snapshot_id: 'snap-v3-anchor',
            revision: 'catalog-snapshot-v3',
            worlds: 10,
            layouts: 10,
            header: { game_build_id: '1', world_settings_id: '1' },
            anchor_modes: ['recommended'],
          }
        ],
      }),
    };

    const harness = createHarness(hookSource, mockApi, '#catalog');
    let state = await harness.step();
    state.setAnchorMode('world_spawn_observed');
    state = harness.render();
    assert.equal(state.anchorMode, 'world_spawn_observed', 'Anchor mode must not silently change to recommended');

    await state.runQuery();
    state = harness.render();
    assert.ok(state.queryError && state.queryError.includes('not supported'),
      `Query must fail when unsupported anchor mode requested, got: ${state.queryError}`);
    console.log('✓ Scenario 2.7 Passed: Unsupported anchor mode fails clearly without silent substitution.');
  }
  // Navigation recovery, pinned close and stale metadata responses.
  {
    let rejectObsolete;
    const calls=[];
    const api={
      fetchCatalogCapabilities:async(_,sid)=>({ok:true,current_snapshot_id:sid?undefined:'current',snapshot_id:sid||'current',registry_v3:{features:[]}}),
      fetchCatalogSnapshots:async(_,sid)=>{
        calls.push(sid);
        if(sid==='bad')throw Error('Snapshot unavailable');
        if(sid==='slow')return new Promise((_,reject)=>{rejectObsolete=reject;});
        return {ok:true,snapshots:[{snapshot_id:sid,revision:'catalog-snapshot-v3',header:{game_build_id:'saved',world_settings_id:'default'},anchor_modes:['recommended']}]};
      },
    };
    const h=createHarness(hookSource,api,'#catalog?snapshot=bad');
    let state=await h.step();assert.match(state.initError,/unavailable/);
    h.mockWindow.location.hash='#catalog';h.mockWindow.trigger('hashchange');
    state=await h.step();assert.equal(state.initError,null);assert.equal(state.selectedSnapshotId,'current');
    h.mockWindow.location.hash='#catalog?snapshot=historical';h.mockWindow.trigger('hashchange');
    state=await h.step();assert.equal(state.selectedSnapshotId,'historical');
    state.closeDetail();assert.equal(h.mockWindow.location.hash,'#catalog?snapshot=historical');
    h.mockWindow.location.hash='#catalog';h.mockWindow.trigger('hashchange');
    state=await h.step();assert.equal(state.selectedSnapshotId,'current');
    h.mockWindow.location.hash='#catalog?snapshot=slow';h.mockWindow.trigger('hashchange');
    h.mockWindow.location.hash='#catalog';h.mockWindow.trigger('hashchange');
    state=await h.step();rejectObsolete(Error('Obsolete failure'));
    state=await h.step();assert.equal(state.initError,null);assert.equal(state.selectedSnapshotId,'current');
    assert.ok(calls.every(Boolean),'Every metadata request must be explicitly scoped');
    console.log('✓ Snapshot recovery, pinned close, canonical navigation and obsolete-response rejection passed.');
  }

}

// =========================================================================
// PART 3: Public App Routing & UI Behavior
// =========================================================================

console.log('--- Testing Part 3: Public App Routing ---');

function testPublicAppRouting() {
  const publicAppSource = transpileModule(path.join(webDir, 'src/main.public.tsx'));
  const publicMod = { exports: {} };

  // Run in VM with mock DOM window
  function renderPublicWithHash(hash) {
    const mockWindow = {
      location: {
        hash,
        get href() { return 'http://localhost/' + hash; },
        set href(v) { this.hash = v; }
      },
      addEventListener() {},
      removeEventListener() {},
    };

    const dummyWorkspace = () => React.createElement('div', { id: 'catalog-workspace-rendered' }, 'Catalog Workspace Loaded');

    vm.runInNewContext(publicAppSource, {
      module: publicMod,
      exports: publicMod.exports,
      require: (id) => {
        if (id === 'react') return React;
        if (id === 'react/jsx-runtime') return webRequire('react/jsx-runtime');
        if (id.endsWith('/CatalogWorkspace') || id === './catalog/CatalogWorkspace') {
          return { CatalogWorkspace: dummyWorkspace };
        }
        if (id.endsWith('/ErrorBoundary') || id === './components/ErrorBoundary') {
          return { ErrorBoundary: ({ children }) => children };
        }
        return {};
      },
      window: mockWindow,
      document: { getElementById: () => null },
    });

    const PublicCatalogApp = publicMod.exports.PublicCatalogApp;
    return renderToStaticMarkup(React.createElement(PublicCatalogApp));
  }

  // 3.1 #sweep route -> Route Unavailable with catalog link
  const sweepHtml = renderPublicWithHash('#sweep');
  assert.ok(sweepHtml.includes('Route Unavailable'), 'Should show Route Unavailable for #sweep');
  assert.ok(sweepHtml.includes('href="#catalog"'), 'Should link to #catalog');
  assert.ok(!sweepHtml.includes('catalog-workspace-rendered'), 'Should not render workspace on sweep route');

  // 3.2 #unknown route -> Route Unavailable with catalog link
  const unknownHtml = renderPublicWithHash('#unknown/random/route');
  assert.ok(unknownHtml.includes('Route Unavailable'), 'Should show Route Unavailable for unknown route');
  assert.ok(unknownHtml.includes('href="#catalog"'), 'Should link to #catalog');

  assert.ok(renderPublicWithHash('#cataloggarbage').includes('Route Unavailable'));

  // 3.3 #catalog route -> renders CatalogWorkspace
  const catalogHtml = renderPublicWithHash('#catalog');
  assert.ok(catalogHtml.includes('catalog-workspace-rendered'), 'Should render CatalogWorkspace for #catalog');
  assert.ok(!catalogHtml.includes('Route Unavailable'), 'Should not show unavailable on #catalog');

  console.log('✓ Public routing tested: #sweep and unknown routes show unavailable with #catalog link, canonical #catalog renders workspace.');
}

async function runAll() {
  await testHarnessScenarios();
  testPublicAppRouting();
  console.log('\n=======================================================');
  console.log('All tests in tests/test_catalog_public_mode.cjs PASSED!');
  console.log('=======================================================');
}

runAll().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
