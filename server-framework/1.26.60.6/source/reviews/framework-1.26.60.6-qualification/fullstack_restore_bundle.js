// ../runtime/fullstack_probe.js
import { world, system } from "@minecraft/server";
var wait = (t) => new Promise((r) => system.runTimeout(r, t));
system.run(async () => {
  const receipt = { probe: "migration-fullstack-v1", status: "FAIL", checks: {}, errors: [], realClientTested: false };
  try {
    await wait(50);
    const dimension = world.getDimension("minecraft:overworld");
    if (dimension.runCommand("economy:bank").successCount < 1) throw Error("Production bank diagnostic command unavailable");
    receipt.checks.productionCommands = true;
    if (typeof world.beforeEvents.entityHurt?.subscribe !== "function" || typeof world.afterEvents.entityDie?.subscribe !== "function") throw Error("Required damage/death APIs unavailable");
    receipt.checks.requiredNativeEvents = true;
    for (const id of ["economy:bank_empty", "economy:arena_colosseum", "economy:lottery_final", "economy:nether_portal_hub"]) if (!world.structureManager.get(id)) throw Error("Missing production asset " + id);
    receipt.checks.allCivicAssets = true;
    const boots = (world.getDynamicProperty("migration:fullstack_boots") ?? 0) + 1;
    world.setDynamicProperty("migration:fullstack_boots", boots);
    receipt.boots = boots;
    if (world.getTimeOfDay() !== 6e3 || world.gameRules.doDayLightCycle !== false) throw Error("Creative/day settings changed");
    receipt.checks.frozenNoon = true;
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
  }
  console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
});
