/**
 * Data-only definitions: an addon with no scripts adds tabs and advancements
 * through item files. An item can carry any of three components, each holding
 * the same fields as BA.tab() / BA.advancement() / one criterion:
 *
 *   "ba:tab":         { "id": "map", "title": "Treasure Hunt", ... }
 *   "ba:advancement": { "id": "found_map", "tab": "map", ...,
 *                       "criterion": { "trigger": "inventory_changed", "item": "filled_map" } }
 *   "ba:criterion":   { "advancement": "pirate", "name": "emerald",
 *                       "trigger": "inventory_changed", "item": "emerald" }
 *
 * Bedrock rejects component parameters nested deeper than an object (or a list
 * of lists) inside the component, so an advancement can't hold a "criteria"
 * map. It takes one inline "criterion"; advancements with more criteria get
 * extra ba:criterion items that name it.
 *
 * Either component may also hold "english" (lang key -> English text, for
 * Discord). The plugin namespace is the item's namespace unless "plugin" is
 * set. Items are read once when the world loads, in item id order. See
 * docs/PLUGINS.md.
 */
import { ItemStack, ItemTypes, system } from "@minecraft/server";
import { log, guard } from "../core/log.js";
import { registerDefinitions } from "./bridge.js";

/** Newest definition format this loader understands (definitions may set "format"). */
export const SUPPORTED_FORMAT = 1;

export const TAB_COMPONENT = "ba:tab";
export const ADVANCEMENT_COMPONENT = "ba:advancement";
export const CRITERION_COMPONENT = "ba:criterion";
const COMPONENTS = [TAB_COMPONENT, ADVANCEMENT_COMPONENT, CRITERION_COMPONENT];

/** Registers the components; the game drops the parameters of unregistered ones. */
export function registerDefinitionComponents() {
  system.beforeEvents.startup.subscribe(({ itemComponentRegistry }) => {
    for (const name of COMPONENTS) guard(`register ${name}`, () => itemComponentRegistry?.registerCustomComponent(name, {}));
  });
}

function paramsOf(stack, name) {
  if (!stack.hasComponent(name)) return undefined;
  const params = stack.getComponent(name)?.customComponentParameters?.params;
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    log.warn(`${stack.typeId}: "${name}" must be an object`);
    return undefined;
  }
  // An empty component is a placeholder (BedrockAdvancements' own item uses one).
  if (!Object.keys(params).length) return undefined;
  if (Number(params.format) > SUPPORTED_FORMAT) log.warn(`${stack.typeId} was made for a newer BedrockAdvancements (definition format ${params.format}); update BedrockAdvancements if it doesn't work`);
  return params;
}

const namespaceOf = (itemId, def) => String(def.plugin ?? itemId.split(":")[0]);
const qualify = (ns, id) => (String(id).includes(":") ? String(id) : `${ns}:${id}`);

/** Reads every addon item's definitions. Returns the ids of the items used. */
export function loadItemDefinitions() {
  const found = [];
  const ids = ItemTypes.getAll()
    .map((t) => t.id)
    .filter((id) => !id.startsWith("minecraft:"))
    .sort();
  for (const id of ids) {
    guard(id, () => {
      const stack = new ItemStack(id);
      const [tab, adv, crit] = COMPONENTS.map((name) => paramsOf(stack, name));
      if (tab || adv || crit) found.push({ id, tab, adv, crit });
    });
  }

  // Extra criteria, grouped by the full id of the advancement they belong to.
  const extra = new Map();
  for (const { id, crit } of found) {
    if (!crit) continue;
    if (!crit.advancement) {
      log.warn(`${id}: "${CRITERION_COMPONENT}" needs "advancement"`);
      continue;
    }
    const { advancement, name, plugin, format: _format, ...def } = crit;
    const key = qualify(namespaceOf(id, crit), advancement);
    if (!extra.has(key)) extra.set(key, []);
    extra.get(key).push({ id, name: String(name ?? id.split(":")[1]), def });
  }

  const used = new Set();
  const register = (id, { format: _format, ...def }, payload) => {
    if (registerDefinitions({ plugin: namespaceOf(id, def), english: def.english, ...payload }, id)) used.add(id);
  };
  // Tabs first, so the order inside a tab follows the advancement items alone.
  for (const { id, tab } of found) if (tab) register(id, tab, { tabs: [tab] });
  for (const { id, adv } of found) {
    if (!adv) continue;
    const { criterion, criteria: _ignored, format: _format, ...rest } = adv;
    const criteria = {};
    if (criterion && typeof criterion === "object") criteria[String(criterion.name ?? "done")] = criterion;
    const key = qualify(namespaceOf(id, adv), adv.id);
    for (const c of extra.get(key) ?? []) {
      criteria[c.name] = c.def;
      used.add(c.id);
    }
    extra.delete(key);
    register(id, adv, { advancements: [{ ...rest, criteria }] });
  }
  for (const [key, list] of extra) log.warn(`${list.map((c) => c.id).join(", ")}: no advancement ${key} for this criterion`);
  return [...used];
}
