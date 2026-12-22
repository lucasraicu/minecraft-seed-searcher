/**
 * Items players may never sell through the market (stalls, stock and pack listings).
 * Whole namespaces are blocked so new items from the same add-on are covered too:
 * - effect99:  Gravestones: every grave block, the grave key and the admin key
 * - ba:        Advancements: the advancements book and its placeholder item
 * - economy:   Economy: server card, bounty compass, storage builder, admin tool
 * Returns the player-facing reason, or undefined when the item may be listed.
 */
export function listingBlockReason(typeId: string): string | undefined {
  const id = typeId.trim().toLowerCase();
  if (id.startsWith('effect99:')) return 'Gravestones and grave keys can’t be sold.';
  if (id.startsWith('ba:')) return 'The Advancements book can’t be sold.';
  if (id.startsWith('economy:')) return 'Server Cards, compasses and other server items can’t be sold.';
  return undefined;
}
