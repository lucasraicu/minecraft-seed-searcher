/**
 * Operator-only Bedrock entry point for the Preview Town Notifications test pack.
 *
 * Pack UUID: 4d89f353-4a42-4750-8021-cec912d6e602
 *
 * Strictly isolated from production packs, ledger, dynamic properties, and world clock:
 * - No production pack dependencies or registration.
 * - No world.sendMessage broadcasts; sends only to 1 or 2 assigned online test clients.
 * - No dynamic property writes, no scoreboard writes, no item/inventory/combat mutations.
 */

import {
  CommandPermissionLevel,
  CustomCommandSource,
  CustomCommandStatus,
  PlayerPermissionLevel,
  system,
  world,
  type CustomCommandOrigin,
  type CustomCommandResult,
  type Player,
} from '@minecraft/server';
import { ActionFormData, ModalFormData } from '@minecraft/server-ui';
import { buildPreviewGroups } from './preview_cases.js';
import { PreviewNotificationController, type PreviewClientHandle } from './preview_session.js';

export const PREVIEW_PACK_UUID = '4d89f353-4a42-4750-8021-cec912d6e602' as const;

const controller = new PreviewNotificationController(buildPreviewGroups(), {
  schedule: (callback, ticks) => system.runTimeout(callback, ticks),
  clear: (handle) => system.clearRun(handle),
});

let assignedPrimaryId: string | undefined;
let assignedSecondaryId: string | undefined;

function toClientHandle(player: Player): PreviewClientHandle {
  return {
    id: player.id,
    name: player.name,
    get isValid() {
      return player.isValid;
    },
    get isOperator() {
      return player.isValid && player.playerPermissionLevel === PlayerPermissionLevel.Operator;
    },
    sendMessage(text: string) {
      player.sendMessage(text);
    },
    playSound(soundId: string, options?: { readonly volume?: number; readonly pitch?: number }) {
      player.playSound(soundId, options);
    },
  };
}

function findOnlinePlayers(): Player[] {
  try {
    return world.getPlayers().filter((p) => p && p.isValid);
  } catch {
    return [];
  }
}

function syncAssignedClients(operator: Player): void {
  const online = findOnlinePlayers();
  const primaryPlayer =
    (assignedPrimaryId ? online.find((p) => p.id === assignedPrimaryId) : undefined) ?? operator;
  const secondaryPlayer =
    assignedSecondaryId && assignedSecondaryId !== primaryPlayer.id
      ? online.find((p) => p.id === assignedSecondaryId)
      : undefined;

  assignedPrimaryId = primaryPlayer.id;
  assignedSecondaryId = secondaryPlayer?.id;

  controller.assignClients(
    toClientHandle(operator),
    toClientHandle(primaryPlayer),
    secondaryPlayer ? toClientHandle(secondaryPlayer) : undefined
  );
}

async function openClientAssignmentMenu(operator: Player): Promise<void> {
  const online = findOnlinePlayers();
  if (online.length === 0) return;

  const primaryIndex = Math.max(
    0,
    online.findIndex((p) => p.id === (assignedPrimaryId ?? operator.id))
  );
  const secondaryOptions = ['(None — 1 client only)', ...online.map((p) => p.name)];
  const secMatch = assignedSecondaryId
    ? online.findIndex((p) => p.id === assignedSecondaryId)
    : -1;
  const secondaryIndex = secMatch >= 0 ? secMatch + 1 : 0;

  const form = new ModalFormData()
    .title('Preview Test Clients (1–2)')
    .dropdown(
      'Tester A (Primary · receives Tester A private + public)',
      online.map((p) => p.name),
      { defaultValueIndex: primaryIndex }
    )
    .dropdown(
      'Tester B (Optional Secondary · receives Tester B private + public)',
      secondaryOptions,
      { defaultValueIndex: secondaryIndex }
    );

  const response = await form.show(operator);
  if (response.canceled || !response.formValues || !operator.isValid) return;
  if (operator.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;

  const pIdx = Number(response.formValues[0]);
  const sIdx = Number(response.formValues[1]);
  const chosenPrimary = Number.isInteger(pIdx) ? online[pIdx] : operator;
  const chosenSecondary =
    Number.isInteger(sIdx) && sIdx > 0 ? online[sIdx - 1] : undefined;

  assignedPrimaryId = (chosenPrimary ?? operator).id;
  assignedSecondaryId =
    chosenSecondary && chosenSecondary.id !== assignedPrimaryId ? chosenSecondary.id : undefined;

  syncAssignedClients(operator);
}

async function openGroupPickerMenu(operator: Player): Promise<void> {
  const groups = controller.getGroups();
  const form = new ActionFormData()
    .title('Choose Preview Group')
    .body('PREVIEW ONLY — Fixed sample receipts. Select a group to preview:');

  for (let i = 0; i < groups.length; i++) {
    const marker = i === controller.getCurrentGroupIndex() ? ' [Current]' : '';
    form.button(`${i + 1}. ${groups[i].title}${marker}\n§7${groups[i].soundSummary}`);
  }
  form.button('Back');

  const res = await form.show(operator);
  if (res.canceled || res.selection === undefined || !operator.isValid) return;
  if (operator.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;
  if (res.selection >= 0 && res.selection < groups.length) {
    syncAssignedClients(operator);
    controller.playGroup(toClientHandle(operator), res.selection);
  }
}

export async function openPreviewMenu(operator: Player): Promise<void> {
  if (!operator.isValid || operator.playerPermissionLevel !== PlayerPermissionLevel.Operator) {
    try {
      if (operator.isValid) {
        operator.sendMessage('§c[Preview] Operator permission is required for Preview Town Notifications.');
      }
    } catch {
      // Ignore send errors
    }
    return;
  }

  for (let step = 0; step < 30 && operator.isValid; step++) {
    if (operator.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;
    syncAssignedClients(operator);
    const clients = controller.getAssignedClients();
    const groups = controller.getGroups();
    const current = groups[controller.getCurrentGroupIndex()];

    const form = new ActionFormData()
      .title('Preview Town Notifications')
      .body(
        [
          '§d[PREVIEW SESSION — SAMPLE DATA ONLY]',
          'Read-only presentation preview. Live ledger, balances, items, world, and clock are untouched.',
          `Assigned clients (${clients.length}/2): ${clients.map((c) => c.name).join(', ')}`,
          `Current group (${controller.getCurrentGroupIndex() + 1}/${groups.length}): ${current.title}`,
          `Playback: ${controller.isPlayingAll() ? 'Playing all (paced)' : 'Idle'}`,
        ].join('\n')
      )
      .button('Play all\n§7Paced through all groups')
      .button('Replay current group\n§7Send current sample group now')
      .button('Choose group...\n§7Pick one notice group')
      .button('Assign test clients (1–2)\n§7Select assigned testers');

    if (controller.isPlayingAll()) {
      form.button('Stop playback');
    }
    form.button('Close');

    const res = await form.show(operator);
    if (res.canceled || res.selection === undefined || !operator.isValid) return;
    if (operator.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;

    const opHandle = toClientHandle(operator);
    if (res.selection === 0) {
      controller.playAll(opHandle, 60);
      return;
    }
    if (res.selection === 1) {
      controller.replayCurrentGroup(opHandle);
      continue;
    }
    if (res.selection === 2) {
      await openGroupPickerMenu(operator);
      continue;
    }
    if (res.selection === 3) {
      await openClientAssignmentMenu(operator);
      continue;
    }
    if (controller.isPlayingAll() && res.selection === 4) {
      controller.stopPlayAll();
      continue;
    }
    return;
  }
}

system.beforeEvents.startup.subscribe((event) => {
  event.customCommandRegistry.registerCommand(
    {
      name: 'preview:town_notifications',
      description: 'Open Preview Town Notifications (Operator test pack only).',
      permissionLevel: CommandPermissionLevel.GameDirectors,
      cheatsRequired: false,
    },
    (origin: CustomCommandOrigin): CustomCommandResult => {
      if (origin.sourceType !== CustomCommandSource.Entity || !origin.sourceEntity) {
        return {
          status: CustomCommandStatus.Failure,
          message: 'Run /preview:town_notifications as an online Operator.',
        };
      }
      const player = origin.sourceEntity as Player;
      if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) {
        return {
          status: CustomCommandStatus.Failure,
          message: 'Operator permission required.',
        };
      }
      system.run(() => {
        void openPreviewMenu(player);
      });
      return { status: CustomCommandStatus.Success };
    }
  );
});

const chatBefore = (world.beforeEvents as unknown as { chatSend?: { subscribe(fn: (ev: { sender: Player; message: string; cancel: boolean }) => void): void } }).chatSend;
if (typeof chatBefore?.subscribe === 'function') {
  chatBefore.subscribe((event) => {
    if (event.message?.trim().toLowerCase() !== '!previewnotices') return;
    event.cancel = true;
    const sender = event.sender;
    if (!sender?.isValid || sender.playerPermissionLevel !== PlayerPermissionLevel.Operator) {
      system.run(() => {
        try {
          if (sender?.isValid) sender.sendMessage('§c[Preview] Operator permission is required.');
        } catch {}
      });
      return;
    }
    system.run(() => {
      void openPreviewMenu(sender);
    });
  });
}
