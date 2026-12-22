/**
 * Drop-in plugins.
 *
 * To add a plugin: copy its folder into scripts/plugins/, import it below and
 * add it to PLUGINS. That's it. See docs/PLUGINS.md.
 */
import { guard } from "../core/log.js";
import example from "./example/index.js";

export const PLUGINS = [
  // example,
];

export function registerPlugins() {
  // A broken plugin logs an error instead of stopping the others.
  for (const plugin of PLUGINS) guard(`plugin ${plugin.id}`, () => plugin.register());
}
