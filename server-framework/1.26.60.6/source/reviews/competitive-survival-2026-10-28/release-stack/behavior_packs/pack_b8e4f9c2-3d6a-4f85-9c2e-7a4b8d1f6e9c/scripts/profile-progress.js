import { system, ScriptEventSource } from "@minecraft/server";
import { allAdvancements, isTabEnabled } from "./core/registry.js";
import { hasRecord, peekRecord } from "./core/store.js";

/** Read the same registry and progress used by the book. Only counts cross pack boundaries. */
export function installProfileProgress() {
    system.afterEvents.scriptEventReceive.subscribe(event => {
        if (event.id !== "economy:profile_progress_query" || event.sourceType !== ScriptEventSource.Server || event.message.length > 1024) return;
        try {
            const { request, players } = JSON.parse(event.message);
            if (!Number.isSafeInteger(request) || request < 1 || !Array.isArray(players) || players.length > 4 ||
                !players.every(id => typeof id === "string" && id.length > 0 && id.length <= 160)) return;
            const goals = allAdvancements().filter(goal => isTabEnabled(goal.tab) && !goal.id.startsWith("server_milestones:"));
            if (!goals.length) return;
            const counts = players.map(id => {
                if (!hasRecord(id)) return null;
                const record = peekRecord(id);
                return goals.reduce((n, goal) => n + Number(record.isDone(goal.id)), 0);
            });
            system.sendScriptEvent("economy:profile_progress_reply", JSON.stringify({request, players, counts, total: goals.length}));
        } catch { /* Missing progress remains unavailable to the profile. */ }
    }, { namespaces: ["economy"] });
}
