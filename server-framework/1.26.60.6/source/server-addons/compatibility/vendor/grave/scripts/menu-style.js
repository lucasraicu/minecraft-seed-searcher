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

/** spec: { area, screen?, body?: string[], buttons: [{id,label,role?,detail?,icon?}], exit?: 'back'|'close'|'none', pager?: {page,pages} } */
export function buildMenu(spec) {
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
export async function showMenu(player, spec) {
    const { form, ids } = buildMenu(spec);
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
/** 'confirmed' only for an explicit press of the confirm button. */
export async function showConfirm(player, spec) {
    const response = await buildConfirm(spec).show(player);
    if (response.canceled || response.selection === undefined) return cancelKind(response) === 'busy' ? 'busy' : 'cancelled';
    return response.selection === 0 ? 'confirmed' : 'cancelled';
}
