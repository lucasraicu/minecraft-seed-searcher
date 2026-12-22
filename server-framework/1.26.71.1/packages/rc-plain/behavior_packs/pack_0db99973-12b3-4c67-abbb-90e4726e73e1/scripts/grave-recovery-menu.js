import { system } from '@minecraft/server';
import { afterMenuInventoryChange } from './menu-inventory.js';
import { observeGrave, recoverGrave, discardGraveContents } from './grave-recovery.js';
import { buildConfirmForm, buildMenu, itemLabel, paginate, tone } from './menu-style.js';

const busy = new Set();
function preview(observations) {
    const lines = observations.flatMap(value => value.contents.map(({item}) =>
        `${item.amount} × ${(item.nameTag || item.typeId).replace(/§./g, '').replace(/[\r\n]/g, ' ')}`));
    return lines.length ? lines.join('\n') : 'This gravestone is empty.';
}
// What players read: item names, not IDs. preview() above stays the exact snapshot
// compared before any discard, so its format must not change.
function rows(observations) {
    return observations.flatMap(value => value.contents.map(({item}) => `${item.amount} × ${itemLabel(item)}`));
}
function itemCount(observations) {
    return observations.reduce((sum, value) => sum + value.contents.reduce((n, {item}) => n + item.amount, 0), 0);
}
async function showContents(player, observations) {
    const all = rows(observations);
    let page = 0;
    for (let step = 0; step < 100; step++) {
        const view = paginate(all, page);
        const { form, ids } = buildMenu({ area: 'Gravestone', screen: 'Contents', buttons: [],
            body: view.items.length ? view.items : ['This gravestone is empty.'], pager: { page: view.page, pages: view.pages } });
        const response = await form.show(player);
        const id = response.canceled ? 'exit' : ids[response.selection];
        if (id === 'previous') page = view.page - 1;
        else if (id === 'next') page = view.page + 1;
        else return;
    }
}

const RECOVER_TEXT = "Collect puts them in your inventory. Anything that doesn't fit stays safe here.";

export async function openGraveRecovery(player, block, graves, hooks) {
    if (busy.has(player.id)) return;
    busy.add(player.id);
    const valid = () => {
        if (player.isValid === false || player.dimension.id !== block.dimension.id ||
            Math.hypot(player.location.x-block.location.x, player.location.y-block.location.y,
                player.location.z-block.location.z) > 6) throw Error('Return to your gravestone to continue');
        const current = hooks.getGraves();
        if (current.length !== graves.length || !graves.every(grave => current.some(value => value.id === grave.id)))
            throw Error('Gravestone changed. Open it again');
        return graves.map(grave => observeGrave(grave, player));
    };
    try {
        const observations = valid();
        const count = itemCount(observations), stacks = rows(observations).length;
        let choice;
        for (let step = 0; step < 100 && choice === undefined; step++) {
            const { form, ids } = buildMenu({ area: 'Gravestone', screen: 'Recover', exit: 'close',
                body: [count ? `${tone('value', `${count} items`)} in ${stacks} ${stacks === 1 ? 'stack' : 'stacks'}.` : 'This gravestone is empty.',
                    RECOVER_TEXT],
                buttons: [
                    { id: 'collect', label: 'Collect items', role: 'primary' },
                    { id: 'view', label: `View contents (${stacks})` },
                    { id: 'discard', label: 'Remove gravestone', role: 'destructive' },
                ] });
            const response = await form.show(player);
            const id = response.canceled ? 'exit' : ids[response.selection];
            if (id === 'view') { await showContents(player, observations); valid(); continue; }
            if (id === 'discard') {
                valid();
                const listed = rows(observations), shown = listed.slice(0, 5);
                if (listed.length > shown.length) shown.push(tone('muted', `…and ${listed.length - shown.length} more (see View contents)`));
                const dialog = buildConfirmForm({ area: 'Gravestone', screen: 'Discard items', destructive: true,
                    lines: [`Permanently delete ${tone('value', `${count} items`)} and remove this gravestone?`, ...shown, tone('error', 'This cannot be undone.')],
                    confirmLabel: `Discard ${count} items`, cancelLabel: 'Keep my gravestone' });
                const confirm = await dialog.form.show(player);
                if (confirm.canceled) return;
                // "Keep my gravestone" goes back to the recovery screen to review contents.
                if (confirm.selection !== dialog.confirmIndex) { valid(); continue; }
            }
            choice = id ?? 'exit';
        }
        if (choice === undefined || choice === 'exit') return;
        const response = { selection: choice === 'collect' ? 0 : 1 };
        // Retain the original observations through both forms so a stale contents
        // preview can never authorize deletion of newly changed items.
        valid();
        if (response.selection === 1) {
            // Confirmed in the loop above; recheck against the original snapshot below.
            // Validate ALL observations before the first irreversible deletion.
            const liveSnapshots = [];
            for (let i=0; i<graves.length; i++) {
                const fresh=observeGrave(graves[i],player), original=observations[i];
                if (fresh.revision !== original.revision || preview([fresh]) !== preview([original]))
                    throw Error('Grave contents changed. Review the new contents before discarding');
                liveSnapshots.push(fresh);
            }
            const discarded = itemCount(liveSnapshots);
            for (let i=0; i<graves.length; i++) discardGraveContents(graves[i],player,observations[i]);
            player.sendMessage(discarded
                ? `§eDiscarded ${discarded} item${discarded === 1 ? '' : 's'} from your grave.`
                : '§aEmpty gravestone cleared.');
        } else if (response.selection === 0) {
            await afterMenuInventoryChange(player, callback => system.runTimeout(callback, 1), () => {
                valid();
                let transferred = 0;
                for (let i=0; i<graves.length; i++) {
                    const result=recoverGrave(graves[i],player,observations[i]);
                    transferred+=result.transferred;
                    if(result.transferred>0){
                        const stored=graves[i].getComponent('inventory').container;
                        const slots=observations[i].contents.filter(({slot,item})=>
                            (stored.getItem(slot)?.amount ?? 0)<item.amount).length;
                        hooks.retrieved(graves[i],result.transferred,slots);
                    }
                }
                const remainingCount = itemCount(valid());
                if (!transferred) {
                    player.sendMessage('§eYour inventory has no space for these items. Your grave keeps them safely.');
                } else if (remainingCount > 0) {
                    player.sendMessage(`§aRecovered ${transferred} item${transferred === 1 ? '' : 's'}. Remaining ${remainingCount} stay in your grave.`);
                } else {
                    player.sendMessage(`§aRecovered ${transferred} item${transferred === 1 ? '' : 's'}. Gravestone is now empty.`);
                }
            }, 'central_town/grave_inventory_refresh');
        } else return;
        const remaining=valid();
        if (remaining.every(value => value.contents.length === 0)) hooks.removeEmpty();
    } catch (error) {
        try { player.sendMessage(`§cGravestone: ${String(error)}`); } catch { }
    } finally { busy.delete(player.id); }
}
