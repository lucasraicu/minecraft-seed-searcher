import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Load the canonical client with a scripted @minecraft/server.
const uri = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const env = { tick: 0, sent: [], listeners: [] };
globalThis.__hudClientEnv = env;
const server = uri(`const env=globalThis.__hudClientEnv;
export const ScriptEventSource={Server:'Server'};
export const system={get currentTick(){return env.tick;},sendScriptEvent(id,message){env.sent.push({id,message:JSON.parse(message)});},
 afterEvents:{scriptEventReceive:{subscribe(fn){env.listeners.push(fn);}}}};`);
const canonical = new URL('../shared/hud-notice-client.js', import.meta.url);
const source = fs.readFileSync(canonical, 'utf8').replace("'@minecraft/server'", JSON.stringify(server));
const client = await import(uri(source));

function player(id = 'p') {
    const text = [];
    return { id, isValid: true, text, onScreenDisplay: { setActionBar: value => text.push(value) } };
}
function deliver(message) {
    for (const fn of env.listeners) fn({ id: 'economy:hud_notice', sourceType: 'Server', message: JSON.stringify(message) });
}
function fresh(source) {
    client.resetHudNoticeClientForTests();
    env.tick = 0; env.sent = []; env.listeners = [];
    client.installHudNoticeClient(source);
}

test('a delayed clear cannot erase a newer message from another pack (Stalkers scare fix)', () => {
    fresh('stalkers');
    const p = player();
    assert.ok(client.showSharedHudNotice(p, 'pntmcstkbed', { priority: 'event', ticks: 80 }));
    env.tick = 30;
    deliver({ player: 'p', ticks: 80, priority: 'event', source: 'landclaim' });
    env.tick = 70;
    assert.equal(client.clearSharedHudNotice(p), false, 'Land Claim now owns the bar');
    assert.deepEqual(p.text, ['pntmcstkbed'], 'no empty write');
});

test('the owner clears its own message and announces the release', () => {
    fresh('stalkers');
    const p = player();
    client.showSharedHudNotice(p, 'pntmcstkbed');
    assert.equal(client.clearSharedHudNotice(p), true);
    assert.deepEqual(p.text, ['pntmcstkbed', '']);
    assert.deepEqual(env.sent.map(s => s.message), [
        { player: 'p', ticks: 80, priority: 'event', source: 'stalkers' },
        { player: 'p', release: true, source: 'stalkers' },
    ]);
});

test('repeating directions yield to event and critical notices (grave key fix)', () => {
    fresh('grave');
    const p = player();
    deliver({ player: 'p', ticks: 60, priority: 'critical', source: 'economy' });
    assert.equal(client.showSharedHudNotice(p, 'Grave: 40 blocks north', { priority: 'direction', ticks: 30 }), 0);
    deliver({ player: 'p', ticks: 60, priority: 'event', source: 'landclaim' });
    assert.equal(client.showSharedHudNotice(p, 'Grave: 40 blocks north', { priority: 'direction', ticks: 30 }), 0);
    env.tick = 60;
    assert.ok(client.showSharedHudNotice(p, 'Grave: 40 blocks north', { priority: 'direction', ticks: 30 }), 'lease expired');
    assert.equal(client.canShowHudNotice('p', 'event'), true, 'an event may replace a direction');
});

test('announcements from packs without priorities count as events', () => {
    fresh('grave');
    deliver({ player: 'p', ticks: 80 });
    assert.equal(client.canShowHudNotice('p', 'direction'), false);
    assert.equal(client.canShowHudNotice('p', 'event'), true);
});

test('a release from a pack that no longer owns the bar is ignored', () => {
    fresh('grave');
    deliver({ player: 'p', ticks: 80, priority: 'event', source: 'stalkers' });
    deliver({ player: 'p', ticks: 80, priority: 'event', source: 'landclaim' });
    deliver({ player: 'p', release: true, source: 'stalkers' });
    assert.equal(client.canShowHudNotice('p', 'direction'), false, 'Land Claim lease survives');
    deliver({ player: 'p', release: true, source: 'landclaim' });
    assert.equal(client.canShowHudNotice('p', 'direction'), true);
});

test('parser matches Economy: old payloads accepted, malformed rejected', () => {
    assert.deepEqual(client.parseHudNoticeMessage('{"player":"p","ticks":80}'), { kind: 'reserve', player: 'p', ticks: 80, priority: 'event', source: 'unknown' });
    for (const bad of ['nope', '{"player":"p","ticks":0}', '{"player":"p","ticks":101}', '{"player":"p","ticks":10,"priority":"urgent"}',
        '{"player":"p","release":true}', '{"player":"p","ticks":10,"source":"Bad Source!"}'])
        assert.equal(client.parseHudNoticeMessage(bad), undefined, bad);
});

test('vendor copies of the client stay identical to the canonical file', () => {
    const want = fs.readFileSync(canonical, 'utf8');
    const vendor = new URL('../vendor/', import.meta.url);
    for (const pack of fs.readdirSync(vendor)) {
        const copy = new URL(`${pack}/scripts/hud-notice-client.js`, vendor);
        if (fs.existsSync(copy)) assert.equal(fs.readFileSync(copy, 'utf8'), want, `${pack} copy is stale`);
    }
});

test('an old timer cannot clear a newer message from the same pack (token per write)', () => {
    fresh('stalkers');
    const p = player();
    const first = client.showSharedHudNotice(p, 'something is so weird...');
    env.tick = 30;
    const second = client.showSharedHudNotice(p, 'IT IS 12 BLOCKS AWAY FROM YOU');
    assert.ok(first && second && first !== second);
    env.tick = 50;
    assert.equal(client.clearSharedHudNotice(p, first), false, "first warning's timer leaves the second alone");
    assert.equal(p.text.at(-1), 'IT IS 12 BLOCKS AWAY FROM YOU');
    assert.equal(client.clearSharedHudNotice(p, second), true);
    assert.equal(p.text.at(-1), '');
});

test('a clear without a token still clears any message from this pack (end of chase)', () => {
    fresh('stalkers');
    const p = player();
    client.showSharedHudNotice(p, 'pntmc');
    assert.equal(client.clearSharedHudNotice(p), true);
});

test('expired leases for players who left are pruned', () => {
    fresh('grave');
    for (let i = 0; i < 50; i++) client.showSharedHudNotice(player('gone-' + i), 'Grave: north', { priority: 'direction', ticks: 30 });
    assert.equal(client.hudLeaseCountForTests(), 50);
    env.tick = 31;
    client.showSharedHudNotice(player('still-here'), 'Grave: east', { priority: 'direction', ticks: 30 });
    assert.equal(client.hudLeaseCountForTests(), 1, 'departed players no longer held');
    env.tick = 70;
    deliver({ player: 'other', ticks: 20, priority: 'event', source: 'landclaim' });
    assert.equal(client.hudLeaseCountForTests(), 1, 'announcements prune too');
});
