import {system, type Player} from '@minecraft/server';
import {afterMenuInventoryChange} from '../../../compatibility/shared/menu-inventory.js';

export function changeMenuInventory<T>(player: Player, change: (afterTransfer: () => void) => T): Promise<Awaited<T>> {
  return afterMenuInventoryChange(player, callback => system.runTimeout(callback, 1), change);
}
