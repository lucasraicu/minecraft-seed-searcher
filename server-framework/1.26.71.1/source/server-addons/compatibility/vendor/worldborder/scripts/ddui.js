import { system } from "@minecraft/server";
import { CustomForm, DataDrivenScreenClosedReason } from "@minecraft/server-ui";

// Helpers for the data-driven UI (DDUI) screens, as used in BedrockAdvancements2 and
// Unknown Block Remover (copied from Bedrock Chunk Loader).
// Labels render § colour codes; buttons, toggles and dropdown entries show them literally,
// so those stay plain text.

const NBSP = " ";
const wait = (ticks) => new Promise(resolve => system.runTimeout(() => resolve(undefined), ticks));

/** Label text with colour codes: DDUI drops a plain space next to a § code, so those become non-breaking. */
export function rich(text) {
    return text.replace(/(§.) /g, `$1${NBSP}`).replace(/ (?=§)/g, NBSP);
}

/** Shows a DDUI screen, retrying while the player has another screen open (e.g. chat). Resolves when it closes. */
export async function present(form) {
    for (let i = 0; i < 20; i++) {
        const result = await form.show();
        const reason = typeof result === "object" ? result.closeReason : result;
        if (reason !== DataDrivenScreenClosedReason.UserBusy) return result;
        await wait(10);
    }
    return undefined;
}

/** Closes `form` and opens the next screen. */
export function go(form, next) {
    if (form.isShowing()) form.close();
    system.run(next);
}

/** Calls `refresh` now and every `ticks` while `form` is showing. Returns a function that stops it. */
export function live(form, refresh, ticks = 20) {
    refresh();
    const id = system.runInterval(() => {
        if (form.isShowing()) refresh();
    }, ticks);
    return () => system.clearRun(id);
}

/**
 * Wraps `fn` so it runs once, `ticks` after the last call. Sliders report every step
 * while they're dragged; this applies only where the player lets go.
 * @template {unknown[]} A
 * @param {(...args: A) => void} fn
 * @returns {(...args: A) => void}
 */
export function debounce(fn, ticks = 10) {
    let pending;
    return (...args) => {
        if (pending !== undefined) system.clearRun(pending);
        pending = system.runTimeout(() => {
            pending = undefined;
            fn(...args);
        }, ticks);
    };
}

/**
 * A yes/no question. Resolves true for "yes". A CustomForm whose buttons run callbacks rather than
 * a MessageBox: in BedrockAdvancements2, MessageBoxResult.selection numbering left changes unapplied.
 */
export async function confirm(player, title, body, yes) {
    let answer = false;
    const form = new CustomForm(player, title);
    form
        .label(rich(body))
        .spacer()
        .button(yes, () => {
            answer = true;
            if (form.isShowing()) form.close();
        })
        .button("Cancel", () => {
            if (form.isShowing()) form.close();
        });
    await present(form);
    return answer;
}
