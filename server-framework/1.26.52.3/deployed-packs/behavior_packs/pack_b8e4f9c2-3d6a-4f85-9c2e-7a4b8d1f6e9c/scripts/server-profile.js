import { world } from "@minecraft/server";
import { getSetting, setSetting } from "./core/settings.js";

// Apply the requested server preset once. Progress and other preferences are untouched.
const PROFILE_KEY = "economy:all_advancements_profile";
const PROFILE_VERSION = 1;
const PROFILE = Object.freeze({
    achievements: true,
    javaAdvancements: true,
    builtinTabs: "show",
    revealAll: true,
});

export function applyServerAdvancementProfile() {
    if (world.getDynamicProperty(PROFILE_KEY) === PROFILE_VERSION) return;
    for (const [key, value] of Object.entries(PROFILE)) {
        if (getSetting(key) !== value) setSetting(key, value);
    }
    world.setDynamicProperty(PROFILE_KEY, PROFILE_VERSION);
    console.warn("[ECONOMY_ADVANCEMENTS] All Java and Bedrock goals enabled and visible; progress preserved.");
}
