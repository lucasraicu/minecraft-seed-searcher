import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Execute the actual patched vendor method; the surrounding fixture supplies its private dependencies.
const source = readFileSync(new URL('../dedicated/vcmc-server/scripts/logic.js', import.meta.url), 'utf8');
const start = source.indexOf("static['_applyVerificationResult']");
assert.ok(start >= 0);
const end = source.indexOf('static[', start + 8);
assert.ok(end > start);
const actualMethod = source.slice(start, end);

function fixture() {
  const events = [];
  class Player {
    id = 'player-id'; name = 'Alex'; isValid = true; properties = new Map();
    setDynamicProperty(key, value) { this.properties.set(key, value); }
  }
  const sandbox = vm.createContext({ Player, Date, JSON, String,
    system: { sendScriptEvent: (id, message) => events.push({ id, message: JSON.parse(message) }) },
    t: () => '', _0x285092: { sendMessage() {} },
  });
  const Host = vm.runInContext(`class Verification {
    static pendingVerifications = [];
    static _norm(value) { return String(value).toLowerCase(); }
    static _expirePendingVerifications() { this.pendingVerifications = this.pendingVerifications.filter(p => p.expiresAt > Date.now()); }
    static _onVerificationQueueChanged() {}
    static langOf() { return 'en'; }
    ${actualMethod}
  }; Verification`, sandbox);
  const player = new Player();
  Host.pendingVerifications.push({ name: player.name, code: '123456', expiresAt: Date.now() + 60000 });
  return { Host, player, events };
}

test('actual verified-result hook requires pending matching code and emits once', () => {
  const f = fixture();
  assert.equal(f.Host._applyVerificationResult(f.player, { name: 'Alex', code: '123456', status: 'verified' }), true);
  assert.equal(f.player.properties.get('vcmc:account_linked'), true);
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].id, 'economy:voice_linked');
  assert.equal(f.events[0].message.player, f.player.id);
  assert.equal(f.Host._applyVerificationResult(f.player, { name: 'Alex', code: '123456', status: 'verified' }), false);
  assert.equal(f.events.length, 1);
});

test('wrong identity, code, expired pending request or failed result cannot emit link', () => {
  for (const mode of ['name', 'code', 'expiry', 'status', 'invalid-player']) {
    const f = fixture();
    const result = { name: 'Alex', code: '123456', status: 'verified' };
    if (mode === 'name') result.name = 'Someone Else';
    if (mode === 'code') result.code = 'wrong';
    if (mode === 'expiry') f.Host.pendingVerifications[0].expiresAt = 0;
    if (mode === 'status') result.status = 'gamertag_mismatch';
    if (mode === 'invalid-player') f.player.isValid = false;
    f.Host._applyVerificationResult(f.player, result);
    assert.equal(f.events.length, 0, mode);
    assert.equal(f.player.properties.get('vcmc:account_linked'), undefined, mode);
  }
});

import {voicePlayers,ignoreSurveySpawn,ignoreSurveyLeave} from '../dedicated/vcmc-server/scripts/map-surveyor.js';
test('dedicated voice relay filters survey actors from its roster, join and leave paths',()=>{
  const survey={id:'s',name:'TownMapSurveyor',hasTag:t=>t==='economy:map_surveyor:s'};
  const human={id:'h',name:'TownMapSurveyor',hasTag:()=>false};
  assert.deepEqual(voicePlayers({getPlayers:()=>[human,survey]}),[human]);
  assert.equal(ignoreSurveySpawn(human),false);assert.equal(ignoreSurveySpawn(survey),true);
  assert.equal(ignoreSurveyLeave(human.id),false);assert.equal(ignoreSurveyLeave(survey.id),true);
  assert.equal(ignoreSurveyLeave(survey.id),false);
  assert.equal(source.includes("world['getPlayers']"),false);
  assert.ok(source.includes('ignoreSurveySpawn(_0x4db40b)')&&source.includes('ignoreSurveyLeave(playerId)'));
});
