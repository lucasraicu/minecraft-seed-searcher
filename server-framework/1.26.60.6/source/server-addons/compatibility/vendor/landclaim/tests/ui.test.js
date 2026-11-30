import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

function fixture(responses = []) {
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
    ALL_DATA: { claims: [claim] }, world: { getPlayers: () => [player], getDimension: id => ({ id }) },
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
