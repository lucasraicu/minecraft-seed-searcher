/**
 * Wire format shared by the script-side encoder (ui/screenEncoder.js) and the
 * JSON-UI generator (tools/ui/build_ui.mjs). Each form button's text is a
 * fixed-width record the JSON-UI slices with '%.Ns' formatting.
 *
 *  [KIND][TAB][FRAME..........][TOKENS.........][PROGRESS][PCT][TITLE.........][DESC...]
 *
 * Tokens are "~" + an upper-case letter + a lower-case letter, so the UI can
 * test them with a plain substring check.
 */
export const SPEC = {
  KIND_AT: 0, KIND_LEN: 4,
  TAB_AT: 4, TAB_LEN: 2,
  FRAME_AT: 6, FRAME_LEN: 24,
  TOK_AT: 30, TOK_LEN: 160,
  PROG_AT: 190, PROG_LEN: 16,
  PCT_AT: 206, PCT_LEN: 4,
  TITLE_AT: 210, TITLE_LEN: 120,
  DESC_AT: 330,

  /** Bits available for node X / Y / spine lengths, in pixels. */
  X_BITS: 9,
  Y_BITS: 11,
  L_BITS: 11,
  /**
   * Tab slots (8 above the window, 8 below). Button 0 is the meta record and tabs are
   * always buttons 1..28 (unused slots are empty records): 8 above the window, 8 below,
   * then 6 down the left and 6 down the right, as Java fills them.
   */
  TAB_SLOTS: 28,
  TABS_PER_ROW: 8,
  TABS_PER_SIDE: 6,
  /** A side column's height (6 tabs, 4px apart): it's centred on the window. */
  SIDE_TABS_H: 6 * 32 - 4,

  KIND_NODE: "BAN|",
  KIND_TAB: "BAT|",
  KIND_LABEL: "BAL|",
  KIND_META: "BAM|",

  PAD_FIELD: "$",
  PAD_TOKENS: ".",
};

/** Lower-case letter used for bit n of a bit-set token group. */
export const BIT_LETTERS = "abcdefghijklmnop";

/** Token for bit `bit` of group `group` (an upper-case letter). */
export function bitToken(group, bit) {
  return "~" + group + BIT_LETTERS[bit];
}

/** Token groups. */
export const TOK = {
  X: "X", // node x position bits
  Y: "Y", // node y position bits
  UP: "U", // spine length above the node
  DOWN: "V", // spine length below the node
  TAB: "T", // tab index (one-hot, letter = slot)
  HEIGHT: "H", // tab canvas height bits
  FLAG: "F", // flags, see FLAGS
};

export const FLAGS = {
  HAS_CHILDREN: "~Fc",
  TOOLTIP_LEFT: "~Fl",
  SELECTED: "~Fs",
  HAS_PROGRESS: "~Fp",
  CHALLENGE: "~Fx",
  OBTAINED: "~Fo",
  EMPTY: "~Fe",
  HAS_PARENT: "~Fh",
};

/** Which edge of the window tab slot k sits on, and its place along that edge. */
export function tabPlace(k) {
  const row = SPEC.TABS_PER_ROW, side = SPEC.TABS_PER_SIDE;
  if (k < row) return { side: "above", i: k };
  if (k < 2 * row) return { side: "below", i: k - row };
  if (k < 2 * row + side) return { side: "left", i: k - 2 * row };
  return { side: "right", i: k - 2 * row - side };
}

/**
 * Widget grid. Java spaces columns 28px apart, which leaves 2px between frames and makes
 * horizontal connectors look like dots; 32px leaves room for a visible line. Rows are Java's 27px.
 */
export const GRID = { COL: 32, ROW: 27, FRAME: 26 };

/**
 * The window's title bar, in pixels from the window's top left (tools/ui/build_ui.mjs and the
 * website preview both use these). The inset (the tree's frame) starts at BAR; the close
 * button (the game's common.close_button, resized) sits inside the bar.
 */
export const WINDOW = {
  BAR: 23, // inset top: the bar's height
  TITLE_Y: 9, // title label top (10px tall, centred in the bar)
  CLOSE: 17, // close button size
  CLOSE_INSET: 4, // close button distance from the top and right edges
  MAX_H: 236, // the window's height when the screen has room (it shrinks on short screens)
  VIEW_H: 236 - 33, // the tree's viewport at that height: MAX_H less the bar and the inset's frame
};

/**
 * Connector lines, in pixels from a node's origin (its frame covers +3..+28, its row centre
 * is +13). Same rules as Java's AdvancementWidget.drawConnectivity: a 1px white core with a
 * 3px black outline, where every outline is drawn before every core, so corners, T junctions
 * and crossings join cleanly. tabLayout.js connectorRects() turns these into rectangles;
 * tools/ui/build_ui.mjs draws the same ones.
 */
export const LINES = {
  ROW: 13, // row centre
  SPINE: GRID.COL, // the vertical line's core column: the child column's origin
  STUB_OUT: 27, // the parent's horizontal line starts under its frame's right edge
  STUB_IN_END: 4, // a child's horizontal line ends under its frame's left edge
};
