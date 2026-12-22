/**
 * Bounty tracking in the stacked HUD (device findings, December 6).
 *
 * Replaces the held bounty compass. A hunter tracks one accepted target at a time from the
 * Bounties NPC. Acceptance starts tracking, and Stop tracking hides the directions. Authorization is the existing accepted-hunt state, so
 * it never depends on an item in the inventory. The directions row shows an arrow relative
 * to the hunter's facing, the approximate horizontal distance and the age of the last
 * authorized sample, e.g. "Hunt ↗  ~250 blocks · 12s old".
 *
 * Only the selection is stored here (a player property older builds ignore). Payment,
 * acceptance, issuance and settlement records are untouched.
 */
export const TRACKING_PROPERTY = 'economy:bounty_tracking';
export const TRACKING_RESOLUTION_BLOCKS = 50;
const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'] as const;

export interface TrackingSelection { readonly target: string; readonly episode: number }
interface PropertyHolder { getDynamicProperty(id: string): unknown; setDynamicProperty(id: string, value?: string): void }

export function readTrackingSelection(player: PropertyHolder): TrackingSelection | undefined {
  let raw: unknown;
  try { raw = player.getDynamicProperty(TRACKING_PROPERTY); } catch { return undefined; }
  if (typeof raw !== 'string' || raw.length > 256) return undefined;
  try {
    const data = JSON.parse(raw);
    if (data?.v !== 1 || typeof data.target !== 'string' || !data.target || !Number.isSafeInteger(data.episode) || data.episode < 1) return undefined;
    return { target: data.target, episode: data.episode };
  } catch { return undefined; }
}

export function writeTrackingSelection(player: PropertyHolder, selection: TrackingSelection | undefined): void {
  player.setDynamicProperty(TRACKING_PROPERTY, selection ? JSON.stringify({ v: 1, target: selection.target, episode: selection.episode }) : undefined);
}

/**
 * Arrow toward the target relative to where the hunter faces. Minecraft yaw: 0 faces south
 * (+Z), 90 faces west (−X); turning right increases yaw. Undefined when on top of the target.
 */
export function relativeArrow(hunter: { x: number; z: number }, yawDegrees: number, target: { x: number; z: number }): string | undefined {
  const dx = target.x - hunter.x, dz = target.z - hunter.z;
  if (![dx, dz, yawDegrees].every(Number.isFinite) || Math.hypot(dx, dz) < 0.5) return undefined;
  const yawToTarget = Math.atan2(-dx, dz) * 180 / Math.PI;
  const relative = ((yawToTarget - yawDegrees) % 360 + 360) % 360;
  return ARROWS[Math.round(relative / 45) % 8];
}

export function roundToResolution(value: number, step = TRACKING_RESOLUTION_BLOCKS): number {
  const rounded = Math.round(value / step) * step;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function approximateBlocks(distance: number): number {
  return Number.isFinite(distance) && distance > 0 ? Math.max(TRACKING_RESOLUTION_BLOCKS, roundToResolution(distance)) : TRACKING_RESOLUTION_BLOCKS;
}

export function dimensionLabel(dimensionId: string): string {
  const id = dimensionId.replace(/^minecraft:/, '');
  return id === 'overworld' ? 'the Overworld' : id === 'nether' ? 'the Nether' : id === 'the_end' ? 'the End' : id.replace(/_/g, ' ');
}

export interface TrackingSample { readonly time: number; readonly location: { x: number; y: number; z: number }; readonly dimension: string }

export type TrackingRowInput =
  | { kind: 'paused' }
  | { kind: 'offline'; targetName: string }
  | { kind: 'locating'; targetName: string }
  | { kind: 'elsewhere'; targetName: string; dimension: string }
  | { kind: 'reading'; hunter: { x: number; z: number }; yaw: number; sample: TrackingSample; now: number };

/** The bounty directions row. */
export function formatTrackingRow(input: TrackingRowInput): string {
  switch (input.kind) {
    case 'paused': return '§6Hunt §7paused until midnight Chicago';
    case 'offline': return `§6Hunt §7${input.targetName} is offline`;
    case 'locating': return `§6Hunt §7locating ${input.targetName}…`;
    case 'elsewhere': return `§6Hunt §7${input.targetName} is in ${dimensionLabel(input.dimension)}`;
    case 'reading': {
      const { hunter, yaw, sample, now } = input;
      const arrow = relativeArrow(hunter, yaw, sample.location) ?? '•';
      const blocks = approximateBlocks(Math.hypot(sample.location.x - hunter.x, sample.location.z - hunter.z));
      const age = Math.max(0, Math.floor((now - sample.time) / 1000));
      return `§6Hunt §f${arrow}  §7~${blocks} blocks · ${age}s old`;
    }
  }
}

/** Private green confirmation, once per activation or switch to a different target. */
export function formatNowTracking(targetName: string): string {
  return `§aNow tracking ${targetName}.`;
}

/**
 * Per-hunter view state, cleared whenever the hunter switches targets or authorization ends.
 * It remembers the last authorized sample in each dimension and the dimension it last showed,
 * so a dimension change produces exactly one notice.
 */
export class HunterTrackingView {
  private seenDimension: string | undefined;
  private lastSampleTime: number | undefined;
  private pendingDimension: string | undefined;
  private readonly lastByDimension = new Map<string, TrackingSample>();
  constructor(readonly target: string, readonly episode: number) {}

  observeDimension(dimension: string, hunterDimension: string, targetName: string, sample?: TrackingSample): string | undefined {
    if (sample && sample.time !== this.lastSampleTime) {
      this.lastSampleTime = sample.time;
      this.lastByDimension.set(sample.dimension, sample);
    }
    if (this.seenDimension !== undefined && this.seenDimension !== dimension) this.pendingDimension = dimension;
    this.seenDimension = dimension;
    if (this.pendingDimension === undefined) return undefined;
    const destination = `§e${targetName} moved to ${dimensionLabel(this.pendingDimension)}`;
    const here = this.lastByDimension.get(hunterDimension);
    if (this.pendingDimension === hunterDimension || !here) return destination;
    return `${destination} §7· Last seen here near X ${roundToResolution(here.location.x)}, Z ${roundToResolution(here.location.z)}`;
  }

  noticeShown(): void { this.pendingDimension = undefined; }
}

export interface NearbyHunterAlert { lastNotice: number; lastBeep: number }

/** Notices and sounds are throttled per target, across all nearby hunters. */
export function nextNearbyHunterAlert(previous: NearbyHunterAlert | undefined, now: number): NearbyHunterAlert | undefined {
  if (previous && now - previous.lastNotice < 30_000) return undefined;
  const lastBeep = !previous || now - previous.lastBeep >= 180_000 ? now : previous.lastBeep;
  return {lastNotice: now, lastBeep};
}
