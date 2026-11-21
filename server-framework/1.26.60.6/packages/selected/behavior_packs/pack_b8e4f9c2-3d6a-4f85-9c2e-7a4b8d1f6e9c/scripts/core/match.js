/**
 * Small matchers used by declarative criteria.
 *
 * A "spec" is one of:
 *  - "minecraft:diamond" or "diamond"  exact type id ("minecraft:" is implied)
 *  - "#tag"                            item/block tag (items: ItemStack.hasTag, blocks: Block.hasTag)
 *  - "family:monster"                  entity type family
 *  - "*"                               anything
 *  - an array of the above             any of them
 */

export function fullId(id) {
  if (typeof id !== "string") return id;
  return id.includes(":") ? id : `minecraft:${id}`;
}

/**
 * @param {string | string[] | undefined} spec
 * @returns {(typeId: string | undefined, thing?: any) => boolean}
 */
export function matcher(spec) {
  if (spec === undefined || spec === null || spec === "*") return () => true;
  const parts = (Array.isArray(spec) ? spec : [spec]).map(String);
  const ids = new Set();
  const tags = [];
  const families = [];
  let any = false;
  for (const p of parts) {
    if (p === "*") any = true;
    else if (p.startsWith("#")) tags.push(p.slice(1));
    else if (p.startsWith("family:")) families.push(p.slice(7));
    else ids.add(fullId(p));
  }
  if (any) return () => true;
  return (typeId, thing) => {
    if (typeId && ids.has(typeId)) return true;
    if (thing && tags.length) {
      try {
        for (const t of tags) if (thing.hasTag?.(t) || thing.hasTag?.(fullId(t))) return true;
      } catch {
        // Not taggable.
      }
    }
    if (thing && families.length) {
      try {
        const fam = thing.getComponent?.("minecraft:type_family");
        if (fam) for (const f of families) if (fam.hasTypeFamily(f)) return true;
      } catch {
        // No family component.
      }
    }
    return false;
  };
}

/** Exact ids in a spec (for indexing), or undefined if the spec isn't a plain id list. */
export function plainIds(spec) {
  if (spec === undefined || spec === null) return undefined;
  const parts = Array.isArray(spec) ? spec : [spec];
  if (parts.some((p) => typeof p !== "string" || p === "*" || p.startsWith("#") || p.startsWith("family:"))) return undefined;
  return parts.map(fullId);
}
