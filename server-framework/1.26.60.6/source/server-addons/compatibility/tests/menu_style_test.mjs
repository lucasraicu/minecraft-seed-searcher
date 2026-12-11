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
    const vendor = new URL('../vendor/', import.meta.url);
    for (const name of ['menu-style.js', 'custom-menus.js']) {
        const want = fs.readFileSync(new URL(`../shared/${name}`, import.meta.url), 'utf8');
        for (const pack of fs.readdirSync(vendor)) {
            const copy = new URL(`${pack}/scripts/${name}`, vendor);
            if (fs.existsSync(copy)) assert.equal(fs.readFileSync(copy, 'utf8'), want, `${pack} ${name} copy is stale`);
        }
    }
    // Packs that render custom menus carry both helpers.
    for (const pack of ['grave', 'landclaim'])
        for (const name of ['menu-style.js', 'custom-menus.js']) assert.ok(fs.existsSync(new URL(`${pack}/scripts/${name}`, vendor)), `${pack} lacks ${name}`);
});

// Part B: constants must equal Economy's src/gameplay/ui/menu.ts, which its RP layouts use.
const economyMenu = fs.readFileSync(new URL('../../economy/src/gameplay/ui/menu.ts', import.meta.url), 'utf8');
function economyConstant(name) {
    const match = economyMenu.match(new RegExp(`export const ${name}=([\\s\\S]*?)(?: as const)?;\\n`));
    assert.ok(match, `menu.ts defines ${name}`);
    return Function(`return (${match[1]});`)();
}
const switchHelper = uri(`const b=globalThis.__switchBoard;export const world={get scoreboard(){if(b.throws)throw Error('unavailable');
 return {getObjective:id=>b.objectives.get(id)};}};`);
const board = { objectives: new Map(), throws: false };
globalThis.__switchBoard = board;
const switches = await import(uri(fs.readFileSync(new URL('../shared/custom-menus.js', import.meta.url), 'utf8').replace("'@minecraft/server'", JSON.stringify(switchHelper))));

test('custom UI constants match Economy exactly', () => {
    for (const name of ['MARKER_PREFIX', 'LAYOUT_MARKERS', 'AREAS', 'FOOTER_TAG', 'SLOT', 'GRID_CARDS', 'HEADER_MAX', 'TITLE_MAX', 'LABEL_MAX', 'PAGE_SIZE'])
        assert.deepEqual(JSON.parse(JSON.stringify(menu[name])), economyConstant(name), name);
    assert.equal(switches.SWITCH_OBJECTIVE, economyConstant('SWITCH_OBJECTIVE'));
    assert.equal(switches.SWITCH_PARTICIPANT, economyConstant('SWITCH_PARTICIPANT'));
});

test('switch reader: only score 1 is on; missing objective, participant, other values or errors are off', () => {
    const scores = new Map();
    const objective = { getScore: p => { if (p !== 'custom_menus') throw Error('wrong participant'); if (scores.has('throw')) throw Error('gone'); return scores.get(p); } };
    board.objectives.clear(); board.throws = false;
    assert.equal(switches.customMenusEnabled(), false, 'no objective');
    board.objectives.set('economy_ui', objective);
    assert.equal(switches.customMenusEnabled(), false, 'no participant');
    for (const [value, want] of [[0, false], [2, false], [-1, false], [1, true]]) { scores.set('custom_menus', value); assert.equal(switches.customMenusEnabled(), want, String(value)); }
    scores.set('throw', 1); assert.equal(switches.customMenusEnabled(), false, 'getScore throws');
    scores.delete('throw'); board.throws = true; assert.equal(switches.customMenusEnabled(), false, 'scoreboard throws');
    assert.equal(switches.customMenusEnabled(undefined), false, 'no world');
    board.throws = false; board.objectives.clear();
});

test('custom builders: marker, fixed slots, hint only on, ids by slot; off output unchanged', () => {
    const spec = { area: 'Hill House', theme: 'claims', summary: { caption: 'Team base', headline: 'Private' }, pager: { page: 1, pages: 3 },
        buttons: [{ id: 'boundary', label: 'Show boundary', hint: 'Preview the outline' }, { id: 'release', label: 'Release base', role: 'destructive' }] };
    const off = menu.buildMenu(spec);
    assert.equal(off.form.titleText, 'Hill House');
    assert.deepEqual(off.form.buttons.map(b => b.text), ['Show boundary', '§cRelease base§r', 'Previous page', 'Next page', 'Back']);
    assert.deepEqual(off.ids, ['boundary', 'release', 'previous', 'next', 'exit']);
    const on = menu.buildMenu(spec, true);
    assert.equal(on.form.titleText, menu.LAYOUT_MARKERS.list + menu.AREAS.claims.token + '§6LAND CLAIM§r  Hill House');
    assert.deepEqual(on.form.buttons.map(b => b.text), [menu.FOOTER_TAG + 'Back', menu.FOOTER_TAG + 'Previous page', menu.FOOTER_TAG + 'Next page',
        menu.FOOTER_TAG + 'Page 2 of 3', '', 'Show boundary\n§7Preview the outline§r', '§cRelease base§r']);
    assert.deepEqual(Array.from(on.ids.slice(0, 7)), ['exit', 'previous', 'next', undefined, undefined, 'boundary', 'release']);
    assert.equal(on.form.bodyText, '§7Team base§r\n§ePrivate§r');
    const none = menu.buildMenu({ area: 'A', exit: 'none', buttons: [] }, true);
    assert.deepEqual(none.form.buttons.map(b => b.text), ['', '', '', '', '']);assert.ok(Array.from(none.ids).every(id => id === undefined));
    assert.equal(menu.modalTitle('Rename Claim', undefined, 'claims', false), 'Rename Claim');
    assert.equal(menu.modalTitle('Rename Claim', undefined, 'claims', true), menu.LAYOUT_MARKERS.modal + menu.AREAS.claims.token + '§6LAND CLAIM§r  Rename Claim');
});

test('custom confirm: only the action slot confirms; stock confirm unchanged', async () => {
    const spec = { area: 'Land Claim', screen: 'Release claim', lines: ['Release Hill House?', 'Anyone can build.'], confirmLabel: 'Release claim', destructive: true, theme: 'claims' };
    const stock = menu.buildConfirmForm(spec);
    assert.equal(stock.confirmIndex, 0);assert.equal(stock.form.titleText, 'Land Claim · Release claim');assert.equal(stock.form.btn1, '§cRelease claim§r');
    const custom = menu.buildConfirmForm(spec, true);
    assert.equal(custom.confirmIndex, menu.SLOT.action);
    assert.ok(custom.form.titleText.startsWith(menu.LAYOUT_MARKERS.confirm + menu.AREAS.claims.token));
    assert.deepEqual(custom.form.buttons.map(b => b.text), [menu.FOOTER_TAG + 'Cancel', '', '', '', menu.FOOTER_TAG + '§cRelease claim§r', 'Release Hill House?', 'Anyone can build.']);
    for (const [response, want] of [[{ selection: 4 }, 'confirmed'], [{ selection: 0 }, 'cancelled'], [{ selection: 5 }, 'cancelled'], [{ canceled: true }, 'cancelled']]) {
        ui.next = response; assert.equal(await menu.showConfirm({}, spec, true), want);
    }
    ui.next = { selection: 0 }; assert.equal(await menu.showConfirm({}, spec), 'confirmed', 'stock index 0 still confirms when off');
});

test('grid: primary in the footer, cards padded to six, destructive cards tinted, too many falls back to list', () => {
    const grid = menu.buildMenu({ area: 'Gravestone', theme: 'grave', layout: 'grid', exit: 'close', buttons: [
        { id: 'collect', label: 'Collect items', role: 'primary' }, { id: 'view', label: 'Diamond', detail: '3 items' }, { id: 'discard', label: 'Remove gravestone', role: 'destructive' }] }, true);
    assert.ok(grid.form.titleText.startsWith(menu.LAYOUT_MARKERS.grid));
    assert.equal(grid.form.buttons.length, menu.SLOT.content + menu.GRID_CARDS);
    assert.equal(grid.ids[menu.SLOT.action], 'collect');assert.equal(grid.form.buttons[0].text, menu.FOOTER_TAG + 'Close');
    assert.deepEqual(grid.form.buttons.slice(5, 7).map(b => b.text), ['Diamond\n§e3 items§r', '§cRemove gravestone§r']);
    const many = menu.buildMenu({ area: 'A', layout: 'grid', buttons: Array.from({ length: 7 }, (_, i) => ({ id: 'x' + i, label: 'X' })) }, true);
    assert.ok(many.form.titleText.startsWith(menu.LAYOUT_MARKERS.list));
});
