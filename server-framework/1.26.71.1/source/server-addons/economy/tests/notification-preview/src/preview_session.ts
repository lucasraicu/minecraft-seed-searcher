/**
 * Pure read-only delivery & pacing engine for the Preview Town Notifications pack.
 *
 * Guarantees:
 * - Operator-only authorization checked on every entry point.
 * - Routes messages ONLY to the assigned 1 or 2 test clients (zero world broadcast).
 * - Preserves production line wrapping by placing the preview indicator strictly on group headers.
 * - Isolates client send/sound failures so failed sends never crash or mutate state.
 * - Zero writes to ledger, dynamic properties, scoreboard, inventory, or world clock.
 */

import type { TownFormattedNotice, TownNoticeSound } from '../../../src/gameplay/town_notice_formatters.js';
import type { PreviewGroup } from './preview_cases.js';

export interface PreviewClientHandle {
  readonly id: string;
  readonly name: string;
  readonly isValid: boolean;
  readonly isOperator: boolean;
  sendMessage(text: string): void;
  playSound(soundId: string, options?: { readonly volume?: number; readonly pitch?: number }): void;
}

export interface PreviewTimerPort {
  schedule(callback: () => void, ticks: number): number;
  clear(handle: number): void;
}

export interface PreviewDeliverySummary {
  readonly groupId: string;
  readonly groupIndex: number;
  readonly headersSent: number;
  readonly messagesSent: number;
  readonly soundsPlayed: number;
  readonly failedSends: number;
}

export interface PreviewSessionState {
  readonly operatorId: string;
  readonly primaryClient: PreviewClientHandle;
  readonly secondaryClient?: PreviewClientHandle;
  readonly currentGroupIndex: number;
  readonly playingAll: boolean;
}

export class PreviewNotificationController {
  private readonly groups: readonly PreviewGroup[];
  private currentGroupIndex = 0;
  private primaryClient?: PreviewClientHandle;
  private secondaryClient?: PreviewClientHandle;
  private playAllGeneration = 0;
  private activeTimer?: number;
  private playingAll = false;

  constructor(
    groups: readonly PreviewGroup[],
    private readonly timer: PreviewTimerPort
  ) {
    if (groups.length === 0) {
      throw new Error('PreviewNotificationController requires at least one group');
    }
    this.groups = groups;
  }

  getGroupCount(): number {
    return this.groups.length;
  }

  getGroups(): readonly PreviewGroup[] {
    return this.groups;
  }

  getCurrentGroupIndex(): number {
    return this.currentGroupIndex;
  }

  isPlayingAll(): boolean {
    return this.playingAll;
  }

  getAssignedClients(): readonly PreviewClientHandle[] {
    const list: PreviewClientHandle[] = [];
    if (this.primaryClient) list.push(this.primaryClient);
    if (this.secondaryClient) list.push(this.secondaryClient);
    return list;
  }

  assertOperator(actor: PreviewClientHandle): void {
    if (!actor.isValid || !actor.isOperator) {
      throw new Error('Preview Town Notifications requires an online server Operator.');
    }
  }

  assignClients(
    operator: PreviewClientHandle,
    primary: PreviewClientHandle,
    secondary?: PreviewClientHandle
  ): void {
    this.assertOperator(operator);
    if (!primary.isValid) {
      throw new Error('Assigned primary test client is unavailable.');
    }
    if (secondary && (!secondary.isValid || secondary.id === primary.id)) {
      throw new Error('Assigned secondary test client must be a distinct valid player.');
    }
    this.primaryClient = primary;
    this.secondaryClient = secondary;
  }

  stopPlayAll(): boolean {
    const wasPlaying = this.playingAll;
    this.playAllGeneration++;
    this.playingAll = false;
    if (this.activeTimer !== undefined) {
      try {
        this.timer.clear(this.activeTimer);
      } catch {
        // Ignore timer cleanup errors
      }
      this.activeTimer = undefined;
    }
    return wasPlaying;
  }

  playGroup(operator: PreviewClientHandle, groupIndex: number): PreviewDeliverySummary {
    this.assertOperator(operator);
    if (!this.primaryClient) {
      this.assignClients(operator, operator);
    }
    if (!Number.isInteger(groupIndex) || groupIndex < 0 || groupIndex >= this.groups.length) {
      throw new Error(`Invalid preview group index: ${groupIndex}`);
    }
    this.currentGroupIndex = groupIndex;
    return this.deliverGroup(groupIndex);
  }

  replayCurrentGroup(operator: PreviewClientHandle): PreviewDeliverySummary {
    return this.playGroup(operator, this.currentGroupIndex);
  }

  playAll(
    operator: PreviewClientHandle,
    paceTicks = 60,
    onGroupDelivered?: (summary: PreviewDeliverySummary) => void,
    onComplete?: () => void
  ): PreviewDeliverySummary {
    this.assertOperator(operator);
    if (!this.primaryClient) {
      this.assignClients(operator, operator);
    }
    this.stopPlayAll();
    const generation = ++this.playAllGeneration;
    this.playingAll = true;
    this.currentGroupIndex = 0;

    const firstSummary = this.deliverGroup(0);
    onGroupDelivered?.(firstSummary);

    if (this.groups.length === 1) {
      this.playingAll = false;
      onComplete?.();
      return firstSummary;
    }

    const scheduleNext = (nextIndex: number) => {
      if (this.playAllGeneration !== generation) return;
      this.activeTimer = this.timer.schedule(() => {
        if (this.playAllGeneration !== generation) return;
        this.activeTimer = undefined;
        this.currentGroupIndex = nextIndex;
        const summary = this.deliverGroup(nextIndex);
        onGroupDelivered?.(summary);
        if (nextIndex + 1 < this.groups.length) {
          scheduleNext(nextIndex + 1);
        } else {
          this.playingAll = false;
          onComplete?.();
        }
      }, paceTicks);
    };

    scheduleNext(1);
    return firstSummary;
  }

  private deliverGroup(groupIndex: number): PreviewDeliverySummary {
    const group = this.groups[groupIndex];
    const clients = this.getAssignedClients();
    let headersSent = 0;
    let messagesSent = 0;
    let soundsPlayed = 0;
    let failedSends = 0;

    const header = `§d[PREVIEW · Sample Only] Group ${groupIndex + 1}/${this.groups.length}: ${group.title} (${group.soundSummary})`;
    for (const client of clients) {
      if (this.trySendMessage(client, header)) {
        headersSent++;
      } else {
        failedSends++;
      }
    }

    for (const step of group.steps) {
      for (const notice of step.packet.messages) {
        const recipients = this.resolveRecipients(notice, step.roleMap);
        for (const client of recipients) {
          if (this.trySendMessage(client, notice.text)) {
            messagesSent++;
          } else {
            failedSends++;
          }
          if (notice.sound) {
            if (this.tryPlaySound(client, notice.sound)) {
              soundsPlayed++;
            } else {
              failedSends++;
            }
          }
        }
      }
    }

    return {
      groupId: group.id,
      groupIndex,
      headersSent,
      messagesSent,
      soundsPlayed,
      failedSends,
    };
  }

  private resolveRecipients(
    notice: TownFormattedNotice,
    roleMap: Readonly<Record<string, 'PRIMARY' | 'SECONDARY'>>
  ): readonly PreviewClientHandle[] {
    if (notice.audience === 'PUBLIC') {
      return this.getAssignedClients();
    }
    const role = notice.recipientAccountId ? roleMap[notice.recipientAccountId] : undefined;
    if (role === 'SECONDARY') {
      return this.secondaryClient ? [this.secondaryClient] : [];
    }
    if (role === 'PRIMARY') {
      return this.primaryClient ? [this.primaryClient] : [];
    }
    return [];
  }

  private trySendMessage(client: PreviewClientHandle, text: string): boolean {
    if (!client.isValid) return false;
    try {
      client.sendMessage(text);
      return true;
    } catch {
      return false;
    }
  }

  private tryPlaySound(client: PreviewClientHandle, sound: TownNoticeSound): boolean {
    if (!client.isValid) return false;
    try {
      client.playSound(sound.id, { volume: sound.volume, pitch: sound.pitch });
      return true;
    } catch {
      return false;
    }
  }
}
