const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const root = path.resolve(__dirname, '..');
const webRequire = createRequire(path.join(root, 'web-ui', 'package.json'));
const React = webRequire('react');
const { renderToStaticMarkup } = webRequire('react-dom/server');
const ts = webRequire('typescript');

function loadModule(relativePath, mocks = {}) {
  const filename = path.join(root, 'web-ui/src/catalog', relativePath);
  const source = fs.readFileSync(filename, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

  const mod = { exports: {} };
  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    require: id => {
      if (mocks[id]) return mocks[id];
      if (id.startsWith('./') || id.startsWith('../')) {
        const cleanId = id.replace(/^\.\//, '').replace(/^\.\.\//, '');
        if (mocks[cleanId]) return mocks[cleanId];
        const targetTs = path.join(path.dirname(filename), id + '.ts');
        const targetTsx = path.join(path.dirname(filename), id + '.tsx');
        if (fs.existsSync(targetTs)) return loadModule(id + '.ts', mocks);
        if (fs.existsSync(targetTsx)) return loadModule(id + '.tsx', mocks);
      }
      return webRequire(id);
    },
    setTimeout,
    clearTimeout,
    AbortController,
    navigator: {
      clipboard: {
        writeText: async () => {},
      },
    },
  });
  return mod.exports;
}

const mockCandidates = [
  {
    seed: '-9223372036854775808',
    world_id: 'a'.repeat(64),
    layout_id: 'b'.repeat(64),
    snapshot_id: 'c'.repeat(64),
    border_side: 4096,
    anchor_mode: 'recommended',
    anchor: [128, -256],
    score: 87.5,
    bounds: [-1920, -2304, 2176, 1792],
    contributions: [
      { feature: 'structure.village', utility_units: 3, max_units: 3, status: 'known' },
      { feature: 'biome.cherry_grove', utility_units: 0, max_units: 1, status: 'unknown' },
    ],
  },
];

const mockCatalogState = {
  isV2Snapshot: false,
  isV3Snapshot: true,
  status: { available: true, snapshot_id: 'c'.repeat(64) },
  capabilities: {
    border_sides: [2048, 4096, 8192],
    anchor_modes: ['recommended', 'origin'],
    profiles: [
      { id: 'balanced_exploration' }, // no label -> tests humanization
      { id: 'speedrun_standard' },
    ],
    presets: [{ id: 'preset_builder', label: 'Builder Starter', description: 'desc', border_side: 4096, anchor_mode: 'recommended', rules: [] }],
  },
  snapshots: [
    { snapshot_id: '1234567890abcdef'.padEnd(64, '0'), worlds: 142, layouts: null },
    { snapshot_id: 'abcdef1234567890'.padEnd(64, '0'), worlds: 250, layouts: 500 },
  ],
  selectedSnapshotId: '1234567890abcdef'.padEnd(64, '0'),
  setSelectedSnapshotId: () => {},
  borderSide: 4096,
  setBorderSide: () => {},
  anchorMode: 'recommended',
  setAnchorMode: () => {},
  profile: 'balanced_exploration',
  setProfile: () => {},
  activePresetId: null,
  setActivePresetId: () => {},
  filterRows: [],
  setFilterRows: () => {},
  selectPreset: () => {},
  results: mockCandidates,
  nextCursor: null,
  totalMatched: 1,
  unresolvedWorlds: 0,
  unresolvedCandidates: [],
  isTruncated: false,
  isQueryLoading: false,
  isFetchingMore: false,
  queryError: null,
  storageError: null,
  evidenceLabel: 'Standard Authoritative V3',
  hasQueried: true,
  runQuery: () => {},
  clearFiltersAndQuery: () => {},
  loadMore: () => {},
  comparedCandidates: [],
  isCompareOpen: false,
  setIsCompareOpen: () => {},
  toggleCompare: () => {},
  removeCompared: () => {},
  clearCompared: () => {},
  favorites: [],
  isFavoritesOpen: false,
  setIsFavoritesOpen: () => {},
  toggleFavorite: () => {},
  removeFavorite: () => {},
  clearFavorites: () => {},
  importFavorites: () => ({ success: true, message: 'Import successful' }),
  inspectedCandidate: null,
  detailData: null,
  isDetailLoading: false,
  detailError: null,
  inspectCandidate: () => {},
  closeDetail: () => {},
  isExportOpen: false,
  setIsExportOpen: () => {},
  currentQueryPayload: {
    catalog_snapshot_id: '1234567890abcdef'.padEnd(64, '0'),
    border_side: 4096,
    anchor_mode: 'recommended',
    profile: 'balanced_exploration',
    rows: [],
  },
  isInitializing: false,
  initError: null,
};

// Module mocks for CatalogWorkspace dependencies
const mocks = {
  './useCatalogState': {
    useCatalogState: () => mockCatalogState,
  },
  './useDialogFocus': {
    useDialogFocus: () => {},
  },
  './pillars': {
    PillarNavigation: ({ value }) => React.createElement('nav', { 'aria-label': 'Catalog Pillars', 'data-pillar': value }, 'Pillars Navigation'),
    ProductPillar: () => null,
  },
  './CategoryPresets': {
    CategoryPresets: () => React.createElement('div', { 'data-testid': 'presets' }, 'Presets'),
  },
  './FilterBuilder': {
    FilterBuilder: () => React.createElement('div', { 'data-testid': 'filter-builder' }, 'FilterBuilder'),
  },
};

(async () => {
  console.log('Running Catalog Public UI verification tests...');

  // 1. Verify CatalogWorkspace in default / public mode
  const { CatalogWorkspace } = loadModule('CatalogWorkspace.tsx', mocks);

  const publicHtml = renderToStaticMarkup(React.createElement(CatalogWorkspace, {}));

  // Public branding & clean header
  assert.ok(publicHtml.includes('Seed Catalog'), 'Header must contain "Seed Catalog"');
  assert.ok(!publicHtml.includes('Private Catalog'), 'Header must NOT contain "Private Catalog"');
  assert.ok(!publicHtml.includes('Pilot Index'), 'Header must NOT contain "Pilot Index"');

  // Discovery hero & stored results copy
  assert.ok(publicHtml.includes('Explore saved Minecraft Bedrock seeds'), 'Must include concise intro "Explore saved Minecraft Bedrock seeds"');
  assert.ok(publicHtml.includes('stored catalog snapshots'), 'Must explain stored snapshot results');

  // Main action copy
  assert.ok(publicHtml.includes('Find matching seeds'), 'Main action button must say "Find matching seeds"');
  assert.ok(!publicHtml.includes('Execute Catalog Query'), 'Old action "Execute Catalog Query" must be replaced');

  // Harvest/operator controls strictly absent
  assert.ok(!publicHtml.includes('PublicHarvestStatus'), 'PublicHarvestStatus must not be referenced');
  assert.ok(!publicHtml.includes('/api/catalog/automation-control'), 'Operator control routes must not be in UI');
  assert.ok(!publicHtml.includes('automation-status'), 'Automation status must not be in public UI');
  assert.ok(!publicHtml.includes('Allocate budget'), 'Operator budget controls must not be present');

  // Expandable catalog details & null layouts handling
  assert.ok(publicHtml.includes('Catalog details &amp; snapshot selector') || publicHtml.includes('Catalog details & snapshot selector'), 'Must provide expandable Catalog details');
  // Snapshot 1 has layouts: null -> should display (142 worlds) and NOT ", layouts" or "null layouts"
  assert.ok(publicHtml.includes('(142 worlds)'), 'Snapshot with null layouts must display "(142 worlds)"');
  assert.ok(!publicHtml.includes('142 worlds,'), 'Snapshot with null layouts must not have trailing comma or missing count');
  assert.ok(!publicHtml.includes('null layouts'), 'Snapshot with null layouts must not print "null layouts"');
  // Snapshot 2 has layouts: 500 -> should display (250 worlds, 500 layouts)
  assert.ok(publicHtml.includes('(250 worlds, 500 layouts)'), 'Snapshot with layouts count must display layout count');

  // Pillar 3 is entirely custom: profile selector removed and explicit ranking explanation provided
  assert.ok(!publicHtml.includes('id="catalog-profile"'), 'Profile selector must be removed from Pillar 3');
  assert.ok(!publicHtml.includes('Evaluation profile'), 'Evaluation profile label must not be in Pillar 3');
  assert.ok(publicHtml.includes('Ranking &amp; scoring logic') || publicHtml.includes('Ranking & scoring logic'), 'Must provide clear ranking and scoring explanation in Pillar 3');

  // Reachable pillars and quick action buttons
  assert.ok(publicHtml.includes('Pillars Navigation'), 'Four pillars navigation must be present and reachable');
  assert.ok(publicHtml.includes('aria-label="Open compare tray"'), 'Compare button must be reachable in header');
  assert.ok(publicHtml.includes('aria-label="Open saved favorites"'), 'Favorites button must be reachable in header');
  assert.ok(publicHtml.includes('aria-label="Export query and feedback"'), 'Export button must be reachable in header');

  // Semantic headings
  assert.ok(publicHtml.includes('<h1'), 'Page must contain h1 heading');
  assert.ok(publicHtml.includes('<h2'), 'Page must contain h2 headings');

  // Scoped CSS root
  assert.ok(publicHtml.includes('catalog-workspace'), 'Must have scoped .catalog-workspace root');

  // 2. Verify CatalogWorkspace with localWorkspace = true
  const localHtml = renderToStaticMarkup(React.createElement(CatalogWorkspace, { localWorkspace: true }));
  assert.ok(!localHtml.includes('PublicHarvestStatus'), 'Local workspace must also not mount PublicHarvestStatus (app owner mounts it separately)');
  assert.ok(localHtml.includes('Seed Catalog'), 'Local workspace still renders Seed Catalog');

  // 3. Verify QueryExportModal public vs local differences
  const { QueryExportModal } = loadModule('QueryExportModal.tsx', mocks);

  const queryPayload = mockCatalogState.currentQueryPayload;
  const publicExportHtml = renderToStaticMarkup(
    React.createElement(QueryExportModal, {
      isOpen: true,
      onClose: () => {},
      queryPayload,
      evidenceLabel: 'Standard Authoritative V3',
      results: mockCandidates,
      totalMatched: 1,
      localWorkspace: false,
    })
  );

  // Public export assertions
  assert.ok(publicExportHtml.includes('Export Query &amp; Feedback') || publicExportHtml.includes('Export Query & Feedback'));
  assert.ok(publicExportHtml.includes('Download JSON'), 'Must have Download JSON in public export');
  assert.ok(publicExportHtml.includes('Copy JSON'), 'Must have Copy JSON in public export');
  assert.ok(!publicExportHtml.includes('Participant pseudonym'), 'Public export must NOT contain research participant pseudonym input');
  assert.ok(!publicExportHtml.includes('Request source'), 'Public export must NOT contain request source dropdown');
  assert.ok(!publicExportHtml.includes('Download participant request'), 'Public export must NOT contain download participant request button');
  assert.ok(!publicExportHtml.includes('participant-grouped holdout'), 'Public export must NOT contain operator holdout text');

  assert.ok(!fs.readFileSync(path.join(__dirname, '../web-ui/src/catalog/QueryExportModal.tsx'), 'utf8').includes('Participant pseudonym'), 'Retired enrollment must not enter public bundle');

  // 4. Verify FavoritesDrawer import byte cap and CSV precision note
  const { FavoritesDrawer, MAX_FAVORITES_IMPORT_BYTES } = loadModule('FavoritesDrawer.tsx', mocks);

  assert.equal(MAX_FAVORITES_IMPORT_BYTES, 1024 * 1024, 'MAX_FAVORITES_IMPORT_BYTES must be 1 MB (1048576 bytes)');

  const favItem = {
    id: `${mockCandidates[0].snapshot_id}:${mockCandidates[0].world_id}:${mockCandidates[0].layout_id}`,
    seed: '-9223372036854775808',
    world_id: mockCandidates[0].world_id,
    snapshot_id: mockCandidates[0].snapshot_id,
    layout_id: mockCandidates[0].layout_id,
    border_side: 4096,
    anchor_mode: 'recommended',
    score: 87.5,
    saved_at: Date.now(),
  };

  const drawerHtml = renderToStaticMarkup(
    React.createElement(FavoritesDrawer, {
      favorites: [favItem],
      isOpen: true,
      onClose: () => {},
      onRemoveFavorite: () => {},
      onClearFavorites: () => {},
      onImportFavorites: () => ({ success: true, message: 'ok' }),
      onInspectFavorite: () => {},
    })
  );

  // Exact 64-bit seed preserved as string
  assert.ok(drawerHtml.includes('-9223372036854775808'), 'Exact 64-bit signed seed string must be rendered in favorites drawer');
  // CSV precision note
  assert.ok(drawerHtml.includes('64-bit signed integers'), 'Must contain 64-bit signed integer note');
  assert.ok(drawerHtml.includes('import the seed column as text'), 'Must warn to import seed column as text');

  // Test byte cap logic in FavoritesDrawer handler
  // Simulate file upload with oversized file
  let fileReaderConstructed = false;
  class MockFileReader {
    constructor() {
      fileReaderConstructed = true;
    }
    readAsText() {}
  }

  // Set up harness to test handleFileUpload behavior
  let slots = [], cursor = 0;
  const testReact = {
    ...React,
    useState(initial) {
      const idx = cursor++;
      if (!(idx in slots)) slots[idx] = initial;
      return [slots[idx], val => { slots[idx] = typeof val === 'function' ? val(slots[idx]) : val; }];
    },
    useRef(initial) {
      const idx = cursor++;
      return slots[idx] ||= { current: initial };
    },
    useEffect() {},
  };

  const drawerMod = loadModule('FavoritesDrawer.tsx', {
    react: testReact,
    './useDialogFocus': { useDialogFocus: () => {} },
  });

  // Oversized file test
  global.FileReader = MockFileReader;
  slots = [];
  cursor = 0;
  fileReaderConstructed = false;

  const oversizedFile = { name: 'huge.json', size: MAX_FAVORITES_IMPORT_BYTES + 500 };
  let componentTree = drawerMod.FavoritesDrawer({
    favorites: [],
    isOpen: true,
    onClose: () => {},
    onRemoveFavorite: () => {},
    onClearFavorites: () => {},
    onImportFavorites: () => ({ success: true, message: 'ok' }),
    onInspectFavorite: () => {},
  });

  // Find the file input in the tree
  function findElement(node, predicate) {
    if (!node || typeof node !== 'object') return null;
    if (predicate(node)) return node;
    const children = Array.isArray(node.props?.children)
      ? node.props.children
      : node.props?.children ? [node.props.children] : [];
    for (const child of children) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return null;
  }

  const fileInput = findElement(componentTree, n => n.type === 'input' && n.props?.type === 'file');
  assert.ok(fileInput, 'File input must exist in FavoritesDrawer');

  // Trigger onChange with oversized file
  fileInput.props.onChange({ target: { files: [oversizedFile] } });

  // FileReader MUST NOT have been constructed
  assert.equal(fileReaderConstructed, false, 'FileReader must NOT be constructed when file exceeds byte limit');

  // Re-render to check importFeedback error message
  cursor = 0;
  const treeAfterOversize = drawerMod.FavoritesDrawer({
    favorites: [],
    isOpen: true,
    onClose: () => {},
    onRemoveFavorite: () => {},
    onClearFavorites: () => {},
    onImportFavorites: () => ({ success: true, message: 'ok' }),
    onInspectFavorite: () => {},
  });

  const alertBox = findElement(treeAfterOversize, n => n.props?.role === 'alert');
  assert.ok(alertBox, 'Error feedback role="alert" must be displayed after oversized upload');
  const alertText = JSON.stringify(alertBox.props.children);
  assert.ok(alertText.includes('File exceeds maximum allowed size'), 'Alert must describe size limit violation');

  // Test error clear button
  const clearBtn = findElement(alertBox, n => n.type === 'button' && n.props?.['aria-label'] === 'Clear import notification');
  assert.ok(clearBtn, 'Clear button must be present in error banner');
  clearBtn.props.onClick();

  // Re-render after clear
  cursor = 0;
  const treeAfterClear = drawerMod.FavoritesDrawer({
    favorites: [],
    isOpen: true,
    onClose: () => {},
    onRemoveFavorite: () => {},
    onClearFavorites: () => {},
    onImportFavorites: () => ({ success: true, message: 'ok' }),
    onInspectFavorite: () => {},
  });
  const alertBoxAfterClear = findElement(treeAfterClear, n => n.props?.role === 'alert');
  assert.equal(alertBoxAfterClear, null, 'Error feedback must be dismissed after clicking clear');

  // 5. Verify CandidateCard and CompareModal exact seed representations
  const { CandidateCard } = loadModule('CandidateCard.tsx', mocks);
  const cardHtml = renderToStaticMarkup(
    React.createElement(CandidateCard, {
      candidate: mockCandidates[0],
      snapshotId: mockCandidates[0].snapshot_id,
      isCompared: false,
      canCompare: true,
      isFavorite: false,
      onToggleCompare: () => {},
      onToggleFavorite: () => {},
      onInspect: () => {},
    })
  );
  assert.ok(cardHtml.includes('-9223372036854775808'), 'CandidateCard renders full 64-bit negative seed string');
  assert.ok(cardHtml.includes('upper edges excluded'), 'CandidateCard retains upper edges excluded qualifier');

  const { CompareModal } = loadModule('CompareModal.tsx', mocks);
  const compareHtml = renderToStaticMarkup(
    React.createElement(CompareModal, {
      candidates: mockCandidates,
      isOpen: true,
      onClose: () => {},
      onRemove: () => {},
      onClearAll: () => {},
      onInspect: () => {},
    })
  );
  assert.ok(compareHtml.includes('-9223372036854775808'), 'CompareModal renders full 64-bit seed string');
  assert.ok(compareHtml.includes('Seed Comparison'), 'CompareModal renders semantic title');

  console.log('All Catalog Public UI tests passed successfully: public/local separation, operator absent, import bound, current copy/export, semantic headings.');
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
