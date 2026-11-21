import { world, system } from "@minecraft/server";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { MILESTONES, getMilestoneById } from "./milestones.js";

/**
 * Get active centroid coordinates (stored in world dynamic properties or fallback to config)
 */
function getCentroid() {
  const cx = world.getDynamicProperty("centroid_x");
  const cz = world.getDynamicProperty("centroid_z");
  return {
    x: typeof cx === "number" ? cx : CONFIG.CENTROID_X,
    z: typeof cz === "number" ? cz : CONFIG.CENTROID_Z
  };
}

/**
 * Grant a milestone to a player if not already unlocked
 */
export function grantMilestone(player, milestoneId) {
  if (!player || !player.isValid) return;

  const key = `milestone_${milestoneId}`;
  if (player.getDynamicProperty(key) === true) {
    return; // Already completed
  }

  const milestone = getMilestoneById(milestoneId);
  if (!milestone) return;

  // Persist unlock
  player.setDynamicProperty(key, true);

  // Play appropriate audio cue
  try {
    player.playSound(milestone.sound, { volume: 1.0, pitch: 1.0 });
  } catch (e) {
    // Ignore audio fallback error
  }

  // Display on-screen toast title
  const frameHeader = milestone.frame === "challenge" ? "§d§lChallenge Complete!" :
                      milestone.frame === "goal" ? "§2§lGoal Reached!" :
                      "§a§lAdvancement Made!";

  player.onScreenDisplay.setTitle(frameHeader, {
    stayDuration: 60,
    fadeInDuration: 10,
    fadeOutDuration: 20,
    subtitle: `${milestone.color}${milestone.name}`
  });

  // Public server chat broadcast (Java Edition style)
  const broadcastMsg = `§e${player.name} has ${milestone.broadcastVerb} ${milestone.color}[${milestone.name}]§r\n§7${milestone.description}§r`;
  world.sendMessage(broadcastMsg);
}

/**
 * Periodic Location Proximity Loop (every 20 ticks = 1 second)
 */
system.runInterval(() => {
  const { x: cx, z: cz } = getCentroid();
  const netherCx = Math.floor(cx / 8);
  const netherCz = Math.floor(cz / 8);

  for (const player of world.getAllPlayers()) {
    if (!player.isValid) continue;

    const loc = player.location;
    const dim = player.dimension.id;

    if (dim === "minecraft:overworld") {
      const dx = loc.x - cx;
      const dz = loc.z - cz;
      const dist = Math.sqrt(dx * dx + dz * dz);

      // Milestone #1: "Welcome to the SMP" (Radius <= 64m of Centroid)
      if (dist <= CONFIG.STARTER_TOWN_RADIUS) {
        grantMilestone(player, "welcome_to_smp");
      }

      // Milestone #5: "Edge of the Known World" (|dx| >= 1014 or |dz| >= 1014)
      if (Math.abs(dx) >= CONFIG.OVERWORLD_BORDER_DISTANCE || Math.abs(dz) >= CONFIG.OVERWORLD_BORDER_DISTANCE) {
        grantMilestone(player, "edge_of_known_world");
      }
    } else if (dim === "minecraft:nether") {
      const ndx = loc.x - netherCx;
      const ndz = loc.z - netherCz;

      // Milestone #7: "Nether Frontier" (Nether distance >= 504m from Nether center)
      if (Math.abs(ndx) >= CONFIG.NETHER_BORDER_DISTANCE || Math.abs(ndz) >= CONFIG.NETHER_BORDER_DISTANCE) {
        grantMilestone(player, "nether_frontier");
      }
    }
  }
}, CONFIG.LOCATION_CHECK_INTERVAL_TICKS);

/**
 * Bed interaction listener for Milestone #3 (Night Owl) & #4 (Staking Your Claim)
 */
world.afterEvents.playerInteractWithBlock.subscribe((event) => {
  const player = event.player;
  const block = event.block;

  if (block.typeId.includes("bed")) {
    // Milestone #3: "Night Owl" (Interacting with bed to pass night)
    grantMilestone(player, "night_owl");

    // Milestone #4: "Staking Your Claim" (Bed in Overworld > 200m outside starter town)
    if (player.dimension.id === "minecraft:overworld") {
      const { x: cx, z: cz } = getCentroid();
      const dx = block.location.x - cx;
      const dz = block.location.z - cz;
      const dist = Math.sqrt(dx * dx + dz * dz);

      if (dist > CONFIG.HOMESTEAD_MIN_DISTANCE) {
        grantMilestone(player, "staking_your_claim");
      }
    }
  }
});

/**
 * ScriptEvent listeners for external addon integration
 * - Milestone #2: VCMC Proximity voice chat link
 * - Milestone #6: World Border repulsion teleport
 */
system.afterEvents.scriptEventReceive.subscribe((event) => {
  const sender = event.sourceEntity;

  // Milestone #2: "Loud & Clear" (VCMC verify command)
  if (event.id === "vcmc:verify" || event.id.startsWith("vcmc:")) {
    if (sender && sender.typeId === "minecraft:player") {
      grantMilestone(sender, "loud_and_clear");
    }
  }

  // Milestone #6: "Bounced Back" (World Border teleport repulsion)
  if (event.id.startsWith("worldborder:action:teleport") || event.id === "worldborder:repel") {
    if (sender && sender.typeId === "minecraft:player") {
      grantMilestone(sender, "bounced_back");
    }
  }

  // Admin / UI Commands
  if (event.id === "milestone:menu" && sender && sender.typeId === "minecraft:player") {
    openMilestonesUI(sender);
  }
});

/**
 * Chat command parsing: !milestones, !milestone setcenter <x> <z>
 */
world.afterEvents.chatSend.subscribe((event) => {
  const msg = event.message.trim();
  const player = event.sender;

  if (msg === "!milestones" || msg === "!advancements" || msg === "!achievements") {
    event.cancel = true;
    system.run(() => openMilestonesUI(player));
    return;
  }

  // Admin configuration: !milestone setcenter <x> <z>
  if (msg.startsWith("!milestone setcenter")) {
    event.cancel = true;
    if (!player.isOp()) {
      player.sendMessage("§cYou must be an Operator to change the centroid coordinates.");
      return;
    }

    const parts = msg.split(" ");
    if (parts.length >= 4) {
      const x = parseInt(parts[2]);
      const z = parseInt(parts[3]);
      if (!isNaN(x) && !isNaN(z)) {
        world.setDynamicProperty("centroid_x", x);
        world.setDynamicProperty("centroid_z", z);
        player.sendMessage(`§a[Server Milestones] Centroid updated to (${x}, ${z}).`);
      }
    }
  }
});

/**
 * In-Game Milestones Browser Form
 */
function openMilestonesUI(player) {
  let completedCount = 0;
  for (const m of MILESTONES) {
    if (player.getDynamicProperty(`milestone_${m.id}`) === true) {
      completedCount++;
    }
  }

  const form = new ActionFormData()
    .title("§6Server Milestones")
    .body(`§eProgress: §f${completedCount} / ${MILESTONES.length} Completed\n§7Tap any milestone to view details.`);

  for (const m of MILESTONES) {
    const isUnlocked = player.getDynamicProperty(`milestone_${m.id}`) === true;
    const prefix = isUnlocked ? "§a✔ " : "§7🔒 ";
    form.button(`${prefix}${m.name}\n${m.color}[${m.frame.toUpperCase()}]`, m.icon);
  }

  form.show(player).then((res) => {
    if (res.canceled || res.selection === undefined) return;
    const selected = MILESTONES[res.selection];
    if (selected) {
      showMilestoneDetail(player, selected);
    }
  });
}

function showMilestoneDetail(player, m) {
  const isUnlocked = player.getDynamicProperty(`milestone_${m.id}`) === true;
  const status = isUnlocked ? "§aCOMPLETED" : "§7LOCKED";

  const detailForm = new MessageFormData()
    .title(`${m.color}${m.name}`)
    .body(`§eFrame: §f${m.frame.toUpperCase()}\n§eStatus: ${status}\n\n§f${m.description}`)
    .button1("§aBack to List")
    .button2("§cClose");

  detailForm.show(player).then((res) => {
    if (res.selection === 0) {
      openMilestonesUI(player);
    }
  });
}

