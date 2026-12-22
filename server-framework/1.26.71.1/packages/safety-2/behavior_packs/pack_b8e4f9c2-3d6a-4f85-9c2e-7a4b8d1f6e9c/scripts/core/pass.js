/**
 * Values read once per scheduler pass. A pass is one synchronous run of the per-player scheduler:
 * no other script callback can run inside it, and a player's name, id and surveyor tag cannot change
 * during it, so the first read is reused by every task in the pass. Outside a pass every call reads
 * the live value, exactly as before.
 */
let active = null;

/** Runs fn with a fresh per-pass cache. */
export function inPass(fn) {
  const previous = active;
  active = { values: new Map(), checked: null };
  try {
    fn();
  } finally {
    active = previous;
  }
}

/** read() once per pass for this player and key; a read that throws is not cached. */
export function passValue(player, key, read) {
  if (!active) return read();
  let values = active.values.get(player);
  if (!values) active.values.set(player, (values = new Map()));
  if (values.has(key)) return values.get(key);
  const value = read();
  values.set(key, value);
  return value;
}

/** Records the players the scheduler confirmed online (isValid) for the rest of this pass. */
export function setCheckedPlayers(players) {
  if (active) active.checked = new Set(players);
}

/** True only inside a pass, for a player the scheduler confirmed online in that pass. */
export function checkedInPass(player) {
  return active?.checked?.has(player) === true;
}
