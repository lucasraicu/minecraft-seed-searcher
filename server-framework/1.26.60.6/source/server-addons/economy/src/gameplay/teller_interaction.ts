import { system, PlayerPermissionLevel, type PlayerInteractWithBlockBeforeEvent } from '@minecraft/server';
import type { EconomyPlatform } from './types.js';
import { openTellerMenu } from './teller_ui.js';
import { isRestrictedTellerHeldItem } from '../runtime/teller_interaction.js';

/**
 * Handles v2 teller-window block interactions when aiming through the teller gap
 * or tapping the central pane/counter/verified frame/stair.
 * Returns true only when an authorized teller window hit is matched and scheduled.
 */
export function handleTellerBlockInteraction(
  event: PlayerInteractWithBlockBeforeEvent,
  platform: EconomyPlatform
): boolean {
  try {
    const player = event?.player;
    const block = event?.block;
    if (!player || !player.isValid || !block) return false;
    if ((event as { isFirstEvent?: boolean }).isFirstEvent === false) return false;
    if ((player as { isSneaking?: boolean }).isSneaking === true) return false;
    if (player.playerPermissionLevel === PlayerPermissionLevel.Operator && platform.bank.isMaintenance()) {
      return false;
    }
    if (isRestrictedTellerHeldItem(player, event.itemStack)) return false;

    const match = platform.bank.tellerWindowAt?.(block, player, event.itemStack);
    if (!match) return false;

    event.cancel = true;
    system.run(() => {
      void openTellerMenu(player, platform);
    });
    return true;
  } catch {
    return false;
  }
}
