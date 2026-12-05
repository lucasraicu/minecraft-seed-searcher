/**
 * Offline verification and build check for Preview Town Notifications test pack.
 *
 * Verifies:
 * 1. Local pack build with exact fixed UUID 4d89f353-4a42-4750-8021-cec912d6e602.
 * 2. Zero production registration or pack dependency in either direction.
 * 3. Built JS externalizes Script APIs and contains zero live world/ledger writes.
 * 4. Strict TypeScript check on preview TypeScript sources.
 * 5. End-to-end runtime verification of Play all, Replay current group, 1-2 client routing,
 *    group header wrapping preservation, quiet sound policy, operator-only access, and failed sends.
 */

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPreviewPack, PREVIEW_PACK_UUID } from './build-preview.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const economyDir = resolve(__dirname, '..', '..');

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// 1. Build disposable preview pack
const built = buildPreviewPack();
const manifest = JSON.parse(readFileSync(built.manifestPath, 'utf8'));
assert(manifest.header?.uuid === PREVIEW_PACK_UUID, 'Preview manifest UUID mismatch');
assert(manifest.format_version === 2, 'Preview manifest format_version must be 2');

const prodBpManifest = JSON.parse(readFileSync(resolve(economyDir, 'economy_bp/manifest.json'), 'utf8'));
const prodRpManifest = JSON.parse(readFileSync(resolve(economyDir, 'economy_rp/manifest.json'), 'utf8'));
const prodUuids = new Set([
  prodBpManifest.header.uuid,
  prodRpManifest.header.uuid,
  ...prodBpManifest.modules.map((m) => m.uuid),
  ...prodRpManifest.modules.map((m) => m.uuid),
]);
for (const dep of manifest.dependencies ?? []) {
  assert(!dep.uuid || !prodUuids.has(dep.uuid), `Preview pack must not depend on production UUID ${dep.uuid}`);
}

// 2. Verify production sources & manifests contain zero preview references
for (const dir of [resolve(economyDir, 'src'), resolve(economyDir, 'economy_bp')]) {
  for (const file of walkFiles(dir)) {
    if (!/\.(ts|js|mjs|json)$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    assert(!text.includes(PREVIEW_PACK_UUID), `Production file references preview UUID: ${file}`);
    assert(!text.includes('notification-preview'), `Production file references notification-preview: ${file}`);
  }
}

// 3. Verify built JS bundle has externalized Script APIs and zero mutable world/ledger access
const bundleJs = readFileSync(built.scriptPath, 'utf8');
assert(/from\s+["']@minecraft\/server["']/.test(bundleJs), 'Preview bundle must externalize @minecraft/server');
assert(/from\s+["']@minecraft\/server-ui["']/.test(bundleJs), 'Preview bundle must externalize @minecraft/server-ui');
assert(!/["']node:/.test(bundleJs), 'Preview bundle must not import node: built-ins');
for (const forbidden of [
  'setDynamicProperty',
  'getDynamicProperty',
  'world.sendMessage',
  'bedrock_econ:',
  'scoreboard',
  'FinancialGateway',
]) {
  assert(!bundleJs.includes(forbidden), `Preview bundle must not contain ${forbidden}`);
}

// 4. Strict TypeScript check on preview TS sources
const require = createRequire(import.meta.url);
const ts = require(resolve(economyDir, 'node_modules/typescript/lib/typescript.js'));
const esbuild = require(resolve(economyDir, 'node_modules/esbuild/lib/main.js'));

const tsconfigPath = resolve(economyDir, 'tsconfig.json');
const tsconfigRead = ts.readConfigFile(tsconfigPath, (p) => readFileSync(p, 'utf8'));
const parsedConfig = ts.parseJsonConfigFileContent(tsconfigRead.config, ts.sys, economyDir);
const tsFiles = [
  resolve(__dirname, 'src/preview_cases.ts'),
  resolve(__dirname, 'src/preview_session.ts'),
  resolve(__dirname, 'src/main.ts'),
];
const program = ts.createProgram([...new Set([...parsedConfig.fileNames, ...tsFiles])], {
  ...parsedConfig.options,
  rootDir: undefined,
  noEmit: true,
});
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length > 0) {
  const formatted = ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => economyDir,
    getCanonicalFileName: (f) => f,
    getNewLine: () => '\n',
  });
  throw new Error(`Preview TypeScript diagnostics failed:\n${formatted}`);
}

// 5. Run behavioral verification of preview cases and controller
const testSource = `
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPreviewGroups,
  SAMPLE_PRIMARY_ACCOUNT,
  SAMPLE_SECONDARY_ACCOUNT,
} from ${JSON.stringify(resolve(__dirname, 'src/preview_cases.ts'))};
import {
  PreviewNotificationController,
  type PreviewClientHandle,
} from ${JSON.stringify(resolve(__dirname, 'src/preview_session.ts'))};
import { formatDeadlineReminderNotice, formatStreakMilestoneNotice } from ${JSON.stringify(resolve(economyDir, 'src/gameplay/town_notice_formatters.ts'))};

function makeClient(id, name, isOperator = false, opts = {}) {
  const messages = [];
  const sounds = [];
  return {
    id,
    name,
    isValid: opts.isValid ?? true,
    isOperator,
    messages,
    sounds,
    sendMessage(text) {
      if (opts.throwOnSend) throw new Error('Simulated send failure');
      messages.push(text);
    },
    playSound(soundId, options) {
      if (opts.throwOnSound) throw new Error('Simulated sound failure');
      sounds.push({ soundId, options });
    },
  };
}

function makeFakeTimer() {
  let nextId = 1;
  const tasks = new Map();
  return {
    schedule(cb, ticks) {
      const id = nextId++;
      tasks.set(id, { cb, ticks });
      return id;
    },
    clear(id) {
      tasks.delete(id);
    },
    flushNext() {
      const first = tasks.entries().next();
      if (first.done) return false;
      const [id, entry] = first.value;
      tasks.delete(id);
      entry.cb();
      return true;
    },
    pendingCount() {
      return tasks.size;
    },
  };
}

test('preview groups call real production formatters and preserve production line wrapping', () => {
  const groups = buildPreviewGroups();
  assert.equal(groups.length, 12);

  // Check exact match against production formatter output without preview tag on tested lines
  const s3Group = groups.find((g) => g.id === 'streaks_3_4');
  assert.ok(s3Group);
  const direct = formatStreakMilestoneNotice({
    milestone: 3,
    accountId: SAMPLE_PRIMARY_ACCOUNT,
    playerName: 'Aria',
  });
  assert.deepEqual(s3Group.steps[0].packet.messages, direct.messages);

  for (const g of groups) {
    for (const step of g.steps) {
      for (const msg of step.packet.messages) {
        assert.equal(msg.text.includes('[PREVIEW'), false, 'Preview indicator must live only on group header');
      }
    }
  }
});

test('enforces operator-only access, routes private/public strictly to 1 or 2 assigned clients, and leaves unassigned clients untouched', () => {
  const timer = makeFakeTimer();
  const ctrl = new PreviewNotificationController(buildPreviewGroups(), timer);
  const op = makeClient('p1', 'OwnerOp', true);
  const testerB = makeClient('p2', 'TesterTwo', false);
  const bystander = makeClient('p3', 'Bystander', false);

  assert.throws(() => ctrl.assignClients(bystander, bystander), /Operator/);
  assert.throws(() => ctrl.playGroup(bystander, 0), /Operator/);

  ctrl.assignClients(op, op, testerB);
  const bountyIdx = ctrl.getGroups().findIndex((g) => g.id === 'bounties_lifecycle');
  assert.ok(bountyIdx >= 0);

  const summary = ctrl.playGroup(op, bountyIdx);
  assert.equal(summary.failedSends, 0);
  assert.equal(bystander.messages.length, 0);
  assert.equal(bystander.sounds.length, 0);

  // Header shows preview label on both assigned clients
  assert.match(op.messages[0], /^§d\\[PREVIEW · Sample Only\\] Group /);
  assert.match(testerB.messages[0], /^§d\\[PREVIEW · Sample Only\\] Group /);

  // Poster (PRIMARY -> op) sees poster receipt; Target (SECONDARY -> testerB) sees target warning; both see public claim
  assert.equal(op.messages.some((m) => m.includes('Posted 30 coins on Bram')), true);
  assert.equal(testerB.messages.some((m) => m.includes('Posted 30 coins on Bram')), false);
  assert.equal(testerB.messages.some((m) => m.includes('bounty was posted on you')), true);
  assert.equal(op.messages.some((m) => m.includes('bounty was posted on you')), false);
  assert.equal(op.messages.some((m) => m.includes('Aria claimed the 100-coin bounty')), true);
  assert.equal(testerB.messages.some((m) => m.includes('Aria claimed the 100-coin bounty')), true);

  // 1-client mode only delivers to primary
  const soloOp = makeClient('p4', 'SoloOp', true);
  ctrl.assignClients(soloOp, soloOp);
  ctrl.playGroup(soloOp, 0);
  assert.ok(soloOp.messages.length > 0);
  assert.equal(bystander.messages.length, 0);
});

test('supports paced Play all, Replay current group, and meaningful quiet sound cases', () => {
  const timer = makeFakeTimer();
  const ctrl = new PreviewNotificationController(buildPreviewGroups(), timer);
  const op = makeClient('p1', 'OwnerOp', true);
  const testerB = makeClient('p2', 'TesterTwo', false);
  ctrl.assignClients(op, op, testerB);

  let completed = false;
  const delivered = [];
  ctrl.playAll(op, 60, (s) => delivered.push(s), () => { completed = true; });
  assert.equal(ctrl.isPlayingAll(), true);
  assert.equal(delivered.length, 1);

  // Advance through all remaining groups
  while (timer.flushNext()) {}
  assert.equal(completed, true);
  assert.equal(ctrl.isPlayingAll(), false);
  assert.equal(delivered.length, 12);
  assert.equal(ctrl.getCurrentGroupIndex(), 11);

  // Replay current group (group 11 = colosseum_lifecycle)
  const beforeCount = op.messages.length;
  const replay = ctrl.replayCurrentGroup(op);
  assert.equal(replay.groupIndex, 11);
  assert.ok(op.messages.length > beforeCount);

  // Quiet sound case check: group 0 (deadlines_shared) has 15m silent + 1m single quiet chime (1 sound per client)
  const solo = makeClient('p5', 'Solo', true);
  const soloCtrl = new PreviewNotificationController(buildPreviewGroups(), makeFakeTimer());
  soloCtrl.assignClients(solo, solo);
  const s0 = soloCtrl.playGroup(solo, 0);
  assert.equal(s0.soundsPlayed, 1);
  assert.equal(solo.sounds[0].soundId, 'note.bell');
  assert.ok(solo.sounds[0].options.volume <= 0.3);

  // Group 2 (wilderness_evening) is 100% silent
  const s2 = soloCtrl.playGroup(solo, 2);
  assert.equal(s2.soundsPlayed, 0);
});

test('isolates failed client sends without crashing or mutating delivery to healthy clients', () => {
  const timer = makeFakeTimer();
  const ctrl = new PreviewNotificationController(buildPreviewGroups(), timer);
  const op = makeClient('p1', 'OwnerOp', true);
  const broken = makeClient('p2', 'BrokenClient', false, { throwOnSend: true, throwOnSound: true });
  ctrl.assignClients(op, op, broken);

  const summary = ctrl.playGroup(op, 0);
  assert.ok(summary.failedSends > 0);
  assert.ok(op.messages.length > 0);
  assert.equal(op.sounds.length, 1);
});
`;

const mock = resolve(economyDir, 'tests/gameplay/mock_minecraft.ts');
const compiledTest = esbuild.buildSync({
  stdin: { contents: testSource, resolveDir: __dirname, loader: 'ts' },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  alias: { '@minecraft/server': mock, '@minecraft/server-ui': mock },
});

const ran = spawnSync(process.execPath, ['--input-type=module'], {
  input: compiledTest.outputFiles[0].text,
  encoding: 'utf8',
  maxBuffer: 4 * 1024 * 1024,
});
process.stdout.write(ran.stdout);
process.stderr.write(ran.stderr);
if (ran.status !== 0) {
  process.exit(ran.status ?? 1);
}

console.log(`[preview-check] PASS: Built pack ${PREVIEW_PACK_UUID}, verified isolation & strict types, and passed all preview behavioral checks.`);
