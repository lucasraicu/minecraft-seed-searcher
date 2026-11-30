import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Same expectations as economy/tests/gameplay/menu_test.ts, so vendor menus match Economy's.
const uri = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const ui = { next: undefined };
globalThis.__menuStyleUI = ui;
const forms = uri(`const ui=globalThis.__menuStyleUI;
class Form{constructor(){this.buttons=[];}title(t){this.titleText=t;return this;}body(b){this.bodyText=b;return this;}
 button(text,icon){this.buttons.push({text,icon});return this;}button1(b){this.btn1=b;return this;}button2(b){this.btn2=b;return this;}
 async show(){return ui.next;}}
export class ActionFormData extends Form{}
export class MessageFormData extends Form{}
export const FormCancelationReason={UserBusy:'UserBusy',UserClosed:'UserClosed'};`);
const canonical = new URL('../shared/menu-style.js', import.meta.url);
const menu = await import(uri(fs.readFileSync(canonical, 'utf8').replace("'@minecraft/server-ui'", JSON.stringify(forms))));

test('titles, text helpers and item names', () => {
    assert.equal(menu.menuTitle('Gravestone', 'Recover'), 'Gravestone · Recover');
    assert.equal(menu.menuTitle('§6Bank'), 'Bank');
    assert.equal(Array.from(menu.menuTitle('Central Bank Administration', 'Pending Quarantined Incidents')).length, menu.TITLE_MAX);
    assert.equal(menu.plain('§cBad\u0000 name§r'), 'Bad name');
    assert.equal(menu.truncate('Diamond Sword of Doom', 10), 'Diamond S…');
    assert.equal(menu.tone('error', 'No'), '§cNo§r');
    assert.equal(menu.friendlyItemName('minecraft:iron_ingot'), 'Iron Ingot');
    assert.equal(menu.itemLabel({ typeId: 'minecraft:iron_ingot' }), 'Iron Ingot');
    assert.equal(menu.itemLabel({ typeId: 'minecraft:diamond_sword', nameTag: '§bExcalibur' }), 'Excalibur');
});

test('button order, exit and paging match Economy', () => {
    const { form, ids } = menu.buildMenu({ area: 'Gravestone', screen: 'Recover', buttons: [
        { id: 'discard', label: 'Remove gravestone', role: 'destructive' },
        { id: 'view', label: 'View contents (23)' },
        { id: 'collect', label: 'Collect items', role: 'primary' },
    ] });
    assert.deepEqual(ids, ['collect', 'view', 'discard', 'exit']);
    assert.deepEqual(form.buttons.map(b => b.text), ['Collect items', 'View contents (23)', '§cRemove gravestone§r', 'Back']);
    assert.deepEqual(menu.buildMenu({ area: 'A', buttons: [], pager: { page: 1, pages: 3 } }).ids, ['previous', 'next', 'exit']);
    assert.equal(menu.buildMenu({ area: 'A', buttons: [], exit: 'close' }).form.buttons.at(-1).text, 'Close');
    assert.deepEqual(menu.paginate(Array.from({ length: 19 }, (_, i) => i), 99).items, [16, 17, 18]);
});

test('show and confirm results', async () => {
    ui.next = { selection: 0 };
    assert.deepEqual(await menu.showMenu({}, { area: 'A', buttons: [{ id: 'one', label: 'One' }] }), { kind: 'selected', id: 'one' });
    ui.next = { canceled: true, cancelationReason: 'UserBusy' };
    assert.deepEqual(await menu.showMenu({}, { area: 'A', buttons: [] }), { kind: 'busy' });
    const spec = { area: 'Land Claim', screen: 'Transfer ownership', lines: ['Give Spawn Farm to Alex?'], confirmLabel: 'Give claim to Alex', destructive: true };
    assert.equal(menu.buildConfirm(spec).btn1, '§cGive claim to Alex§r');
    for (const [response, want] of [[{ selection: 0 }, 'confirmed'], [{ selection: 1 }, 'cancelled'], [{ canceled: true }, 'cancelled']]) {
        ui.next = response;
        assert.equal(await menu.showConfirm({}, spec), want);
    }
});

test('vendor copies of the menu helper stay identical to the canonical file', () => {
    const want = fs.readFileSync(canonical, 'utf8');
    const vendor = new URL('../vendor/', import.meta.url);
    for (const pack of fs.readdirSync(vendor)) {
        const copy = new URL(`${pack}/scripts/menu-style.js`, vendor);
        if (fs.existsSync(copy)) assert.equal(fs.readFileSync(copy, 'utf8'), want, `${pack} copy is stale`);
    }
});
