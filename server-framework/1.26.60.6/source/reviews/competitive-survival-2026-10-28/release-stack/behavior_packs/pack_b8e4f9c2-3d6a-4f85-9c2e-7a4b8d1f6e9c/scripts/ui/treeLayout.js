/**
 * Port of Java Edition's TreeNodePosition (a Buchheim/Walker tidy-tree layout).
 * Produces the same column/row placement Java uses on its advancement screen:
 * x = depth, y = (fractional) row. Rows are later multiplied by 27px and
 * columns by 28px, exactly like Java's AdvancementWidget.
 */

class TreeNode {
  /**
   * @param {{ id: string, children: any[] }} node
   * @param {TreeNode | null} parent
   * @param {TreeNode | null} previousSibling
   * @param {number} childIndex
   * @param {number} x
   */
  constructor(node, parent, previousSibling, childIndex, x) {
    this.node = node;
    this.parent = parent;
    this.previousSibling = previousSibling;
    this.childIndex = childIndex;
    this.children = [];
    this.ancestor = this;
    this.thread = null;
    this.x = x;
    this.y = -1;
    this.mod = 0;
    this.change = 0;
    this.shift = 0;

    let prev = null;
    for (const child of node.children) {
      prev = new TreeNode(child, this, prev, this.children.length + 1, this.x + 1);
      this.children.push(prev);
    }
  }

  firstWalk() {
    if (this.children.length === 0) {
      this.y = this.previousSibling ? this.previousSibling.y + 1 : 0;
      return;
    }
    let defaultAncestor = null;
    for (const child of this.children) {
      child.firstWalk();
      defaultAncestor = child.apportion(defaultAncestor ?? child);
    }
    this.executeShifts();
    const mid = (this.children[0].y + this.children[this.children.length - 1].y) / 2;
    if (this.previousSibling) {
      this.y = this.previousSibling.y + 1;
      this.mod = this.y - mid;
    } else {
      this.y = mid;
    }
  }

  secondWalk(offsetY, depth, minY) {
    this.y += offsetY;
    this.x = depth;
    if (this.y < minY) minY = this.y;
    for (const child of this.children) minY = child.secondWalk(offsetY + this.mod, depth + 1, minY);
    return minY;
  }

  thirdWalk(offsetY) {
    this.y += offsetY;
    for (const child of this.children) child.thirdWalk(offsetY);
  }

  executeShifts() {
    let shift = 0;
    let change = 0;
    for (let i = this.children.length - 1; i >= 0; i--) {
      const child = this.children[i];
      child.y += shift;
      child.mod += shift;
      change += child.change;
      shift += child.shift + change;
    }
  }

  previousOrThread() {
    if (this.thread) return this.thread;
    return this.children.length ? this.children[0] : null;
  }

  nextOrThread() {
    if (this.thread) return this.thread;
    return this.children.length ? this.children[this.children.length - 1] : null;
  }

  apportion(defaultAncestor) {
    if (!this.previousSibling) return defaultAncestor;
    let vir = this;
    let vor = this;
    let vil = this.previousSibling;
    let vol = this.parent.children[0];
    let sir = this.mod;
    let sor = this.mod;
    let sil = vil.mod;
    let sol = vol.mod;
    while (vil.nextOrThread() && vir.previousOrThread()) {
      vil = vil.nextOrThread();
      vir = vir.previousOrThread();
      vol = vol.previousOrThread();
      vor = vor.nextOrThread();
      vor.ancestor = this;
      const shift = vil.y + sil - (vir.y + sir) + 1;
      if (shift > 0) {
        vil.getAncestor(this, defaultAncestor).moveSubtree(this, shift);
        sir += shift;
        sor += shift;
      }
      sil += vil.mod;
      sir += vir.mod;
      sol += vol.mod;
      sor += vor.mod;
    }
    if (vil.nextOrThread() && !vor.nextOrThread()) {
      vor.thread = vil.nextOrThread();
      vor.mod += sil - sor;
    } else {
      if (vir.previousOrThread() && !vol.previousOrThread()) {
        vol.thread = vir.previousOrThread();
        vol.mod += sir - sol;
      }
      defaultAncestor = this;
    }
    return defaultAncestor;
  }

  moveSubtree(node, shift) {
    const f = node.childIndex - this.childIndex;
    if (f !== 0) {
      node.change -= shift / f;
      this.change += shift / f;
    }
    node.shift += shift;
    node.y += shift;
    node.mod += shift;
  }

  getAncestor(self, other) {
    return this.ancestor && self.parent.children.includes(this.ancestor) ? this.ancestor : other;
  }

  collect(out) {
    out.set(this.node.id, { x: this.x, y: this.y });
    for (const child of this.children) child.collect(out);
  }
}

/**
 * Lays out one tree.
 * @param {{ id: string, children: any[] }} root  nested nodes, children in display order
 * @returns {Map<string, { x: number, y: number }>} column (int) and row (float) per id
 */
export function layoutTree(root) {
  const pos = new TreeNode(root, null, null, 1, 0);
  pos.firstWalk();
  const minY = pos.secondWalk(0, 0, pos.y);
  if (minY < 0) pos.thirdWalk(-minY);
  const out = new Map();
  pos.collect(out);
  return out;
}
