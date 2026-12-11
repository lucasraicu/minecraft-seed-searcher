import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HunterTrackingView, approximateBlocks, formatNowTracking, formatTrackingRow, readTrackingSelection, relativeArrow,
  nextNearbyHunterAlert, roundToResolution, writeTrackingSelection, TRACKING_PROPERTY } from '../../src/gameplay/bounty_tracking.js';

test('arrow follows the hunter facing through a full turn between samples', () => {
  const hunter = { x: 0, z: 0 }, north = { x: 0, z: -100 };
  // Yaw 180 faces north, 270 (-90) faces east, 0 faces south, 90 faces west.
  assert.equal(relativeArrow(hunter, 180, north), '↑');
  assert.equal(relativeArrow(hunter, -90, north), '←');
  assert.equal(relativeArrow(hunter, 0, north), '↓');
  assert.equal(relativeArrow(hunter, 90, north), '→');
  assert.equal(relativeArrow(hunter, 135, north), '↗');
  const seen = new Set<string>();
  for (let yaw = -180; yaw < 180; yaw += 45) seen.add(relativeArrow(hunter, yaw, { x: 30, z: 40 })!);
  assert.equal(seen.size, 8, 'every direction is reachable by turning');
  assert.equal(relativeArrow(hunter, 0, { x: 0.1, z: 0.1 }), undefined);
  assert.equal(relativeArrow(hunter, NaN, north), undefined);
});

test('reading row: arrow, approximate horizontal distance at 50-block precision and sample age', () => {
  const sample = { time: 1_000, location: { x: 200, y: 300, z: -150 }, dimension: 'minecraft:overworld' };
  assert.equal(formatTrackingRow({ kind: 'reading', hunter: { x: 0, z: 0 }, yaw: 180, sample, now: 13_500 }), '§6Hunt §f↗  §7~250 blocks · 12s old');
  assert.equal(approximateBlocks(10), 50);
  assert.equal(roundToResolution(-74), -50);
  assert.equal(roundToResolution(-24), 0);
  assert.equal(formatTrackingRow({ kind: 'paused' }), '§6Hunt §7paused until midnight Chicago');
  assert.equal(formatTrackingRow({ kind: 'offline', targetName: 'Outlaw' }), '§6Hunt §7Outlaw is offline');
  assert.equal(formatTrackingRow({ kind: 'elsewhere', targetName: 'Outlaw', dimension: 'minecraft:nether' }), '§6Hunt §7Outlaw is in the Nether');
  assert.equal(formatNowTracking('Outlaw'), '§aNow tracking Outlaw.');
  const longest = formatTrackingRow({ kind: 'elsewhere', targetName: 'ABCDEFGHIJKLMNOP', dimension: 'minecraft:the_end' });
  assert.ok(longest.length <= 160, 'fits the stacked HUD row limit');
});

test('dimension change: one notice per transition, with the last sample here rounded to 50 blocks', () => {
  const view = new HunterTrackingView('t', 1), ow = 'minecraft:overworld', nether = 'minecraft:nether';
  const at = (time: number, dimension: string, x = 0, z = 0) => ({ time, dimension, location: { x, y: 64, z } });
  const sample = at(1, ow, 112, -63);
  assert.equal(view.observeDimension(ow, ow, 'Outlaw', sample), undefined);
  const move = '§eOutlaw moved to the Nether §7· Last seen here near X 100, Z -50';
  assert.equal(view.observeDimension(nether, ow, 'Outlaw', sample), move, 'detects the move before the next coordinate sample');
  assert.equal(view.observeDimension(nether, ow, 'Outlaw', sample), move, 'retry while a higher priority notice holds the HUD');
  view.noticeShown();
  assert.equal(view.observeDimension(nether, ow, 'Outlaw', at(3, nether)), undefined);
  assert.equal(view.observeDimension(ow, ow, 'Outlaw'), '§eOutlaw moved to the Overworld');
  const fresh = new HunterTrackingView('t', 1);
  fresh.observeDimension(nether, ow, 'Outlaw', at(1, nether));
  assert.equal(fresh.observeDimension('minecraft:the_end', ow, 'Outlaw'), '§eOutlaw moved to the End');
});

test('the selection is a small versioned player property; anything malformed reads as no selection', () => {
  const props = new Map<string, unknown>();
  const player = { getDynamicProperty: (id: string) => props.get(id), setDynamicProperty: (id: string, v?: string) => { v === undefined ? props.delete(id) : props.set(id, v); } };
  writeTrackingSelection(player, { target: 'acc_t', episode: 3 });
  assert.deepEqual(readTrackingSelection(player), { target: 'acc_t', episode: 3 });
  for (const bad of ['{', '{"v":2,"target":"a","episode":1}', '{"v":1,"target":"","episode":1}', '{"v":1,"target":"a","episode":0}', 7]) {
    props.set(TRACKING_PROPERTY, bad);
    assert.equal(readTrackingSelection(player), undefined, String(bad));
  }
  writeTrackingSelection(player, undefined);
  assert.equal(props.has(TRACKING_PROPERTY), false);
});

test('nearby chat paces to 30 seconds and beeps first and every three minutes', () => {
  let state = nextNearbyHunterAlert(undefined, 0)!;
  assert.deepEqual(state, {lastNotice:0,lastBeep:0});
  for (const now of [30_000,60_000,90_000,120_000,150_000]) {
    assert.equal(nextNearbyHunterAlert(state, now - 1), undefined);
    state = nextNearbyHunterAlert(state, now)!;
    assert.deepEqual(state, {lastNotice:now,lastBeep:0});
  }
  assert.deepEqual(nextNearbyHunterAlert(state, 180_000), {lastNotice:180_000,lastBeep:180_000});
});
