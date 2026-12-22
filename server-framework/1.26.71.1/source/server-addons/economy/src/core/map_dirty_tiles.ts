/** Game-free bookkeeping for the town map wall's changed-tile refresh. */

export const WALL_TILES = 64;
export const WALL_TILE_SIZE = 256;
/** The wall is only refreshed when the World Border confirms this centre. */
export const WALL_CENTER = { x: -64, z: -64 } as const;
/** Refresh slots start at every :00 and :30 (Chicago offsets are whole hours). */
export const REFRESH_SLOT_MS = 30 * 60 * 1000;
export const TPS_WINDOW_SAMPLES = 10;
export const TPS_START_MIN = 18;
export const TPS_ABORT_BELOW = 15;

/** Operator-tunable refresh limits; the defaults are 18 to start and below 15 to stop. */
export interface TpsLimits { start: number; abort: number }
export const DEFAULT_TPS_LIMITS: TpsLimits = Object.freeze({ start: TPS_START_MIN, abort: TPS_ABORT_BELOW });
export function validTpsLimits(value: unknown): value is TpsLimits {
  const v = value as TpsLimits;
  return !!v && Number.isInteger(v.start) && Number.isInteger(v.abort) && v.start >= 10 && v.start <= 20 && v.abort >= 5 && v.abort < v.start;
}
/** Saved limits; anything missing or invalid falls back to the defaults. */
export function decodeTpsLimits(raw: unknown): TpsLimits {
  try {
    const value: unknown = typeof raw === 'string' ? JSON.parse(raw) : undefined;
    return validTpsLimits(value) ? { start: value.start, abort: value.abort } : { ...DEFAULT_TPS_LIMITS };
  } catch { return { ...DEFAULT_TPS_LIMITS }; }
}

/** Wall tile index (row-major, northwest first) containing a block, or undefined outside the wall. */
export function wallTileAt(x: number, z: number, centerX: number = WALL_CENTER.x, centerZ: number = WALL_CENTER.z): number | undefined {
  if (![x, z, centerX, centerZ].every(Number.isFinite)) return undefined;
  const half = WALL_TILE_SIZE * 4;
  const column = Math.floor((Math.floor(x) - (centerX - half)) / WALL_TILE_SIZE);
  const row = Math.floor((Math.floor(z) - (centerZ - half)) / WALL_TILE_SIZE);
  if (column < 0 || column > 7 || row < 0 || row > 7) return undefined;
  return row * 8 + column;
}

/** A change is visible on the map only at or above the column's topmost block after the change. */
export function surfaceChange(blockY: number, topmostY: number | undefined): boolean {
  return topmostY === undefined || blockY >= topmostY;
}

export function refreshSlot(now: number): number {
  return Math.floor(now / REFRESH_SLOT_MS);
}

/** Fires once when the wall clock enters a new :00/:30 slot; never at start-up. */
export class RefreshClock {
  private slot: number;
  constructor(now: number) { this.slot = refreshSlot(now); }
  due(now: number): boolean {
    const slot = refreshSlot(now);
    if (slot === this.slot) return false;
    this.slot = slot;
    return true;
  }
}

/** What a due slot does before conditions are checked: never overlap, never spawn for a clean wall. */
export function slotAction(running: boolean, dirtyTiles: number): 'skip-running' | 'clean' | 'attempt' {
  return running ? 'skip-running' : dirtyTiles ? 'attempt' : 'clean';
}

/** Parse the persisted dirty list. Corrupt values fail safe to a full redraw. */
export function decodeDirtyTiles(raw: unknown): number[] {
  if (raw === undefined) return [];
  try {
    if (typeof raw !== 'string') throw Error('type');
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || !value.every(i => Number.isInteger(i) && i >= 0 && i < WALL_TILES)) throw Error('shape');
    return [...new Set(value as number[])].sort((a, b) => a - b);
  } catch {
    return Array.from({ length: WALL_TILES }, (_, i) => i);
  }
}

/**
 * Dirty set plus per-tile generations. A tile is cleared only when its
 * generation is unchanged since its redraw began. Writes are coalesced:
 * every change requests one deferred flush until that flush runs.
 */
export class DirtyTiles {
  private readonly dirty = new Set<number>();
  private readonly generations = new Array<number>(WALL_TILES).fill(0);
  private flushQueued = false;
  /** Tile currently being redrawn; changes to it must still bump its generation. */
  drawing: number | undefined;

  constructor(initial: Iterable<number>, private readonly write: (tiles: number[]) => void,
    private readonly defer: (flush: () => void) => void) {
    for (const i of initial) if (Number.isInteger(i) && i >= 0 && i < WALL_TILES) this.dirty.add(i);
  }

  has(i: number): boolean { return this.dirty.has(i); }
  get size(): number { return this.dirty.size; }
  snapshot(): number[] { return [...this.dirty].sort((a, b) => a - b); }
  generation(i: number): number { return this.generations[i] ?? 0; }

  /** True when a change in this tile can alter state, so the (costly) surface probe is worthwhile. */
  wants(i: number): boolean { return !this.dirty.has(i) || this.drawing === i; }

  mark(i: number): void {
    if (!Number.isInteger(i) || i < 0 || i >= WALL_TILES) return;
    this.generations[i]++;
    if (this.dirty.has(i)) return;
    this.dirty.add(i);
    this.queue();
  }

  markAll(): void { for (let i = 0; i < WALL_TILES; i++) this.mark(i); }

  /** Clear after a completed redraw; returns whether the tile is now clean. */
  clearIf(i: number, generation: number): boolean {
    if (this.generations[i] !== generation || !this.dirty.has(i)) return !this.dirty.has(i);
    this.dirty.delete(i);
    this.queue();
    return true;
  }

  flush(): void {
    this.flushQueued = false;
    this.write(this.snapshot());
  }

  private queue(): void {
    if (this.flushQueued) return;
    this.flushQueued = true;
    this.defer(() => this.flush());
  }
}

export interface TpsStatus {
  samples: number;
  averageTps: number | undefined;
  worstTps: number | undefined;
}

/** Rolling window of one-second (20-tick) samples with start/abort hysteresis. */
export class TpsWindow {
  private readonly elapsed: number[] = [];
  private worst: number | undefined;

  constructor(private readonly size = TPS_WINDOW_SAMPLES) {}

  /** Record the wall-clock milliseconds taken by the last 20 ticks. */
  sample(elapsedMs: number): void {
    if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return;
    this.elapsed.push(elapsedMs);
    if (this.elapsed.length > this.size) this.elapsed.shift();
    if (this.full) {
      const tps = this.average()!;
      if (this.worst === undefined || tps < this.worst) this.worst = tps;
    }
  }

  get full(): boolean { return this.elapsed.length >= this.size; }

  /** Ticks completed divided by seconds elapsed across the window. */
  average(): number | undefined {
    if (!this.elapsed.length) return undefined;
    const seconds = this.elapsed.reduce((a, b) => a + b, 0) / 1000;
    return Math.min(20, 20 * this.elapsed.length / seconds);
  }

  canStart(limits: TpsLimits = DEFAULT_TPS_LIMITS): boolean { return this.full && this.average()! >= limits.start; }
  shouldAbort(limits: TpsLimits = DEFAULT_TPS_LIMITS): boolean { const tps = this.average(); return tps !== undefined && tps < limits.abort; }
  status(): TpsStatus { return { samples: this.elapsed.length, averageTps: this.average(), worstTps: this.worst }; }
}

export interface MapRefreshRunSummary {
  at: number;
  mode: 'changed' | 'manual';
  redrawn: number;
  outcome: 'complete' | 'interrupted' | 'failed';
}

export interface MapRefreshStatus {
  tps: TpsStatus;
  lagBlockedSlots: number;
  lagAborts: number;
  skippedWhileRunning: number;
  running: boolean;
  dirty: number;
  lastRun?: MapRefreshRunSummary;
  limits?: TpsLimits;
}

function tps(value: number | undefined): string {
  return value === undefined ? 'measuring' : value.toFixed(1);
}

/** Operator status text; times shown in UTC so they are unambiguous across machines. */
export function formatMapRefreshStatus(status: MapRefreshStatus): string {
  const last = status.lastRun;
  return [
    `Server TPS (last 10 × 20 ticks): ${tps(status.tps.averageTps)}${status.tps.samples < TPS_WINDOW_SAMPLES ? ` (${status.tps.samples}/${TPS_WINDOW_SAMPLES} samples)` : ''}`,
    `Worst 10 s TPS since start: ${tps(status.tps.worstTps)}`,
    `Refresh starts at ${(status.limits ?? DEFAULT_TPS_LIMITS).start}+ TPS and stops below ${(status.limits ?? DEFAULT_TPS_LIMITS).abort}.`,
    `Tiles waiting to redraw: ${status.dirty}/64${status.running ? ' (refresh running)' : ''}`,
    `Slots skipped for lag: ${status.lagBlockedSlots} · Lag stops: ${status.lagAborts}`,
    last ? `Last run: ${new Date(last.at).toISOString().slice(0, 16).replace('T', ' ')} UTC · ${last.mode === 'manual' ? 'full' : 'changed tiles'} · ${last.redrawn} redrawn · ${last.outcome}`
      : 'Last run: none since server start',
  ].join('\n');
}
