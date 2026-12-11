import { openBufferReturns } from './restock_ui.js';
import { playTransactionSuccessFeedback } from './transaction_feedback.js';
import { showMenu, showConfirm, tone, type MenuButton } from './ui/menu.js';
import type { Player } from '@minecraft/server';
import type { EconomyPlatform } from './types.js';
import { BANK_LAYOUT } from '../runtime/layout.js';
import { requireBankAccess } from './bank_access.js';
import { SessionManager } from './validation.js';

/** Called inside the teller's existing session; every confirmation is revalidated. */
export async function openPlayerServicesMenu(player: Player, platform: EconomyPlatform): Promise<boolean> {
  const services = platform.services;
  if (!services) {
    player.sendMessage('§cPlayer services are unavailable.');
    return false;
  }
  const account = platform.account(player);
  const token = SessionManager.token(player);
  const valid = () =>
    player.isValid &&
    (token === undefined || SessionManager.isCurrent(player, token)) &&
    platform.account(player) === account &&
    platform.bank.canUseTeller(player) &&
    requireBankAccess(player, platform);
  if (!valid()) return false;
  try {
    const binding = services.binding(account);
    const stall = binding ? platform.engine.getLedger().stalls.get(binding.stallId) : undefined;
    const marketOpen = stall?.status === 'ACTIVE';
    const tier = stall?.tier ?? binding?.marketTier ?? 0;
    const requestTier = binding?.requestTier ?? 0;
    const balance = platform.engine.getAccount(account)?.coins ?? 0;
    const registry = services.registry();
    const hasFreeColumn = registry
      ? registry.columns.some(c => !services.bindings().some(b => b.columnId === c.columnId))
      : false;

    const storageLine = binding
      ? `Assigned storage: ${tone('value', binding.columnId)}`
      : !registry
        ? 'Storage: awaiting operator registration'
        : hasFreeColumn
          ? 'Storage: assigned exclusively on first service'
          : tone('warning', 'Storage: all registered columns are currently assigned');

    const marketLine = marketOpen
      ? `Market stall: Active · ${tier} listings (3 market chests)`
      : tier > 0
        ? `Market stall: Closed · ${tier} paid listings saved`
        : 'Market stall: Not opened (10 coins · 5 listings)';
    const requestLine = requestTier > 0
      ? `Item Requests: ${requestTier} active (1 request chest)`
      : 'Item Requests: Off (Free · 1 active)';

    type ServiceAction = 'market' | 'requests' | 'collect';
    const buttons: MenuButton<ServiceAction>[] = [];
    if (!(marketOpen && tier === 20)) {
      const marketLabel = !marketOpen && tier > 0
        ? 'Reopen market stall'
        : tier === 0
          ? 'Open market stall'
          : 'Upgrade market stall';
      const marketDetail = !marketOpen && tier > 0
        ? `Free · ${tier} listings`
        : tier === 0
          ? '10 coins · 5 listings'
          : tier === 5
            ? '10 coins · 10 listings'
            : '20 coins · 20 listings';
      buttons.push({
        id: 'market',
        label: marketLabel,
        detail: marketDetail,
        icon: 'textures/blocks/chest_front',
      });
    }
    if (requestTier < 5) {
      buttons.push({
        id: 'requests',
        label: requestTier === 0 ? 'Enable Item Requests' : 'Upgrade Item Requests',
        detail: requestTier === 0 ? 'Free · 1 active request' : '10 coins · 5 active requests',
        icon: 'textures/items/map_empty',
      });
    }
    const storedBuffers = platform.restock
      ? platform.restock.buffers().filter(b => b.owner === account && b.status === 'STORED').length
      : undefined;
    buttons.push({
      id: 'collect',
      label: 'Collect unused market stock',
      detail: storedBuffers === undefined
        ? 'Return restock buffer'
        : storedBuffers > 0
          ? `${storedBuffers} ${storedBuffers === 1 ? 'stack' : 'stacks'} ready`
          : 'Nothing waiting',
      icon: 'textures/items/minecart_chest',
    });

    const choice = await showMenu(player, {
      area: 'Bank',
      screen: 'Services',
      body: [
        `Available balance: ${tone('value', `${balance.toLocaleString()} coins`)}`,
        storageLine,
        marketLine,
        requestLine,
      ],
      buttons,
      exit: 'back',
    });
    if (choice.kind !== 'selected' || !valid()) return false;
    if (choice.id === 'exit') return true;
    if (choice.id === 'collect') {
      await openBufferReturns(player, platform);
      return false;
    }
    if ((choice.id === 'market' && marketOpen && tier === 20) || (choice.id === 'requests' && requestTier === 5)) return false;
    const market = choice.id === 'market';
    if (!market && choice.id !== 'requests') return false;
    if (market && !marketOpen && platform.stallSelection) {
      platform.stallSelection.start(player);
      return false;
    }

    const cost = market ? (!marketOpen && tier > 0 ? 0 : tier === 10 ? 20 : 10) : (requestTier === 1 ? 10 : 0);
    const sequence = services.gateway.nextSequence(market ? 'services:' + account : requestTier === 1 ? 'request_upgrade:' + account : 'services:' + account);
    const upgradeSequence = (platform.engine.getAccount(account)?.lastUpgradeSequence ?? 0) + 1;
    const freshBalance = platform.engine.getAccount(account)?.coins ?? 0;
    const actionDescription = market
      ? (!marketOpen && tier > 0
          ? `Reopen market stall (${tier} listings)`
          : tier === 0
            ? 'Open market stall (5 listings)'
            : `Upgrade market stall to ${tier === 5 ? 10 : 20} listings`)
      : (requestTier === 1
          ? 'Upgrade Item Requests to 5 active'
          : 'Enable Item Requests (1 active)');
    const confirmLines = [
      actionDescription,
      `Cost: ${cost > 0 ? tone('value', `${cost} coins`) : tone('success', 'Free (0 coins)')}`,
      ...(cost > 0
        ? [
            `Available balance: ${freshBalance.toLocaleString()} coins`,
            freshBalance >= cost
              ? `Balance after: ${tone('value', `${(freshBalance - cost).toLocaleString()} coins`)}`
              : tone('error', `Short by ${(cost - freshBalance).toLocaleString()} coins`),
          ]
        : []),
      binding ? `Reuses your assigned storage (${binding.columnId}).` : 'One available column will be assigned exclusively to you.',
    ];
    const confirm = await showConfirm(player, {
      area: 'Bank',
      screen: 'Confirm service',
      lines: confirmLines,
      confirmLabel: cost > 0 ? `Pay ${cost} coins` : (market ? 'Reopen stall' : 'Enable service'),
    });
    if (confirm !== 'confirmed' || !valid()) return false;
    const latest = services.binding(account);
    if (latest?.revision !== binding?.revision) throw Error('Your services changed. Reopen the teller menu.');
    if (market && marketOpen && tier > 0) {
      if (!stall) throw Error('Stall unavailable');
      const result = platform.engine.upgradeStall(account, stall.stallId, {
        expectedTier: tier === 5 ? 10 : 20,
        expectedCost: cost,
        expectedRevision: stall.revision,
        requestId: String(upgradeSequence),
      });
      if (!result.ok) throw Error(result.error.message);
    } else if (!market && requestTier === 1) {
      services.upgradeRequests(account, sequence, binding!.revision, Date.now());
    } else if (!market) {
      services.enable(account, 'REQUESTS', sequence, Date.now());
    } else {
      const currentRegistry = services.registry();
      const column = currentRegistry?.columns.find(c => binding ? c.columnId === binding.columnId : !services.bindings().some(b => b.columnId === c.columnId));
      if (!column) throw Error('No unassigned storage column is available. Ask an operator.');
      const state = platform.bank.getState(), placement = BANK_LAYOUT.shulkers.find(s => s.id === column.stallId);
      if (!state || !placement) throw Error('The assigned market stall is not registered in this bank');
      services.enable(account, 'MARKET', sequence, Date.now(), {
        stallId: column.stallId,
        displayName: `${player.name}'s Shop`,
        location: { dimension: state.dimension, x: state.origin.x + placement.x, y: state.origin.y + placement.y, z: state.origin.z + placement.z },
      });
    }
    platform.bank.refreshDisplays();
    playTransactionSuccessFeedback(player, platform, { opId: `service:${account}:${market ? 'market' : 'requests'}:${tier}:${requestTier}:${sequence}`, accountId: account });
    player.sendMessage('§aServer Card services updated. Your storage column is exclusive to your account.');
    return false;
  } catch (error) {
    if (player.isValid) player.sendMessage(`§cBank service: ${String(error)}`);
    return false;
  }
}
