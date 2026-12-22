/**
 * Where a tab's advancements go on the advancement screen, and the connector
 * lines between them. Pure: it takes plain data and imports nothing from the
 * game, so the creator website (web/) runs this same file for its preview.
 */
import { layoutTree } from "./treeLayout.js";
import { GRID, LINES, WINDOW } from "./screenSpec.js";

export const CANVAS_W = 288;
const PAD_TOP = 6;
const PAD_BOTTOM = 8;
const LABEL_H = 13;

/**
 * @typedef {object} LayoutAdv
 * @property {string} id
 * @property {string} [parent]
 * @property {number} [order]
 * @property {number} index        registration order
 * @property {string} [section]
 * @property {{ x: number, y: number }} [position]
 */

/**
 * @typedef {object} Layout
 * @property {Map<string, { x: number, y: number }>} pos  pixel position of each advancement's widget
 * @property {{ x: number, y: number, title: string }[]} labels
 * @property {number} height
 * @property {string[]} warnings
 */

/** Children of each advancement in display order (parents outside the tab don't count). */
export function childMap(advs) {
  const ids = new Set(advs.map((a) => a.id));
  const children = new Map();
  for (const a of advs) {
    if (!a.parent || !ids.has(a.parent)) continue;
    if (!children.has(a.parent)) children.set(a.parent, []);
    children.get(a.parent).push(a);
  }
  for (const list of children.values()) list.sort((x, y) => (x.order ?? 0) - (y.order ?? 0) || x.index - y.index);
  return children;
}

/**
 * @param {{ layout?: string, columns?: number, sections?: { id: string, title: string }[] }} tab
 * @param {LayoutAdv[]} advs  the tab's advancements, in registration order
 * @returns {Layout}
 */
export function layoutTab(tab, advs) {
  const pos = new Map();
  const labels = [];
  const warnings = [];
  let height = PAD_TOP;

  if (tab.layout === "list") {
    // Rows in section order: the screen stacks them, so positions are only the order
    // (labels and advancements share one sequence through y).
    const tabSections = tab.sections ?? [];
    const sections = tabSections.length ? tabSections : [{ id: undefined, title: "" }];
    const known = new Set(tabSections.map((s) => s.id));
    let y = 0;
    for (const section of sections) {
      const members = advs.filter((a) => (section.id === undefined ? true : a.section === section.id || (!known.has(a.section) && section === sections[sections.length - 1])));
      if (!members.length) continue;
      if (section.title) labels.push({ x: 0, y: y++, title: section.title });
      for (const a of members) pos.set(a.id, { x: 0, y: y++ });
    }
    return { pos, labels, height: 0, warnings };
  }

  if (tab.layout === "grid") {
    const cols = tab.columns ?? 9;
    const ox = Math.floor((CANVAS_W - cols * GRID.COL) / 2);
    const tabSections = tab.sections ?? [];
    const sections = tabSections.length ? tabSections : [{ id: undefined, title: "" }];
    const known = new Set(tabSections.map((s) => s.id));
    let y = PAD_TOP;
    for (const section of sections) {
      const members = advs.filter((a) => (section.id === undefined ? true : a.section === section.id || (!known.has(a.section) && section === sections[sections.length - 1])));
      if (!members.length) continue;
      if (section.title) {
        labels.push({ x: ox + 3, y, title: section.title });
        y += LABEL_H;
      }
      members.forEach((a, i) => pos.set(a.id, { x: ox + (i % cols) * GRID.COL, y: y + Math.floor(i / cols) * GRID.ROW }));
      y += Math.ceil(members.length / cols) * GRID.ROW + 4;
    }
    height = y + PAD_BOTTOM;
  } else if (tab.layout === "manual") {
    let maxX = 0;
    let maxY = 0;
    for (const a of advs) {
      const p = a.position ?? { x: 0, y: 0 };
      pos.set(a.id, { x: Math.round(p.x * GRID.COL), y: Math.round(p.y * GRID.ROW) + PAD_TOP });
      maxX = Math.max(maxX, p.x * GRID.COL + GRID.COL);
      maxY = Math.max(maxY, p.y * GRID.ROW + GRID.ROW);
    }
    const ox = Math.max(0, Math.floor((CANVAS_W - maxX) / 2));
    for (const p of pos.values()) p.x += ox;
    height = PAD_TOP + maxY + PAD_BOTTOM;
  } else {
    // Java tree layout; several roots are stacked with a row between them.
    const ids = new Set(advs.map((a) => a.id));
    const children = childMap(advs);
    const roots = advs.filter((a) => !a.parent || !ids.has(a.parent));
    const toNode = (a) => ({ id: a.id, children: (children.get(a.id) ?? []).map(toNode) });
    let y = PAD_TOP;
    let maxX = 0;
    const placed = [];
    for (const root of roots) {
      const tree = layoutTree(toNode(root));
      let maxRow = 0;
      for (const [id, p] of tree) {
        placed.push([id, p.x * GRID.COL, y + Math.floor(p.y * GRID.ROW)]);
        maxX = Math.max(maxX, p.x * GRID.COL + GRID.COL);
        maxRow = Math.max(maxRow, p.y);
      }
      y += Math.floor(maxRow * GRID.ROW) + GRID.ROW * 2;
    }
    if (maxX > CANVAS_W) warnings.push(`${Math.ceil(maxX / GRID.COL)} columns deep; only ${CANVAS_W / GRID.COL} fit on screen`);
    const ox = Math.max(0, Math.floor((CANVAS_W - maxX) / 2));
    for (const [id, x, py] of placed) pos.set(id, { x: x + ox, y: py });
    height = y - GRID.ROW + PAD_BOTTOM;
  }

  // A short tab sits in the middle of the viewport, as Java centres its trees.
  height = Math.max(height, 40);
  if (height < WINDOW.VIEW_H) {
    const pad = Math.floor((WINDOW.VIEW_H - height) / 2);
    for (const p of pos.values()) p.y += pad;
    for (const l of labels) l.y += pad;
    height = WINDOW.VIEW_H;
  }
  return { pos, labels, height, warnings };
}

/**
 * What the screen draws for one visible node: its position, the spine to its
 * visible children, the stub to its parent, and which side its tooltip opens on.
 * @param {"tree" | "grid" | "manual" | undefined} layoutKind
 * @param {Layout} layout
 * @param {LayoutAdv} adv
 * @param {LayoutAdv[]} children   its children, in display order
 * @param {(id: string) => boolean} isShown  whether an advancement of this tab is drawn
 */
export function nodeGeometry(layoutKind, layout, adv, children, isShown) {
  const p = layout.pos.get(adv.id);
  let up = 0;
  let down = 0;
  let visibleChildren = 0;
  const tree = (layoutKind ?? "tree") === "tree";
  if (tree) {
    for (const child of children) {
      if (!isShown(child.id) || !layout.pos.has(child.id)) continue;
      const cp = layout.pos.get(child.id);
      visibleChildren++;
      up = Math.max(up, p.y - cp.y);
      down = Math.max(down, cp.y - p.y);
    }
  }
  return {
    x: p.x,
    y: p.y,
    up,
    down,
    hasChildren: visibleChildren > 0,
    hasParent: tree && !!adv.parent && layout.pos.has(adv.parent) && isShown(adv.parent),
    tooltipLeft: p.x + GRID.COL / 2 > CANVAS_W / 2,
  };
}

/**
 * The rectangles a node draws for its connector lines, in canvas pixels: black
 * `outline` ones and white `core` ones. Draw every node's outlines before any
 * core (as Java does), and draw the frames on top.
 *
 * Java's drawConnectivity, with i/l under the parent/child frames, j the spine,
 * k/m the parent/child row centres:
 *   outline: rows k-1 and k+1 from i to j, row k from i to j+1;
 *            rows m-1..m+1 from j-1 to l; columns j-1 and j+1 between k and m
 *   core:    row k from i to j; row m from j to l; column j between k and m
 * A parent draws its side (with the spine reaching its furthest children: `up`
 * and `down` pixels), each child draws its own.
 * @param {{ x: number, y: number, up: number, down: number, hasChildren: boolean, hasParent: boolean }} n
 */
export function connectorRects(n) {
  const outline = [];
  const core = [];
  const k = n.y + LINES.ROW;
  const j = n.x + LINES.SPINE;
  if (n.hasChildren) {
    const i = n.x + LINES.STUB_OUT;
    outline.push({ x: i, y: k - 1, w: j - i + 1, h: 3 }, { x: j + 1, y: k, w: 1, h: 1 });
    core.push({ x: i, y: k, w: j - i + 1, h: 1 });
    if (n.up > 0) {
      outline.push({ x: j - 1, y: k - n.up, w: 3, h: n.up });
      core.push({ x: j, y: k - n.up, w: 1, h: n.up });
    }
    if (n.down > 0) {
      outline.push({ x: j - 1, y: k + 1, w: 3, h: n.down });
      core.push({ x: j, y: k + 1, w: 1, h: n.down });
    }
  }
  if (n.hasParent) {
    const cj = n.x; // the parent's spine is this column's origin
    const l = n.x + LINES.STUB_IN_END;
    outline.push({ x: cj - 1, y: k - 1, w: l - cj + 2, h: 3 });
    core.push({ x: cj, y: k, w: l - cj + 1, h: 1 });
  }
  return { outline, core };
}
