/**
 * Encodes tabs and advancement nodes into the fixed-width button records the
 * JSON-UI screen (RP ui/ba_screen.json) decodes. See screenSpec.js.
 */
import { SPEC, TOK, FLAGS, BIT_LETTERS, bitToken } from "./screenSpec.js";

/** Characters with special meaning in the wire format, stripped from free text. */
const RESERVED = /[~$]/g;

/**
 * Bedrock's '%.Ns' formatting counts UTF-8 bytes, so fixed-width fields are
 * padded and truncated by byte length rather than by string length.
 */
function utf8Length(str) {
  let len = 0;
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    len += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return len;
}

function fit(str, width, pad) {
  let out = "";
  let used = 0;
  for (const ch of str) {
    const n = utf8Length(ch);
    if (used + n > width) break;
    out += ch;
    used += n;
  }
  return out + pad.repeat(width - used);
}

function bits(group, value, count) {
  let out = "";
  const v = Math.max(0, Math.min((1 << count) - 1, Math.round(value)));
  for (let b = 0; b < count; b++) if (v & (1 << b)) out += bitToken(group, b);
  return out;
}

export function cleanText(text) {
  return String(text ?? "").replace(RESERVED, "");
}

/** Tab index as two letters ("Ta", "Tb", ...): purely numeric fields get coerced to numbers by JSON-UI. */
export function tabCode(tab) {
  return "T" + BIT_LETTERS[tab];
}

function record(kind, tab, frame, tokens, progress, pct, title, desc) {
  return (
    kind +
    tabCode(tab) +
    fit(frame, SPEC.FRAME_LEN, SPEC.PAD_FIELD) +
    fit(tokens, SPEC.TOK_LEN, SPEC.PAD_TOKENS) +
    fit(progress, SPEC.PROG_LEN, SPEC.PAD_FIELD) +
    // Letter-prefixed: purely numeric fields don't survive JSON-UI string formatting.
    "P" + String(Math.max(0, Math.min(100, Math.round(pct)))).padStart(SPEC.PCT_LEN - 1, "0") +
    fit(cleanText(title), SPEC.TITLE_LEN, SPEC.PAD_FIELD) +
    cleanText(desc)
  );
}

/**
 * @param {object} n
 * @param {number} n.tab        tab slot (0..15)
 * @param {number} n.x          pixel x of the widget origin inside the canvas
 * @param {number} n.y          pixel y of the widget origin
 * @param {string} n.frame      frame texture name, e.g. "task_obtained"
 * @param {number} [n.up]       spine length above the node (px), when it has children
 * @param {number} [n.down]     spine length below the node (px)
 * @param {boolean} [n.hasChildren]
 * @param {boolean} [n.hasParent]   draws the connector stub on the left
 * @param {boolean} [n.tooltipLeft]
 * @param {boolean} [n.challenge]
 * @param {boolean} [n.obtained]
 * @param {string} [n.progress] e.g. "12/50"
 * @param {number} [n.percent]  0..100, drives the gold part of the title bar
 * @param {string} n.title      lang key or plain text
 * @param {string} n.description lang key or plain text
 */
export function encodeNode(n) {
  let tokens = bits(TOK.X, n.x, SPEC.X_BITS) + bits(TOK.Y, n.y, SPEC.Y_BITS);
  if (n.hasChildren) {
    tokens += FLAGS.HAS_CHILDREN + bits(TOK.UP, n.up ?? 0, SPEC.L_BITS) + bits(TOK.DOWN, n.down ?? 0, SPEC.L_BITS);
  }
  if (n.hasParent) tokens += FLAGS.HAS_PARENT;
  if (n.tooltipLeft) tokens += FLAGS.TOOLTIP_LEFT;
  if (n.challenge) tokens += FLAGS.CHALLENGE;
  if (n.obtained) tokens += FLAGS.OBTAINED;
  if (n.progress) tokens += FLAGS.HAS_PROGRESS;
  if (n.selected) tokens += FLAGS.SELECTED;
  return record(n.label ? SPEC.KIND_LABEL : SPEC.KIND_NODE, n.tab, n.frame, tokens, n.progress ?? "", n.percent ?? 0, n.title, n.description);
}

/**
 * A tab button. Unused slots get an empty record (hidden) so slot indexes stay fixed.
 * @param {{ selected?: boolean, about?: boolean, title?: string, unused?: boolean }} t
 */
export function encodeTab(t) {
  let tokens = "";
  if (t.unused) tokens += FLAGS.EMPTY;
  if (t.selected) tokens += FLAGS.SELECTED;
  return record(SPEC.KIND_TAB, 0, "", tokens, "", 0, t.title ?? "", "");
}

/**
 * The first button: what the selected tab needs.
 * @param {object} m
 * @param {string} m.title        selected tab's title (shown in the window header)
 * @param {string} [m.owner]      whose advancements these are, when not the viewer's
 * @param {number} m.height       canvas height in px
 * @param {string} m.background   tiled background texture
 * @param {boolean} [m.empty]     nothing to show yet
 * @param {boolean} [m.about]     the About tab is selected
 */
export function encodeMeta(m) {
  let tokens = bits(TOK.HEIGHT, m.height ?? 0, SPEC.Y_BITS);
  if (m.empty) tokens += FLAGS.EMPTY;
  return record(SPEC.KIND_META, 0, "", tokens, m.owner ?? "", 0, m.title, m.background ?? "");
}
