import { world, system, GameMode, ItemStack, EquipmentSlot, Direction } from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import { prepareTrophy, observeTrophyDelivery } from '../source/server-addons/economy/src/runtime/combat_trophies.js';

const wait = ticks => new Promise(resolve => system.runTimeout(resolve, ticks));
const assert = (value, message) => {
  if (!value) throw Error(message);
};

function clearPlayerItems(player) {
  const container = player.getComponent('minecraft:inventory')?.container;
  assert(container, 'Player inventory container unavailable');
  for (let i = 0; i < container.size; i++) {
    container.setItem(i, undefined);
  }
  const equippable = player.getComponent('minecraft:equippable');
  assert(equippable, 'Player equippable component unavailable');
  for (const slot of [
    EquipmentSlot.Head,
    EquipmentSlot.Chest,
    EquipmentSlot.Legs,
    EquipmentSlot.Feet,
    EquipmentSlot.Offhand,
  ]) {
    equippable.setEquipment(slot, undefined);
  }
  return { container, equippable };
}

function clearHotbar(container) {
  for (let i = 0; i < 9; i++) {
    container.setItem(i, undefined);
  }
}

function findMatchingItems(container, typeId, receiptLine) {
  const matches = [];
  for (let i = 0; i < container.size; i++) {
    const item = container.getItem(i);
    if (!item) continue;
    if (typeId && item.typeId !== typeId) continue;
    if (receiptLine && !item.getLore().includes(receiptLine)) continue;
    matches.push({ slot: i, item });
  }
  return matches;
}

system.run(async () => {
  const receipt = {
    probe: 'trophy-native-v1',
    status: 'FAIL',
    checks: {},
    errors: [],
    liveWorldModified: false,
    clientFormsQualified: false,
  };
  let player;
  try {
    const dimension = world.getDimension('minecraft:overworld');
    await world.tickingAreaManager.createTickingArea('trophy_native_probe', {
      dimension,
      from: { x: 96, y: 64, z: 96 },
      to: { x: 143, y: 110, z: 143 },
    });
    await wait(3);

    for (let x = 118; x <= 135; x++) {
      for (let z = 118; z <= 123; z++) {
        dimension.getBlock({ x, y: 79, z }).setType('minecraft:stone');
        dimension.getBlock({ x, y: 80, z }).setType('minecraft:air');
        dimension.getBlock({ x, y: 81, z }).setType('minecraft:air');
      }
    }

    player = gameTest.spawnSimulatedPlayer(
      { dimension, x: 125, y: 80, z: 120 },
      'CTTestHunter',
      GameMode.Survival
    );
    await wait(4);
    assert(player.isValid, 'Simulated player was not valid after spawn');
    assert(player.getGameMode() === GameMode.Survival, 'Simulated player is not in Survival mode');
    receipt.checks.tickingAreaAndSimulatedSurvival = true;

    const baseTimestamp = 1760000000000;

    // 1. Full inventory rejection
    const { container, equippable } = clearPlayerItems(player);
    for (let i = 0; i < container.size; i++) {
      container.setItem(i, new ItemStack('minecraft:cobblestone', 1));
    }
    const fullRecord = {
      key: 'trophy:full',
      poster: 'PosterA',
      target: '00000000-0000-4000-8000-000000000001',
      hunter: 'CTTestHunter',
      streak: 5,
      timestamp: baseTimestamp,
      status: 'PENDING',
      receiptId: 'T-1',
    };
    const fullPlan = prepareTrophy(
      player,
      fullRecord,
      { target: 'CTTestOutlaw', hunter: 'CTTestHunter' },
      () => true
    );
    assert(fullPlan.hasCapacity === false, 'Expected hasCapacity === false when inventory is full');
    assert(fullPlan.deliver() === 'NOT_DELIVERED', 'Expected NOT_DELIVERED when inventory is full');
    assert(findMatchingItems(container, 'ct:outlaw_head').length === 0, 'Full inventory leaked trophy item');
    receipt.checks.fullInventoryRejected = true;

    // 2. Validity gating (allowed() callback and slot collision)
    clearPlayerItems(player);
    let allowDelivery = false;
    const gatedRecord = {
      key: 'trophy:gated',
      poster: 'PosterA',
      target: '00000000-0000-4000-8000-000000000001',
      hunter: 'CTTestHunter',
      streak: 5,
      timestamp: baseTimestamp,
      status: 'PENDING',
      receiptId: 'T-2',
    };
    const gatedPlan = prepareTrophy(
      player,
      gatedRecord,
      { target: 'CTTestOutlaw', hunter: 'CTTestHunter' },
      () => allowDelivery
    );
    assert(gatedPlan.hasCapacity === true, 'Expected capacity after clearing inventory');
    assert(gatedPlan.deliver() === 'NOT_DELIVERED', 'deliver() must return NOT_DELIVERED when allowed() is false');
    assert(findMatchingItems(container, 'ct:outlaw_head').length === 0, 'Disallowed deliver() wrote item');

    allowDelivery = true;
    const collisionPlan = prepareTrophy(
      player,
      gatedRecord,
      { target: 'CTTestOutlaw', hunter: 'CTTestHunter' },
      () => allowDelivery
    );
    container.setItem(0, new ItemStack('minecraft:stone', 1));
    assert(collisionPlan.deliver() === 'NOT_DELIVERED', 'deliver() must return NOT_DELIVERED when reserved slot is occupied');
    receipt.checks.validityGating = true;

    // 3. Unknown target maps to minecraft:player_head and delivers/observes cleanly
    clearPlayerItems(player);
    const unknownRecord = {
      key: 'trophy:unknown',
      poster: 'PosterA',
      target: 'UnknownOutlawTarget',
      hunter: 'CTTestHunter',
      streak: 5,
      timestamp: baseTimestamp,
      status: 'PENDING',
      receiptId: 'T-3',
    };
    const unknownPlan = prepareTrophy(
      player,
      unknownRecord,
      { target: 'CTTestOutlaw', hunter: 'CTTestHunter' },
      () => true
    );
    assert(unknownPlan.hasCapacity === true, 'Expected capacity for unknown target trophy');
    assert(unknownPlan.deliver() === 'DELIVERED', 'Expected DELIVERED for unknown target trophy');
    const unknownItems = findMatchingItems(container, 'minecraft:player_head', '§8Trophy receipt: T-3');
    assert(unknownItems.length === 1 && unknownItems[0].item.amount === 1, 'Unknown target did not map to single minecraft:player_head');
    assert(
      observeTrophyDelivery(player, { ...unknownRecord, status: 'INTENT', manifest: unknownPlan.manifest }, () => true) === unknownPlan.manifest,
      'observeTrophyDelivery failed for unknown target minecraft:player_head'
    );
    assert(
      observeTrophyDelivery(player, { ...unknownRecord, status: 'INTENT', manifest: unknownPlan.manifest }, () => false) === undefined,
      'observeTrophyDelivery must return undefined when allowed() is false'
    );
    receipt.checks.unknownTargetVanillaHead = true;
    receipt.checks.reusedNameNoPortrait = true;

    // 4. Legacy receipt (no receiptId) delivers without receipt lore and is rejected by observer
    clearPlayerItems(player);
    const legacyRecord = {
      key: 'trophy:legacy',
      poster: 'PosterA',
      target: '00000000-0000-4000-8000-000000000001',
      hunter: 'CTTestHunter',
      streak: 5,
      timestamp: baseTimestamp,
      status: 'PENDING',
    };
    const legacyPlan = prepareTrophy(
      player,
      legacyRecord,
      { target: 'CTTestOutlaw', hunter: 'CTTestHunter' },
      () => true
    );
    assert(legacyPlan.hasCapacity === true, 'Expected capacity for legacy trophy');
    assert(legacyPlan.deliver() === 'DELIVERED', 'Expected DELIVERED for legacy trophy');
    const legacyItems = findMatchingItems(container, 'ct:outlaw_head');
    assert(legacyItems.length === 1, 'Legacy trophy item missing from inventory');
    assert(
      !legacyItems[0].item.getLore().some(line => line.includes('Trophy receipt:')),
      'Legacy trophy unexpectedly included receipt lore'
    );
    assert(
      observeTrophyDelivery(player, { ...legacyRecord, status: 'INTENT', manifest: legacyPlan.manifest }, () => true) === undefined,
      'observeTrophyDelivery must reject legacy receipt without receiptId'
    );
    receipt.checks.legacyReceipt = true;

    // 5. Named target CTTestOutlaw maps to ct:outlaw_head, observed in inventory then equipped head (clear hotbar first)
    clearPlayerItems(player);
    clearHotbar(container);
    const customRecord = {
      key: 'trophy:custom',
      poster: 'PosterA',
      target: '00000000-0000-4000-8000-000000000001',
      hunter: 'CTTestHunter',
      streak: 7,
      timestamp: baseTimestamp,
      status: 'PENDING',
      receiptId: 'T-4',
    };
    const customPlan = prepareTrophy(
      player,
      customRecord,
      { target: 'RenamedPlayer', hunter: 'CTTestHunter' },
      () => true
    );
    assert(customPlan.hasCapacity === true, 'Expected capacity for CTTestOutlaw trophy');
    assert(customPlan.deliver() === 'DELIVERED', 'Expected DELIVERED for CTTestOutlaw trophy');

    const customItems = findMatchingItems(container, 'ct:outlaw_head', '§8Trophy receipt: T-4');
    assert(customItems.length === 1 && customItems[0].item.amount === 1, 'CTTestOutlaw did not map to single ct:outlaw_head');
    assert(customItems[0].item.nameTag.includes('RenamedPlayer'), 'Display name did not follow rename');
    receipt.checks.stableAccountAfterRename = true;
    const deliveredSlot = customItems[0].slot;
    const originalItem = customItems[0].item.clone();

    const intentRecord = { ...customRecord, status: 'INTENT', manifest: customPlan.manifest };
    const heldRecord = { ...customRecord, status: 'HELD', manifest: customPlan.manifest };
    assert(
      observeTrophyDelivery(player, intentRecord, () => true) === customPlan.manifest,
      'observeTrophyDelivery failed in inventory (INTENT)'
    );
    assert(
      observeTrophyDelivery(player, heldRecord, () => true) === customPlan.manifest,
      'observeTrophyDelivery failed in inventory (HELD)'
    );
    assert(
      observeTrophyDelivery(player, { ...customRecord, status: 'PENDING', manifest: customPlan.manifest }, () => true) === undefined,
      'observeTrophyDelivery must reject PENDING status'
    );
    assert(
      observeTrophyDelivery(player, { ...customRecord, status: 'DELIVERED', manifest: customPlan.manifest }, () => true) === undefined,
      'observeTrophyDelivery must reject DELIVERED status'
    );
    receipt.checks.customObservedInInventory = true;

    // Clear hotbar first, then equip head and verify original item survives equip
    clearHotbar(container);
    if (deliveredSlot >= 9) container.setItem(deliveredSlot, undefined);
    const equippedOk = equippable.setEquipment(EquipmentSlot.Head, originalItem.clone());
    assert(equippedOk === true, 'Failed to equip ct:outlaw_head onto EquipmentSlot.Head');
    await wait(2);

    const equippedHead = equippable.getEquipment(EquipmentSlot.Head);
    assert(equippedHead && equippedHead.typeId === 'ct:outlaw_head' && equippedHead.amount === 1, 'Original item did not survive equip');
    assert(equippedHead.nameTag === originalItem.nameTag, 'Equipped head lost nameTag');
    assert(JSON.stringify(equippedHead.getLore()) === JSON.stringify(originalItem.getLore()), 'Equipped head lost lore');
    assert(
      observeTrophyDelivery(player, intentRecord, () => true) === customPlan.manifest,
      'observeTrophyDelivery failed when ct:outlaw_head is equipped on Head'
    );
    receipt.checks.customObservedEquippedHead = true;

    // 6. Duplicated receipt rejection (head + inventory, and two copies in inventory)
    container.setItem(1, equippedHead.clone());
    assert(
      observeTrophyDelivery(player, intentRecord, () => true) === undefined,
      'observeTrophyDelivery must reject duplicated item across head and inventory'
    );
    container.setItem(1, undefined);

    equippable.setEquipment(EquipmentSlot.Head, undefined);
    container.setItem(1, equippedHead.clone());
    container.setItem(2, equippedHead.clone());
    assert(
      observeTrophyDelivery(player, intentRecord, () => true) === undefined,
      'observeTrophyDelivery must reject duplicated items in inventory'
    );
    container.setItem(1, undefined);
    container.setItem(2, undefined);
    receipt.checks.duplicatedReceiptRejected = true;

    // 7. Tampered receipt rejection (tampered item lore, tampered nameTag, tampered record receiptId/manifest)
    const tamperedLoreItem = equippedHead.clone();
    tamperedLoreItem.setLore(
      tamperedLoreItem.getLore().map(line => (line.startsWith('§8Trophy receipt:') ? '§8Trophy receipt: T-999999' : line))
    );
    container.setItem(3, tamperedLoreItem);
    assert(
      observeTrophyDelivery(player, intentRecord, () => true) === undefined,
      'observeTrophyDelivery must reject item with tampered receipt lore'
    );
    container.setItem(3, undefined);

    const tamperedNameItem = equippedHead.clone();
    tamperedNameItem.nameTag = '§cTampered Outlaw Head';
    container.setItem(3, tamperedNameItem);
    assert(
      observeTrophyDelivery(player, intentRecord, () => true) === undefined,
      'observeTrophyDelivery must reject item with tampered nameTag'
    );
    container.setItem(3, undefined);

    clearHotbar(container);
    container.setItem(0, equippedHead.clone());
    assert(
      observeTrophyDelivery(player, { ...intentRecord, receiptId: 'T-999999' }, () => true) === undefined,
      'observeTrophyDelivery must reject tampered record.receiptId'
    );
    assert(
      observeTrophyDelivery(player, { ...intentRecord, manifest: `${customPlan.manifest}-tampered` }, () => true) === undefined,
      'observeTrophyDelivery must reject tampered record.manifest'
    );
    assert(
      observeTrophyDelivery(player, intentRecord, () => true) === customPlan.manifest,
      'Original survived item failed observation before block placement'
    );
    receipt.checks.tamperedReceiptRejected = true;
    receipt.checks.originalItemSurvivesEquip = true;

    // 8. Place real native item on stone using GameTest useItemInSlotOnBlock, require block ID ct:outlaw_head
    const stonePos = { x: 127, y: 79, z: 120 };
    const placePos = { x: 127, y: 80, z: 120 };
    dimension.getBlock(stonePos).setType('minecraft:stone');
    dimension.getBlock(placePos).setType('minecraft:air');
    player.teleport({ x: 125.5, y: 80, z: 120.5 });
    player.selectedSlotIndex = 0;
    await wait(1);
    const placed = player.useItemInSlotOnBlock(0, stonePos, Direction.Up);
    await wait(4);
    assert(placed === true, 'GameTest useItemInSlotOnBlock returned false for ct:outlaw_head');
    const placedBlock = dimension.getBlock(placePos);
    assert(
      placedBlock?.typeId === 'ct:outlaw_head',
      `Expected placed block ID ct:outlaw_head, got ${placedBlock?.typeId}`
    );
    receipt.checks.placedNativeOutlawHeadBlock = true;

    // 9. Validity check when simulated player becomes invalid after disconnect
    const disconnectRecord = {
      key: 'trophy:disconnect',
      poster: 'PosterA',
      target: '00000000-0000-4000-8000-000000000001',
      hunter: 'CTTestHunter',
      streak: 5,
      timestamp: baseTimestamp,
      status: 'PENDING',
      receiptId: 'T-5',
    };
    const disconnectPlan = prepareTrophy(
      player,
      disconnectRecord,
      { target: 'CTTestOutlaw', hunter: 'CTTestHunter' },
      () => true
    );
    player.disconnect();
    await wait(2);
    assert(player.isValid === false, 'Simulated player remained valid after disconnect');
    assert(disconnectPlan.deliver() === 'NOT_DELIVERED', 'deliver() must return NOT_DELIVERED for invalid player');
    assert(
      observeTrophyDelivery(player, { ...disconnectRecord, status: 'INTENT', manifest: disconnectPlan.manifest }, () => true) === undefined,
      'observeTrophyDelivery must return undefined for invalid player'
    );
    receipt.checks.invalidPlayerRejected = true;
    player = undefined;

    receipt.status = 'PASS';
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    try {
      player?.disconnect();
    } catch {}
    console.warn('[ECONOMY_RECEIPT]' + JSON.stringify(receipt));
  }
});
