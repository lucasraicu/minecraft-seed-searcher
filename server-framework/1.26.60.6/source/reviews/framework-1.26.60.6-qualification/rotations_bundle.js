// reviews/civic-admin-placement-2026-10-28/native_rotations.js
import { world, system, StructureRotation, BlockVolume } from "@minecraft/server";
var cases = [{ "kind": "arena", "asset": "economy:arena_colosseum", "dimensions": [43, 24, 43], "anchors": [{ "x": 7, "y": 3, "z": 19, "typeId": "minecraft:cyan_terracotta" }, { "x": 35, "y": 7, "z": 20, "typeId": "minecraft:lodestone" }, { "x": 35, "y": 8, "z": 20, "typeId": "minecraft:cobblestone_wall" }, { "x": 21, "y": 3, "z": 33, "typeId": "minecraft:deepslate_brick_stairs" }, { "x": 10, "y": 7, "z": 6, "typeId": "minecraft:oak_stairs" }, { "x": 30, "y": 7, "z": 34, "typeId": "minecraft:spruce_trapdoor" }, { "x": 34, "y": 3, "z": 15, "typeId": "minecraft:cyan_terracotta" }] }, { "kind": "gazebo", "asset": "economy:lottery_final", "dimensions": [31, 10, 31], "sha256": "c8d2a60a14787dea608226d30a903a8cb392855e37a73be59d3c1972d19c5243", "anchors": [{ "x": 1, "y": 0, "z": 11, "typeId": "minecraft:smooth_quartz_stairs" }, { "x": 7, "y": 8, "z": 4, "typeId": "minecraft:smooth_quartz_slab" }, { "x": 12, "y": 4, "z": 2, "typeId": "minecraft:quartz_pillar" }, { "x": 14, "y": 0, "z": 17, "typeId": "minecraft:quartz_stairs" }, { "x": 16, "y": 9, "z": 17, "typeId": "minecraft:birch_planks" }, { "x": 18, "y": 7, "z": 17, "typeId": "minecraft:birch_planks" }, { "x": 23, "y": 8, "z": 26, "typeId": "minecraft:smooth_quartz_slab" }, { "x": 29, "y": 8, "z": 21, "typeId": "minecraft:smooth_quartz_slab" }], "fixtures": [{ "x": 15, "y": 0, "z": 15, "typeId": "minecraft:chiseled_quartz_block", "service": "lottery" }] }, { "kind": "nether_hub", "asset": "economy:nether_portal_hub", "dimensions": [27, 37, 25], "sha256": "fb6243212d7d4ee7a54e4dc266a064fc1fa54be3040050f9ecaad40a5b1dbd23", "anchors": [{ "x": 0, "y": 0, "z": 0, "typeId": "minecraft:grass_block" }, { "x": 7, "y": 0, "z": 8, "typeId": "minecraft:grass_block" }, { "x": 12, "y": 0, "z": 19, "typeId": "minecraft:grass_block" }, { "x": 12, "y": 29, "z": 11, "typeId": "minecraft:pale_oak_shelf" }, { "x": 13, "y": 23, "z": 13, "typeId": "minecraft:purple_stained_glass" }, { "x": 14, "y": 19, "z": 7, "typeId": "minecraft:polished_diorite_slab" }, { "x": 18, "y": 0, "z": 4, "typeId": "minecraft:deepslate_tiles" }, { "x": 26, "y": 0, "z": 19, "typeId": "minecraft:grass_block" }], "fixtures": [] }];
var wait = (t) => new Promise((r) => system.runTimeout(r, t));
var transform = (p, r, w, l) => r === 90 ? { x: l - 1 - p.z, y: p.y, z: p.x } : r === 180 ? { x: w - 1 - p.x, y: p.y, z: l - 1 - p.z } : r === 270 ? { x: p.z, y: p.y, z: w - 1 - p.x } : p;
system.run(async () => {
  const receipt = { probe: "native-civic-placement-rotations-v1", status: "FAIL", checks: {}, offsets: [], errors: [], clientTested: false };
  try {
    const d = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("rotation_proof", { dimension: d, from: { x: 0, y: 64, z: 0 }, to: { x: 159, y: 127, z: 159 } });
    await wait(3);
    for (const c of cases) {
      const [w, h, l] = c.dimensions;
      for (const r of [0, 90, 180, 270]) {
        const origin = { x: 80, y: 80, z: 80 }, rotation = [StructureRotation.None, StructureRotation.Rotate90, StructureRotation.Rotate180, StructureRotation.Rotate270][r / 90];
        world.structureManager.place(c.asset, d, origin, { rotation, includeBlocks: true, includeEntities: false, integrity: 1 });
        await wait(1);
        const shifts = [.../* @__PURE__ */ new Set([0, w - 1, w, l - 1, l, -w + 1, -w, -l + 1, -l])], matches = [];
        for (const dx of shifts) for (const dz of shifts) {
          if (c.anchors.every((a) => {
            const p = transform(a, r, w, l);
            return d.getBlock({ x: origin.x + p.x - dx, y: origin.y + p.y, z: origin.z + p.z - dz })?.typeId === a.typeId;
          })) matches.push({ x: dx, z: dz });
        }
        if (matches.length !== 1) throw Error(c.kind + " " + r + " ambiguous/missing native placement bounds: " + JSON.stringify(matches));
        const shift = matches[0], min = { x: origin.x - shift.x, y: origin.y, z: origin.z - shift.z }, width = r % 180 ? l : w, length = r % 180 ? w : l;
        receipt.offsets.push({ kind: c.kind, rotation: r, apiLocationOffset: shift });
        receipt.checks[c.kind + "_" + r] = true;
        for (let y = 0; y < h; y += 8) d.fillBlocks(new BlockVolume({ x: min.x, y: min.y + y, z: min.z }, { x: min.x + width - 1, y: min.y + Math.min(h - 1, y + 7), z: min.z + length - 1 }), "minecraft:air");
        await wait(1);
      }
    }
    receipt.status = "PASS";
  } catch (e) {
    receipt.errors.push(String(e));
  }
  console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
});
