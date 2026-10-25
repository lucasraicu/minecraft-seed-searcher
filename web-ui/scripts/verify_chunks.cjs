const fs = require('node:fs');
const path = require('node:path');

const FORBIDDEN_PUBLIC_PATTERNS = [
  'resolvePublicCatalogRoot',
  'PublicHarvestStatus',
  '/api/catalog/automation-status',
  '/api/catalog/automation-control',
  'SweepWorkspace',
  'buildSweepRequest',
  'FilterSidebar',
  'CandidateFeed',
  'TelemetryBar',
  'SeedDetailModal',
  'FunnelModal',
  '/api/sweep/',
  '/api/candidates',
  '/api/catalog/status',
  '/api/start',
  '/api/stop',
  '/api/status',
  'catalog-participant-request',
  'Participant pseudonym',
];

function findJsFiles(dir) {
  let results = [];
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results = results.concat(findJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      results.push(fullPath);
    }
  }
  return results;
}

function verifyChunks(distDir, expectedMode = 'public') {
  const resolvedDir = path.isAbsolute(distDir)
    ? distDir
    : path.resolve(__dirname, '..', distDir);

  if (!fs.existsSync(resolvedDir)) {
    throw new Error(`Build directory does not exist: ${resolvedDir}`);
  }

  const artifactPath = path.join(resolvedDir, 'mode-artifact.json');

  if (!fs.existsSync(artifactPath)) {
    throw new Error(`Mode artifact missing in ${resolvedDir}. Expected mode-artifact.json.`);
  }

  const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
  if (artifact.mode !== expectedMode) {
    throw new Error(`Mode artifact mismatch: expected mode "${expectedMode}", found "${artifact.mode}".`);
  }

  if (expectedMode === 'public') {
    const jsFiles = findJsFiles(resolvedDir);
    if (jsFiles.length === 0) {
      throw new Error(`No JavaScript chunks found in public build directory: ${resolvedDir}`);
    }

    const violations = [];
    for (const file of jsFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const relPath = path.relative(resolvedDir, file);
      for (const pattern of FORBIDDEN_PUBLIC_PATTERNS) {
        if (content.includes(pattern)) {
          violations.push({ file: relPath, pattern });
        }
      }
    }

    if (violations.length > 0) {
      const summary = violations.map(v => `  - Chunk "${v.file}" contains forbidden token "${v.pattern}"`).join('\n');
      throw new Error(`Public build contains forbidden personal/operator tokens:\n${summary}`);
    }

    return {
      success: true,
      mode: artifact.mode,
      chunksInspected: jsFiles.length,
      artifact,
    };
  }

  return {
    success: true,
    mode: artifact.mode,
    artifact,
  };
}

if (require.main === module) {
  const targetDir = process.argv[2] || 'dist-public';
  const mode = process.argv[3] || (targetDir.includes('local') ? 'local' : 'public');
  try {
    const result = verifyChunks(targetDir, mode);
    console.log(`Mode artifact and chunks verified successfully for ${targetDir} (${mode} mode). ${result.chunksInspected || 0} chunks checked.`);
  } catch (err) {
    console.error(`Verification failed: ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  verifyChunks,
  FORBIDDEN_PUBLIC_PATTERNS,
};
