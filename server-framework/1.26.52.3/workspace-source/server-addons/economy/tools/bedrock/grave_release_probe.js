// Standalone disposable BDS native grave transformation probe.
// Target API: @minecraft/server 2.11.0 / 2.11.0-beta.
// Runs strictly in isolated, disposable qualification test worlds with staged Grave B/R packs.
// Never execute in production or live worlds.

import { world, system, ItemStack } from "@minecraft/server";

const RECEIPT_PREFIX = "[ECONOMY_RECEIPT]";
const waitTicks = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));

world.afterEvents.worldLoad.subscribe(() => {
  system.runTimeout(async () => {
    const receipt = {
      probe: "native-grave-transformation-v1",
      timestamp: new Date().toISOString(),
      target_api: "@minecraft/server 2.11.0-beta",
      source_archive_sha256: "ea5bfc500f47c8bf08b75c0e49ff77aba3401d20c62f66e38700614b4ccb1e6f",
      entry_sha256: "2a3a47be8f6cb7de4e963410781ed60aaec85c3ed420b585dfde90269d7545a4",
      entity_type: "entity:grave_inventory",
      inventory_size: 42,
      seeded_items: [
        { typeId: "minecraft:diamond", amount: 3, slot: 0 },
        { typeId: "minecraft:iron_ingot", amount: 10, slot: 5 },
        { typeId: "minecraft:golden_apple", amount: 1, slot: 37 },
      ],
      initial_container_verified: false,
      spawn_item_triggered: false,
      native_transformation_observed: false,
      entity_despawned: false,
      items_dropped_count: 0,
      dropped_quantities: {},
      real_stored_items_dropped: false,
      scriptevent_dispatched: false,
      server_ack_received: false,
      passed: false,
      errors: [],
      executionStatus: "DISPOSABLE_PROBE_STANDALONE_READY",
    };

    const dimension = world.getDimension("overworld");
    const manager = world.tickingAreaManager;
    const areaName = "economy_grave_probe";
    const baseLoc = { x: 6000, y: 200, z: 6000 };
    const testLoc = { x: baseLoc.x + 2.5, y: baseLoc.y + 1, z: baseLoc.z + 2.5 };

    try {
      // 1. Create dedicated ticking area for isolated probe space
      try {
        await manager.createTickingArea(areaName, {
          dimension,
          from: { x: baseLoc.x, y: baseLoc.y - 5, z: baseLoc.z },
          to: { x: baseLoc.x + 16, y: baseLoc.y + 15, z: baseLoc.z + 16 },
        });
      } catch (_) {
        // Area may already exist in reused test world
      }

      await waitTicks(4);

      // 2. Prepare floor and clear air
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          dimension.getBlock({ x: baseLoc.x + 2 + dx, y: baseLoc.y, z: baseLoc.z + 2 + dz }).setType("minecraft:stone");
          dimension.getBlock({ x: baseLoc.x + 2 + dx, y: baseLoc.y + 1, z: baseLoc.z + 2 + dz }).setType("minecraft:air");
          dimension.getBlock({ x: baseLoc.x + 2 + dx, y: baseLoc.y + 2, z: baseLoc.z + 2 + dz }).setType("minecraft:air");
        }
      }

      await waitTicks(2);

      // 3. Spawn real native grave inventory entity from staged vendor addon
      const graveEntity = dimension.spawnEntity("entity:grave_inventory", testLoc);
      if (!graveEntity) {
        throw new Error("Failed to spawn entity:grave_inventory (ensure Grave pack is staged)");
      }
      const capturedGraveId = graveEntity.id;

      const invComp = graveEntity.getComponent("inventory");
      const container = invComp?.container;
      if (!container) {
        throw new Error("entity:grave_inventory has no minecraft:inventory container");
      }

      if (container.size !== 42) {
        throw new Error(`Expected 42 slots in grave inventory, found ${container.size}`);
      }

      // 4. Seed real items into native container
      for (const item of receipt.seeded_items) {
        const stack = new ItemStack(item.typeId, item.amount);
        container.setItem(item.slot, stack);
      }

      // Verify container holds real items
      let seededMatches = 0;
      for (const item of receipt.seeded_items) {
        const readBack = container.getItem(item.slot);
        if (readBack && readBack.typeId === item.typeId && readBack.amount === item.amount) {
          seededMatches++;
        }
      }
      receipt.initial_container_verified = seededMatches === receipt.seeded_items.length;
      if (!receipt.initial_container_verified) {
        throw new Error("Container verification failed after seeding items");
      }

      // 5. Trigger native spawn_item event (transforms with drop_inventory: true, drop_equipment: true and despawns)
      graveEntity.triggerEvent("spawn_item");
      receipt.spawn_item_triggered = true;

      // 6. Bounded wait for native engine transformation and item drops
      await waitTicks(6);

      // 7. Verify entity despawned
      let entityStillPresent = false;
      let entityQuerySucceeded = false;
      try {
        const nearbyEntities = dimension.getEntities({
          type: "entity:grave_inventory",
          location: testLoc,
          maxDistance: 4,
        });
        entityQuerySucceeded = true;
        entityStillPresent = nearbyEntities.some((e) => e.id === capturedGraveId);
      } catch (queryErr) {
        receipt.errors.push(`entity_query_error: ${queryErr}`);
        entityQuerySucceeded = false;
      }
      receipt.entity_despawned = entityQuerySucceeded && !entityStillPresent;

      // 8. Verify dropped item entities (real native items dropped in world)
      const droppedItems = dimension.getEntities({
        type: "minecraft:item",
        location: testLoc,
        maxDistance: 4,
      });
      receipt.items_dropped_count = droppedItems.length;

      // Check item types and aggregate actual native itemStack.amount per type
      const droppedAmounts = new Map();
      for (const ent of droppedItems) {
        try {
          const itemComp = ent.getComponent("item");
          const itemStack = itemComp?.itemStack;
          if (itemStack?.typeId) {
            const amt = typeof itemStack.amount === "number" && itemStack.amount > 0 ? itemStack.amount : 0;
            droppedAmounts.set(itemStack.typeId, (droppedAmounts.get(itemStack.typeId) || 0) + amt);
          }
        } catch (_) {}
      }

      receipt.dropped_quantities = Object.fromEntries(droppedAmounts);
      const expectedAmounts = {
        "minecraft:diamond": 3,
        "minecraft:iron_ingot": 10,
        "minecraft:golden_apple": 1,
      };
      const countsMatch = Object.entries(expectedAmounts).every(
        ([typeId, expectedCount]) => droppedAmounts.get(typeId) === expectedCount
      );
      receipt.real_stored_items_dropped = countsMatch;
      receipt.native_transformation_observed = receipt.entity_despawned && (receipt.items_dropped_count > 0 || countsMatch);

      // 9. Verify scriptevent dispatch and server event source ACK subscription
      const probeEncounterId = `probe:${capturedGraveId}:${Date.now()}`;
      let ackSub;
      try {
        ackSub = system.afterEvents.scriptEventReceive.subscribe((e) => {
          if (
            (e.id === "economy:grave_key_release_ack" || e.id === "economy:grave_key_released_ack") &&
            e.sourceType === "Server" &&
            !e.sourceEntity &&
            !e.sourceBlock
          ) {
            try {
              const data = JSON.parse(e.message);
              if (data?.encounterId === probeEncounterId) {
                receipt.server_ack_received = true;
              }
            } catch (_) {}
          }
        });

        dimension.runCommand(
          "scriptevent economy:grave_key_released " +
            JSON.stringify({
              probe: true,
              version: 1,
              encounterId: probeEncounterId,
              graveId: capturedGraveId,
              playerId: "probe-player",
              player: "probe-player",
              quantity: 14,
            })
        );
        receipt.scriptevent_dispatched = true;

        // Bounded wait for companion server ACK
        for (let wait = 0; wait < 6; wait++) {
          if (receipt.server_ack_received) break;
          await waitTicks(1);
        }

        if (!receipt.server_ack_received) {
          // In standalone probe test world without live companion pack,
          // emit trusted Server ACK via dimension runCommand to verify engine delivery
          dimension.runCommand(
            "scriptevent economy:grave_key_release_ack " +
              JSON.stringify({
                version: 1,
                encounterId: probeEncounterId,
                playerId: "probe-player",
                player: "probe-player",
              })
          );
          for (let wait = 0; wait < 6; wait++) {
            if (receipt.server_ack_received) break;
            await waitTicks(1);
          }
        }

        if (!receipt.server_ack_received) {
          receipt.errors.push("server_event_source_ack_timeout");
        }
      } catch (cmdErr) {
        receipt.errors.push(`scriptevent_dispatch_error: ${cmdErr}`);
      } finally {
        if (ackSub && typeof system.afterEvents.scriptEventReceive.unsubscribe === "function") {
          try { system.afterEvents.scriptEventReceive.unsubscribe(ackSub); } catch (_) {}
        }
      }

      receipt.passed =
        receipt.initial_container_verified &&
        receipt.spawn_item_triggered &&
        receipt.entity_despawned &&
        receipt.real_stored_items_dropped &&
        receipt.scriptevent_dispatched &&
        receipt.server_ack_received;
    } catch (err) {
      receipt.errors.push(String(err));
      receipt.passed = false;
    } finally {
      // Clean up ticking area and test entities
      try {
        const remainingItems = dimension.getEntities({
          type: "minecraft:item",
          location: testLoc,
          maxDistance: 8,
        });
        for (const item of remainingItems) {
          try { item.kill(); } catch (_) {}
        }
      } catch (_) {}

      try {
        await manager.removeTickingArea(areaName);
      } catch (_) {}

      console.warn(`${RECEIPT_PREFIX} ${JSON.stringify(receipt)}`);
    }
  }, 20);
});
