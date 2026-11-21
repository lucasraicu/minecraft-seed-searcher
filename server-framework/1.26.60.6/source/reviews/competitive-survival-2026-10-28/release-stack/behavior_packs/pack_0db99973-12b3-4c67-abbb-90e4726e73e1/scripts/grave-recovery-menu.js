import { ActionFormData, MessageFormData } from '@minecraft/server-ui';
import { observeGrave, recoverGrave, discardGraveContents } from './grave-recovery.js';

const busy = new Set();
function preview(observations) {
    const lines = observations.flatMap(value => value.contents.map(({item}) =>
        `${item.amount} × ${(item.nameTag || item.typeId).replace(/§./g, '').replace(/[\r\n]/g, ' ')}`));
    return lines.length ? lines.join('\n') : 'This gravestone is empty.';
}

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
        const response = await new ActionFormData().title('Your gravestone')
            .body(`${preview(observations)}\n\nCollect into your inventory. Anything that does not fit stays safely here.`)
            .button('Collect items').button('Remove gravestone and discard remaining items').button('Close').show(player);
        if (response.canceled || response.selection === 2) return;
        // Retain the original observations through both forms so a stale contents
        // preview can never authorize deletion of newly changed items.
        valid();
        if (response.selection === 1) {
            const confirm = await new MessageFormData().title('Permanently discard items?')
                .body(`${preview(observations)}\n\nAll items left in this gravestone will be permanently deleted. This cannot be undone.`)
                .button1('Permanently discard and remove').button2('Keep my gravestone').show(player);
            if (confirm.canceled || confirm.selection !== 0) return;
            valid();
            // Validate ALL observations before the first irreversible deletion.
            for (let i=0; i<graves.length; i++) {
                const fresh=observeGrave(graves[i],player), original=observations[i];
                if (fresh.revision !== original.revision || preview([fresh]) !== preview([original]))
                    throw Error('Grave contents changed. Review the new contents before discarding');
            }
            for (let i=0; i<graves.length; i++) discardGraveContents(graves[i],player,observations[i]);
        } else if (response.selection === 0) {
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
            player.sendMessage(transferred ? `§aRecovered ${transferred} items. Remaining items stay in your grave.` :
                '§eYour inventory has no space for these items. Your grave keeps them safely.');
        } else return;
        const remaining=valid();
        if (remaining.every(value => value.contents.length === 0)) hooks.removeEmpty();
    } catch (error) {
        try { player.sendMessage(`§cGravestone: ${String(error)}`); } catch { }
    } finally { busy.delete(player.id); }
}
