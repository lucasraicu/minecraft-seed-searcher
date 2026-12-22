/**
 * The built-in content: Java Edition's five advancement tabs and Bedrock's
 * achievements. Registered through the same API plugins use.
 */
import { defineTab, defineAdvancement, withPlugin, tabsHidingBuiltIn } from "../../core/registry.js";
import { getSetting } from "../../core/settings.js";
// Java-equivalent trigger types (also usable by plugins).
import "./triggers/structure.js";
import "./triggers/story.js";
import "./triggers/nether.js";
import "./triggers/end.js";
import "./triggers/adventure.js";
import "./triggers/husbandry.js";
import "./triggers/achievements.js";
import * as story from "./story.js";
import * as nether from "./nether.js";
import * as end from "./end.js";
import * as adventure from "./adventure.js";
import * as husbandry from "./husbandry.js";
import * as achievements from "./achievements.js";

const TABS = [
  { id: "story", module: story, title: "ba.tab.minecraft", icon: "textures/ba/icons/advancements/grass_block", background: "textures/blocks/stone" },
  { id: "nether", module: nether, title: "ba.tab.nether", icon: "textures/ba/icons/advancements/red_nether_brick", background: "textures/blocks/netherrack" },
  { id: "end", module: end, title: "ba.tab.the_end", icon: "textures/ba/icons/advancements/end_stone", background: "textures/blocks/end_stone" },
  { id: "adventure", module: adventure, title: "ba.tab.adventure", icon: "textures/items/map_filled", background: "textures/blocks/sandstone_top" },
  { id: "husbandry", module: husbandry, title: "ba.tab.husbandry", icon: "textures/ba/icons/advancements/hay_bale", background: "textures/blocks/farmland_dry" },
];

/**
 * Whether the built-in tabs show: the admin's choice in Settings, or by default unless a
 * loaded pack replaces them. Hidden tabs keep players' progress but make no more.
 */
export function builtInTabsShown() {
  const choice = getSetting("builtinTabs");
  if (choice === "show") return true;
  if (choice === "hide") return false;
  return tabsHidingBuiltIn().length === 0;
}

const javaTabsShown = () => builtInTabsShown() && getSetting("javaAdvancements");

export function registerVanillaContent() {
  withPlugin("minecraft", () => {
    TABS.forEach((t, order) => {
      defineTab({ id: t.id, title: t.title, icon: t.icon, background: t.background, order, enabled: javaTabsShown });
      // Java orders siblings by id; the content files are sorted by id.
      for (const def of t.module.ADVANCEMENTS) defineAdvancement({ ...def, tab: t.id });
    });
  }, "BedrockAdvancements");

  withPlugin("bedrock", () => {
    defineTab({
      id: "achievements",
      title: "ba.tab.achievements",
      icon: "textures/ba/icons/category/achievements",
      background: "textures/blocks/deepslate/deepslate_tiles",
      order: 100,
      // Rows, like Bedrock's own achievements screen (and far quicker to open than 132 nodes).
      layout: "list",
      sections: achievements.SECTIONS,
      visibility: "all",
      style: "achievement",
      enabled: () => builtInTabsShown() && getSetting("achievements"),
    });
    for (const def of achievements.ADVANCEMENTS) defineAdvancement({ ...def, tab: "achievements" });
  }, "BedrockAdvancements");
}
