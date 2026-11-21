// reviews/gemini-remediation-execution-2026-10-26/SILENT_STALKER_RESEARCH/native_movement_probe.js
import { world, system, GameMode } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";
var wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
var assert = (value, message) => {
  if (!value) throw Error(message);
};
system.run(async () => {
  const receipt = {
    probe: "silent-movement-prototype-v1",
    status: "FAIL",
    cases: [],
    errors: [],
    nativeMovementVibrationQualified: false,
    footstepAudioQualified: false,
    nonmovementActionsQualified: false,
    liveWorldModified: false,
    automaticLicenseControllerQualified: false
  };
  const players = [];
  try {
    const dimension = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("silent_prototype", { dimension, from: { x: 112, y: 64, z: 112 }, to: { x: 143, y: 100, z: 143 } });
    await wait(3);
    for (let x = 117; x <= 138; x++) for (let z = 117; z <= 138; z++) {
      dimension.getBlock({ x, y: 79, z }).setType("minecraft:stone");
      for (let y = 80; y <= 82; y++) dimension.getBlock({ x, y, z }).setType("minecraft:air");
    }
    const sensor = { x: 124, y: 80, z: 123 };
    dimension.getBlock(sensor).setType("minecraft:sculk_sensor");
    for (const [index, name] of ["SilentCandidate", "UnaffectedControl"].entries()) players.push(gameTest.spawnSimulatedPlayer({ dimension, x: 120 + index * 8, y: 80, z: 120 }, name, GameMode.Survival));
    await wait(5);
    const [candidate, control] = players;
    const sample = async (player, label, event) => {
      for (const actor of players) {
        actor.stopMoving();
        actor.teleport({ x: 135, y: 80, z: 135 }, { dimension });
      }
      player.teleport({ x: 120, y: 80, z: 120 }, { dimension });
      if (event) player.triggerEvent(event);
      await wait(55);
      const initial = dimension.getBlock(sensor).getRedstonePower();
      assert(initial === 0, "Sensor did not return to idle before " + label);
      const from = { ...player.location };
      player.navigateToLocation({ x: 126, y: 80, z: 120 }, 0.6);
      let peak = 0;
      for (let tick = 0; tick < 42; tick++) {
        await wait(1);
        const value = dimension.getBlock(sensor).getRedstonePower();
        assert(typeof value === "number", "Sensor power unavailable");
        peak = Math.max(peak, value);
      }
      player.stopMoving();
      const moved = Math.hypot(player.location.x - from.x, player.location.z - from.z);
      assert(moved >= 2, "Native actor did not actually walk in " + label);
      receipt.cases.push({ label, movedBlocks: moved, maximumSensorPower: peak });
      return peak;
    };
    const baseline = await sample(candidate, "candidate_off", "qualification:silent_movement_off");
    const enabled = await sample(candidate, "candidate_on", "qualification:silent_movement_on");
    const unaffected = await sample(control, "unmodified_control", void 0);
    const restored = await sample(candidate, "candidate_restored", "qualification:silent_movement_off");
    assert(baseline > 0 && unaffected > 0 && restored > 0, "Movement baseline/control/restoration did not activate sculk");
    assert(enabled === 0, "Prototype did not suppress native movement vibration");
    receipt.nativeMovementVibrationQualified = true;
    receipt.status = "PASS_MOVEMENT_VIBRATION_ONLY";
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    for (const player of players) try {
      player.stopMoving();
      player.disconnect();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
