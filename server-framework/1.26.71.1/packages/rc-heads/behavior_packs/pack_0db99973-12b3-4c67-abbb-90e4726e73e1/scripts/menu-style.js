// House-style menu helper for vendor packs (STYLE.md).
//
// Canonical copy. Vendor packs that build menus get an identical copy in their
// scripts/ folder; tests/menu_style_test.mjs keeps copies in sync and checks the
// same outputs as Economy's src/gameplay/ui/menu.ts, so every pack looks the same.
import { ActionFormData, MessageFormData, FormCancelationReason } from '@minecraft/server-ui';

export const TONE = Object.freeze({ success: '§a', warning: '§6', error: '§c', value: '§e', muted: '§7', text: '§f' });
export const WORDS = Object.freeze({ back: 'Back', close: 'Close', cancel: 'Cancel', next: 'Next page', previous: 'Previous page' });
export const PAGE_SIZE = 8;
export const TITLE_MAX = 32;
export const LABEL_MAX = 28;

export function tone(kind, text) { return `${TONE[kind]}${text}§r`; }
export function plain(text) { return String(text).replace(/§./g, '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim(); }
export function truncate(text, max) { const chars = Array.from(text); return chars.length <= max ? text : chars.slice(0, Math.max(1, max - 1)).join('') + '…'; }
export function menuTitle(area, screen) {
    const a = plain(area), s = screen ? plain(screen) : '';
    return truncate(s ? `${a} · ${s}` : a, TITLE_MAX);
}
/** "minecraft:iron_ingot" → "Iron Ingot". Use the item's nameTag first when it has one. */
export function friendlyItemName(typeId) {
    return String(typeId).replace(/^[^:]+:/, '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}
export function itemLabel(item) { return item?.nameTag ? plain(item.nameTag) : friendlyItemName(item?.typeId ?? 'item'); }

const ROLE_ORDER = { primary: 0, secondary: 1, destructive: 2 };
export function orderButtons(buttons) {
    return buttons.map((b, i) => ({ b, i }))
        .sort((x, y) => ROLE_ORDER[x.b.role ?? 'secondary'] - ROLE_ORDER[y.b.role ?? 'secondary'] || x.i - y.i)
        .map(x => x.b);
}
export function buttonText(button) {
    const label = truncate(plain(button.label), LABEL_MAX);
    const head = button.role === 'destructive' ? tone('error', label) : label;
    return button.detail ? `${head}\n${tone('muted', truncate(plain(button.detail), LABEL_MAX + 8))}` : head;
}
export function paginate(items, page, size = PAGE_SIZE) {
    const pages = Math.max(1, Math.ceil(items.length / size)), p = Math.min(Math.max(0, Math.floor(page) || 0), pages - 1);
    return { items: items.slice(p * size, p * size + size), page: p, pages, hasPrevious: p > 0, hasNext: p < pages - 1 };
}

/**
 * Part B custom form UI, the same conventions as Economy's src/gameplay/ui/menu.ts (constants
 * checked by tests/menu_style_test.mjs). Economy's resource pack renders marked titles; callers
 * pass custom = customMenusEnabled() and off means every form below is the stock window.
 */
export const MARKER_PREFIX = '§r§2§6';
export const LAYOUT_MARKERS = Object.freeze({ grid: '§r§2§6§a§r', list: '§r§2§6§b§r', confirm: '§r§2§6§c§r', modal: '§r§2§6§d§r', profile: '§r§2§6§e§r', hero: '§r§2§6§f§r' });
export const AREAS = Object.freeze({
    bank: { token: '§r§2§9§a§r', caption: 'Central Bank', icon: 'textures/items/gold_ingot' },
    market: { token: '§r§2§9§b§r', caption: 'Market', icon: 'textures/items/emerald' },
    requests: { token: '§r§2§9§c§r', caption: 'Item Requests', icon: 'textures/items/map_empty' },
    bounties: { token: '§r§2§9§d§r', caption: 'Bounties', icon: 'textures/items/compass_item' },
    grave: { token: '§r§2§9§e§r', caption: 'Gravestone', icon: 'textures/blocks/chest_front' },
    teams: { token: '§r§2§9§f§r', caption: 'Teams', icon: 'textures/items/paper' },
    profiles: { token: '§r§2§9§1§r', caption: 'Profiles', icon: 'textures/items/book_written' },
    crown: { token: '§r§2§9§3§r', caption: 'Crown & Lottery', icon: 'textures/items/gold_nugget' },
    arena: { token: '§r§2§9§4§r', caption: 'Colosseum', icon: 'textures/items/gold_sword' },
    town: { token: '§r§2§9§5§r', caption: 'Central Town', icon: 'textures/items/book_normal' },
    claims: { token: '§r§2§9§6§r', caption: 'Land Claim', icon: 'textures/items/map_filled' },
});
export const FOOTER_TAG = '§r§2§7§r';
export const SLOT = Object.freeze({ exit: 0, previous: 1, next: 2, page: 3, action: 4, content: 5 });
export const GRID_CARDS = 6;
export const HEADER_MAX = 40;

/** Marked title: layout marker, area token, then the visible "CAPTION  Screen" header. */
export function markedTitle(layout, area, screen, key = 'town') {
    const name = truncate(plain(screen || area), HEADER_MAX);
    return `${LAYOUT_MARKERS[layout]}${AREAS[key].token}${tone('warning', AREAS[key].caption.toUpperCase())}  ${name}`;
}
/** ModalFormData title: `stockTitle` unchanged when off; native inputs inside the frame when on. */
export function modalTitle(stockTitle, screen, theme, custom = false) {
    return custom ? markedTitle('modal', stockTitle, screen ?? stockTitle, theme) : stockTitle;
}
function summaryText(summary) {
    return [tone('muted', plain(summary.caption)), tone('value', plain(summary.headline)), ...(summary.note ? [plain(summary.note)] : [])].join('\n');
}
function footer(label) { return label ? FOOTER_TAG + label : ''; }
/** Grid card: name, then the count line; destructive cards keep §c so the RP tints them. */
export function cardText(button) {
    const label = truncate(plain(button.label), LABEL_MAX), head = button.role === 'destructive' ? tone('error', label) : label;
    return button.detail ? `${head}\n${tone('value', truncate(plain(button.detail), LABEL_MAX))}` : head;
}
function buildCustomMenu(spec) {
    const firstPrimary = spec.buttons.find(b => b.role === 'primary');
    const cards = spec.buttons.filter(b => b !== firstPrimary);
    const grid = spec.layout === 'grid' && cards.length <= GRID_CARDS;
    const form = new ActionFormData().title(markedTitle(grid ? 'grid' : 'list', spec.area, spec.screen, spec.theme ?? 'town'));
    const body = spec.summary ? summaryText(spec.summary) : (spec.body ?? []).join('\n');
    if (body) form.body(body);
    const exit = spec.exit ?? 'back', pager = spec.pager, paged = !!pager && pager.pages > 1;
    const hasPrevious = paged && pager.page > 0, hasNext = paged && pager.page < pager.pages - 1;
    const slots = [
        [exit === 'none' ? '' : footer(exit === 'close' ? WORDS.close : WORDS.back), 'exit'],
        [hasPrevious ? footer(WORDS.previous) : '', 'previous'],
        [hasNext ? footer(WORDS.next) : '', 'next'],
        [paged ? footer(`Page ${pager.page + 1} of ${pager.pages}`) : '', undefined],
        [grid && firstPrimary ? footer(truncate(plain(firstPrimary.label), LABEL_MAX)) : '', firstPrimary?.id],
    ];
    const ids = [];
    const add = (text, id, icon) => { form.button(text, icon); ids.length++; if (text && id !== undefined) ids[ids.length - 1] = id; };
    for (const [text, id] of slots) add(text, id);
    // hint: custom-only second line (the stock window keeps its own wording).
    const content = (grid ? cards : orderButtons(spec.buttons)).map(b => b.hint ? { ...b, detail: b.hint } : b);
    for (const b of content) add(grid ? cardText(b) : buttonText(b), b.id, b.icon ?? 'textures/items/paper');
    if (grid) for (let i = content.length; i < GRID_CARDS; i++) add('', undefined);
    return { form, ids };
}

/**
 * spec: { area, screen?, body?: string[], buttons: [{id,label,role?,detail?,icon?}], exit?: 'back'|'close'|'none', pager?: {page,pages},
 *   custom UI only: layout?: 'list'|'grid', summary?: {caption,headline,note?}, theme?: area key, buttons[].hint? }
 */
export function buildMenu(spec, custom = false) {
    if (custom) return buildCustomMenu(spec);
    const form = new ActionFormData().title(menuTitle(spec.area, spec.screen));
    const fullTitle=[spec.area,spec.screen].filter(Boolean).map(plain).join(' · ');
    const body=[...(Array.from(fullTitle).length>TITLE_MAX?[fullTitle]:[]),...(spec.body??[])];
    if (spec.pager && spec.pager.pages > 1) body.push(tone('muted', `Page ${spec.pager.page + 1} of ${spec.pager.pages}`));
    for (const b of spec.buttons) {
        const label = plain(b.label), detail = b.detail ? plain(b.detail) : '';
        if (Array.from(label).length > LABEL_MAX || Array.from(detail).length > LABEL_MAX + 8)
            body.push(detail ? `${label} · ${detail}` : label);
    }
    if (body.length) form.body(body.join('\n'));
    const ids = [];
    for (const b of orderButtons(spec.buttons)) { form.button(buttonText(b), b.icon ?? 'textures/items/paper'); ids.push(b.id); }
    if (spec.pager && spec.pager.page > 0) { form.button(WORDS.previous, 'textures/ui/arrow_left'); ids.push('previous'); }
    if (spec.pager && spec.pager.page < spec.pager.pages - 1) { form.button(WORDS.next, 'textures/ui/arrow_right'); ids.push('next'); }
    const exit = spec.exit ?? 'back';
    if (exit !== 'none') { form.button(exit === 'close' ? WORDS.close : WORDS.back, exit === 'close' ? 'textures/ui/cancel' : 'textures/ui/arrow_left'); ids.push('exit'); }
    return { form, ids };
}
function cancelKind(response) {
    return FormCancelationReason && response.cancelationReason === FormCancelationReason.UserBusy ? 'busy' : 'closed';
}
/** Resolves {kind:'selected', id} | {kind:'closed'} | {kind:'busy'}. The Back/Close button is id 'exit'. */
export async function showMenu(player, spec, custom = false) {
    const { form, ids } = buildMenu(spec, custom);
    const response = await form.show(player);
    if (response.canceled || response.selection === undefined) return { kind: cancelKind(response) };
    const id = ids[response.selection];
    return id === undefined ? { kind: 'closed' } : { kind: 'selected', id };
}
/** spec: { area, screen, lines: string[], confirmLabel, cancelLabel?, destructive? } */
export function buildConfirm(spec) {
    const fullTitle=[spec.area,spec.screen].filter(Boolean).map(plain).join(' · ');
    const action=plain(spec.confirmLabel),cancel=plain(spec.cancelLabel??WORDS.cancel);
    const label=truncate(action,LABEL_MAX),cancelLabel=truncate(cancel,LABEL_MAX);
    const lines=[...(Array.from(fullTitle).length>TITLE_MAX?[fullTitle]:[]),...spec.lines];
    if(label!==action)lines.push(action);
    if(cancelLabel!==cancel)lines.push(cancel);
    return new MessageFormData().title(menuTitle(spec.area,spec.screen)).body(lines.join('\n'))
        .button1(spec.destructive?tone('error',label):label).button2(cancelLabel);
}
/**
 * Confirm dialog and the one selection that confirms. Off: the stock MessageFormData (button1 = 0).
 * On: an ActionFormData with Cancel in SLOT.exit, the action in SLOT.action and the lines as
 * display-only rows, so B/Back, closing and stray rows can never confirm.
 * spec adds (custom only): summary?, facts?: [label, value][], theme?
 */
export function buildConfirmForm(spec, custom = false) {
    if (!custom) return { form: buildConfirm(spec), confirmIndex: 0 };
    const form = new ActionFormData().title(markedTitle('confirm', spec.area, spec.screen, spec.theme ?? 'town'));
    form.body(summaryText(spec.summary ?? { caption: spec.screen || spec.area, headline: spec.confirmLabel }));
    const action = truncate(plain(spec.confirmLabel), LABEL_MAX), cancel = truncate(plain(spec.cancelLabel ?? WORDS.cancel), LABEL_MAX);
    form.button(footer(cancel)); form.button(''); form.button(''); form.button('');
    form.button(footer(spec.destructive ? tone('error', action) : action));
    if (spec.facts) for (const [label, value] of spec.facts) form.button(`${tone('muted', truncate(plain(label), LABEL_MAX))}\n${truncate(plain(value), LABEL_MAX + 8)}`);
    else for (const line of spec.lines.flatMap(text => text.split('\n'))) if (line.trim()) form.button(line);
    return { form, confirmIndex: SLOT.action };
}
/** 'confirmed' only for an explicit press of the confirm button. */
export async function showConfirm(player, spec, custom = false) {
    const { form, confirmIndex } = buildConfirmForm(spec, custom);
    const response = await form.show(player);
    if (response.canceled || response.selection === undefined) return cancelKind(response) === 'busy' ? 'busy' : 'cancelled';
    return response.selection === confirmIndex ? 'confirmed' : 'cancelled';
}
