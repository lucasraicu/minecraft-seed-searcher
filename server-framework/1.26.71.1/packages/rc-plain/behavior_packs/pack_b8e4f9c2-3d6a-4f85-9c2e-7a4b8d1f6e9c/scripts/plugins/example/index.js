/**
 * Example plugin: a small "Gem Collector" tab.
 *
 * Shows the three ways to make progress:
 *  1. built-in triggers (inventory_changed, broke_block) - no code needed
 *  2. custom events fired with BA.emit()
 *  3. a custom trigger type made with BA.registerTrigger()
 *
 * Enable it in scripts/plugins/index.js by uncommenting `example` in PLUGINS.
 */
import { BA } from "../../api/index.js";

// A custom trigger type: { trigger: "example:jumps", count: N } counts jumps.
function registerJumpTrigger() {
  BA.registerTrigger("example:jumps", {
    start() {
      const wasJumping = new Map();
      BA.events.everyPlayer("example:jumps", 2, (player) => {
        const jumping = player.isJumping;
        if (jumping && !wasJumping.get(player.id)) {
          for (const ref of BA.triggers.pending(player, BA.triggers.refs("example:jumps"))) BA.triggers.hit(player, ref);
        }
        wasJumping.set(player.id, jumping);
      });
    },
  });
}

function register() {
  registerJumpTrigger();

  BA.plugin("example", () => {
    BA.tab({
      id: "gems",
      title: "Gem Collector", // plain text works; use a lang key (e.g. "example.tab.gems") to translate it
      icon: "textures/items/emerald",
      background: "textures/blocks/emerald_block",
    });

    BA.advancements({ tab: "gems" }, [
      {
        id: "root",
        title: "Gem Collector",
        description: "Pick up your first emerald",
        icon: "textures/items/emerald",
        criteria: { emerald: { trigger: "inventory_changed", item: "emerald" } },
      },
      {
        id: "miner",
        parent: "root",
        title: "Deep Pockets",
        description: "Mine emerald ore",
        icon: "textures/blocks/emerald_ore",
        criteria: {
          // Either block counts: "requirements: any" means one criterion is enough.
          stone: { trigger: "broke_block", block: "emerald_ore" },
          deepslate: { trigger: "broke_block", block: "deepslate_emerald_ore" },
        },
        requirements: "any",
      },
      {
        id: "hoarder",
        parent: "miner",
        title: "Hoarder",
        description: "Hold a full stack of emeralds",
        icon: "textures/blocks/emerald_block",
        frame: "challenge",
        rewards: { xp: 100, commands: ["give @s diamond 1"] },
        criteria: { stack: { trigger: "inventory_changed", item: "emerald", amount: 64 } },
      },
      {
        id: "bunny",
        parent: "root",
        title: "Bunny Hop",
        description: "Jump 100 times",
        icon: "textures/items/rabbit_foot",
        frame: "goal",
        // `count` turns any criterion into "do it N times" with a progress counter.
        criteria: { jumps: { trigger: "example:jumps", count: 100 } },
      },
      {
        id: "trader",
        parent: "root",
        title: "Fair Deal",
        description: "Fire the example:traded event (from your own code)",
        icon: "textures/items/book_normal",
        // Progress from your own code: BA.emit(player, "example:traded")
        criteria: { traded: { trigger: "event", event: "example:traded" } },
      },
    ]);
  });
}

export default { id: "example", register };
