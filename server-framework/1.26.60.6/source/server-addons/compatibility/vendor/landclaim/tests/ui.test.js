import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

function fixture(responses = [], others = []) {
  const forms = [], queued = [], messages = [];
  let saves = 0;
  class Form {
    constructor() { this.buttons = []; this.fields = []; }
    title(value) { this.heading = value; return this; }
    body(value) { this.text = value; return this; }
    button(value) { this.buttons.push(value); return this; }
    button1(value) { this.buttons[0] = value; return this; }
    button2(value) { this.buttons[1] = value; return this; }
    textField(label, placeholder, options) {
      assert.equal(typeof options, 'object'); this.fields.push({ label, options }); return this;
    }
    dropdown(label, values, options) { assert.equal(typeof options, 'object'); return this; }
  }
  const claim = { id: 1, owner: 'Owner', name: 'Hill House', min: { x: 0, z: 0 }, max: { x: 10, z: 10 },
    flags: { pvp: false, interact: false, tnt: true }, welcomeMessage: 'Welcome home', members: [],
    visitors: [], upvotes: [], downvotes: [], isPublished: true };
  const player = { name: 'Owner', isValid: true, dimension: { id: 'minecraft:overworld' },
    sendMessage: value => messages.push(value) };
  const context = vm.createContext({
    ALL_DATA: { claims: [claim] }, world: { getPlayers: () => [player, ...others], getDimension: id => ({ id }) },
    getClaimAt: () => undefined, FormCancelationReason: { UserBusy: 'UserBusy', UserClosed: 'UserClosed' },
    system: { run: callback => queued.push(callback) },
    isStorageReady: () => true, isAdmin: () => false, saveAllData: () => { saves++; return true; },
    ActionFormData: Form, ModalFormData: Form, MessageFormData: Form,
    forceShow: async (_, form) => {
      forms.push(form);
      const response = responses.shift() ?? { canceled: true };
      return typeof response === 'function' ? response() : response;
    },
  });
  const source = readFileSync(new URL('../scripts/ui-main.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?$/gm, '').replace(/^export /gm, '');
  vm.runInContext(readFileSync(new URL('../scripts/team-bases.js',import.meta.url),'utf8').replace(/^import .*;\r?$/gm,'').replace(/^export /gm,''),context);
  // The shared house-style helper, loaded the same way the pack's import resolves it.
  vm.runInContext(readFileSync(new URL('../scripts/menu-style.js', import.meta.url), 'utf8').replace(/^import .*;\r?$/gm, '').replace(/^export /gm, ''), context);
  vm.runInContext(source, context);
  return { context, claim, player, forms, queued, messages, get saves() { return saves; } };
}

test('owners can change PvP and visitor interaction while TNT remains forced off', async () => {
  for (const [selection, key] of [[0, 'interact'], [2, 'pvp'], [1, 'tnt']]) {
    const f = fixture([{ selection }]);
    await f.context.manageFlags(f.player, f.claim);
    assert.equal(f.claim.flags[key], key !== 'tnt');
    assert.equal(f.claim.flags.tnt, false);
    assert.equal(f.saves, 1);
  }
});

test('blank welcome is rejected and the invalid draft is retained for correction', async () => {
  const f = fixture([{ formValues: ['   ', 'Goodbye'] }]);
  await f.context.showManageMessagesMenu(f.player, f.claim);
  assert.equal(f.claim.welcomeMessage, 'Welcome home');
  assert.equal(f.saves, 0);
  assert.ok(f.messages.some(message => message.includes('cannot be empty')));
  await f.queued.shift()();
  assert.equal(f.forms[1].fields[0].options.defaultValue, '   ');
  assert.equal(f.forms[1].fields[1].options.defaultValue, 'Goodbye');
});

test('valid welcome saves trimmed text with no mute-entry toggle', async () => {
  const f = fixture([{ formValues: ['  Welcome to our base!  ', ''] }]);
  await f.context.showManageMessagesMenu(f.player, f.claim);
  assert.equal(f.claim.welcomeMessage, 'Welcome to our base!');
  assert.equal(f.saves, 1);
  assert.equal(f.forms[0].fields.length, 2);
});

test('ownership change while a form is open prevents saving', async () => {
  const f = fixture([() => { f.claim.owner = 'New Owner'; return { formValues: ['Unauthorized'] }; }]);
  await f.context.renameClaim(f.player, f.claim);
  assert.equal(f.claim.name, 'Hill House');
  assert.equal(f.saves, 0);
});

test('claim directory works without teleport points and menus have no fast travel', async () => {
  const f = fixture();
  await f.context.showPublishedClaimsList(f.player);
  assert.ok(f.forms[0].buttons.some(button => button.includes('Hill House')));
  await f.context.showClaimEditor(f.player, f.claim);
  await f.context.showPublishedClaimInfo(f.player, f.claim);
  for (const form of f.forms) assert.equal(form.buttons.some(button => /teleport|warp/i.test(button)), false);
  assert.match(f.forms[2].text, /Coordinates:/);
});

const solo = () => ({ team: 0, manager: true, limit: 1 });
function alex() { return { id: 'alex-id', name: 'Alex', isValid: true, location: { x: 50, y: 64, z: 50 }, dimension: { id: 'minecraft:overworld' }, sendMessage() {} }; }

test('transfer asks for a named confirmation before giving the claim away', async () => {
  const f = fixture([{ formValues: [0] }, { selection: 0 }], [alex()]);
  f.context.baseScope = solo;
  await f.context.transferClaimMenu(f.player, f.claim);
  const confirm = f.forms[1];
  assert.equal(confirm.heading, 'Land Claim · Transfer ownership');
  assert.match(confirm.text, /Give .*Hill House.* to .*Alex/);
  assert.equal(confirm.buttons[0], '§cGive claim to Alex§r');
  assert.equal(confirm.buttons[1], 'Cancel');
  assert.equal(f.claim.owner, 'Alex');
  assert.equal(f.saves, 1);
});

test('submitting the recipient picker alone transfers nothing; cancel or close keeps the owner', async () => {
  for (const answer of [{ selection: 1 }, { canceled: true }]) {
    const f = fixture([{ formValues: [0] }, answer], [alex()]);
    f.context.baseScope = solo;
    await f.context.transferClaimMenu(f.player, f.claim);
    assert.equal(f.claim.owner, 'Owner');
    assert.equal(f.saves, 0);
  }
});

test('transfer is rechecked after confirmation: a recipient who left gets nothing', async () => {
  const others = [alex()];
  const f = fixture([{ formValues: [0] }, () => { others.length = 0; return { selection: 0 }; }], others);
  f.context.baseScope = solo;
  await f.context.transferClaimMenu(f.player, f.claim);
  assert.equal(f.claim.owner, 'Owner');
  assert.equal(f.saves, 0);
  assert.ok(f.messages.some(m => m.includes('Nothing was transferred')));
});

test('removing a member needs confirmation and removes the named player, not a stale index', async () => {
  const f = fixture([{ selection: 1 }, { selection: 1 }, () => { f.claim.members.splice(0, 1); return { selection: 0 }; }]);
  f.claim.members = ['Alex', 'Bo'];
  await f.context.manageClaimMembers(f.player, f.claim);
  assert.equal(f.forms[2].heading, 'Land Claim · Remove member');
  assert.equal(f.forms[2].buttons[0], '§cRemove Bo§r');
  assert.deepEqual([...f.claim.members], [], 'Bo removed even though Alex left first');
  assert.equal(f.saves, 1);
});

test('cancelling member removal keeps the member', async () => {
  const f = fixture([{ selection: 1 }, { selection: 0 }, { selection: 1 }]);
  f.claim.members = ['Alex'];
  await f.context.manageClaimMembers(f.player, f.claim);
  assert.deepEqual([...f.claim.members], ['Alex']);
  assert.equal(f.saves, 0);
});

test('banning needs confirmation, and cancelling bans no one', async () => {
  const yes = fixture([{ formValues: [0] }, { selection: 0 }], [alex()]);
  yes.claim.banned = [];
  await yes.context.banPlayerFromList(yes.player, yes.claim);
  assert.equal(yes.forms[1].heading, 'Land Claim · Ban player');
  assert.deepEqual([...yes.claim.banned], ['Alex']);
  const no = fixture([{ formValues: [0] }, { selection: 1 }], [alex()]);
  no.claim.banned = [];
  await no.context.banPlayerFromList(no.player, no.claim);
  assert.deepEqual([...no.claim.banned], []);
  assert.equal(no.saves, 0);
});

test('claim editor colours do not leak and menus avoid dark grey and touch-only wording', async () => {
  const f = fixture();
  await f.context.showClaimEditor(f.player, f.claim);
  assert.match(f.forms[0].text, /Published: §aYes§r/);
  const source = readFileSync(new URL('../scripts/ui-main.js', import.meta.url), 'utf8');
  assert.equal(/§8/.test(source), false);
  assert.equal(/\bTap\b/.test(source), false);
});

test('the member picker removes the name that was shown even if the roster shifts while it is open', async () => {
  const f = fixture([{ selection: 1 }, () => { f.claim.members.splice(0, 1); return { selection: 1 }; }, { selection: 0 }]);
  f.claim.members = ['Alex', 'Bo', 'Cy'];
  await f.context.manageClaimMembers(f.player, f.claim);
  assert.equal(f.forms[2].buttons[0], '§cRemove Bo§r', 'confirmation names the clicked player');
  assert.deepEqual([...f.claim.members], ['Cy']);
});

test('unban resolves the shown name, not a shifted index', async () => {
  const f = fixture([{ selection: 1 }, () => { f.claim.banned.splice(0, 1); return { selection: 1 }; }]);
  f.claim.banned = ['Alex', 'Bo', 'Cy'];
  await f.context.manageClaimBans(f.player, f.claim);
  assert.deepEqual([...f.claim.banned], ['Cy'], 'Bo unbanned; Cy kept');
});
