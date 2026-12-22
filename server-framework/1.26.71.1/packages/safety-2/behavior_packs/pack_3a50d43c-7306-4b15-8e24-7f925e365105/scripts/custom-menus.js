// Part B custom-menu switch for vendor packs (Grave, Land Claim).
//
// Canonical copy; vendor packs get an identical copy in scripts/ (tests/menu_style_test.mjs).
// Economy owns the operator switch (world property economy:shop_grid_v1, private to its pack)
// and mirrors it to a world scoreboard: objective economy_ui, fake player custom_menus,
// 1 = on, 0 = off (economy src/gameplay/ui/menu.ts syncCustomUiMirror). Anything else - no
// objective, no participant, another value, or any error - means off: the stock forms.
import { world } from '@minecraft/server';

export const SWITCH_OBJECTIVE = 'economy_ui';
export const SWITCH_PARTICIPANT = 'custom_menus';

export function customMenusEnabled(source = world) {
    try { return source.scoreboard.getObjective(SWITCH_OBJECTIVE)?.getScore(SWITCH_PARTICIPANT) === 1; }
    catch { return false; }
}
