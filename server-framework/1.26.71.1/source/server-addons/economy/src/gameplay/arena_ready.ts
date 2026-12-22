export const ARENA_READY_WINDOW_MS = 30_000;
const POLL_TICKS = 2;
const RECENT_ROSTERS = 64;

export interface ArenaReadyParticipant {
  readonly id: string;
  readonly stake: number;
}

export interface ArenaReadyState {
  readonly connected: boolean;
  /** The participant still has the reserved account, incarnation and match membership. */
  readonly valid: boolean;
  readonly inside: boolean;
  /** The participant is clear of all temporary restrictions, including combat tagging. */
  readonly eligible: boolean;
  readonly reason?: string;
}

export interface ArenaReadyPrompt {
  readonly deadline: number;
  readonly stake: number;
}

export type ArenaReadyChoice = 'ready' | 'leave' | 'retry';

export interface ArenaReadyPort {
  now(): number;
  schedule(run: () => void, ticks: number): number;
  clear(id: number): void;
  inspect(participant: ArenaReadyParticipant): ArenaReadyState;
  show(participant: ArenaReadyParticipant, prompt: ArenaReadyPrompt): Promise<ArenaReadyChoice>;
  notify?(participant: ArenaReadyParticipant, message: string): void;
}

export type ArenaReadyResult =
  | { readonly kind: 'ready'; readonly deadline: number }
  | { readonly kind: 'cancelled'; readonly reason: string; readonly participantId?: string };

interface Member {
  readonly participant: ArenaReadyParticipant;
  inside: boolean;
  ready: boolean;
  notice?: string;
}

interface Roster {
  readonly signature: string;
  readonly promise: Promise<ArenaReadyResult>;
}

interface Round extends Roster {
  readonly generation: string;
  readonly deadline: number;
  readonly members: Member[];
  readonly resolve: (result: ArenaReadyResult) => void;
  lastNow: number;
  timer?: number;
}

/** A form can outlive a canceled lobby. Keep its occupied slot until the native promise settles. */
export class ArenaReadyForms {
  private current?: Round;
  private readonly outstanding = new Set<string>();
  private readonly recent = new Map<string, Roster>();

  constructor(private readonly port: ArenaReadyPort) {}

  deadline(generation: string): number | undefined {
    return this.current?.generation === generation ? this.current.deadline : undefined;
  }

  wait(generation: string, participants: readonly ArenaReadyParticipant[]): Promise<ArenaReadyResult> {
    if (!generation || participants.length < 2 || participants.length > 8 ||
      new Set(participants.map(({id}) => id)).size !== participants.length ||
      participants.some(({id, stake}) => !id || !Number.isSafeInteger(stake) || stake < 0)) {
      throw Error('Arena Ready requires a generation with two to eight unique reserved fighters.');
    }
    const signature = JSON.stringify(participants.map(({id, stake}) => [id, stake]));
    const prior = this.recent.get(generation);
    if (prior) {
      if (prior.signature !== signature) throw Error('The selected arena roster is already locked.');
      return prior.promise;
    }

    const now = this.port.now();
    if (!Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(now + ARENA_READY_WINDOW_MS)) {
      throw Error('The arena Ready clock is unavailable.');
    }
    if (this.current) this.cancel(this.current.generation, 'The selected arena lobby changed.');

    let resolve!: Round['resolve'];
    const promise = new Promise<ArenaReadyResult>(settle => { resolve = settle; });
    const members = participants.map(({id, stake}) => ({participant: Object.freeze({id, stake}), inside: false, ready: false}));
    const round: Round = {
      generation, signature, promise, resolve, members, lastNow: now, deadline: now + ARENA_READY_WINDOW_MS,
    };
    this.recent.set(generation, {signature, promise});
    if (this.recent.size > RECENT_ROSTERS) {
      const oldest = this.recent.keys().next().value;
      if (oldest !== undefined) this.recent.delete(oldest);
    }
    this.current = round;
    this.tick(round);
    return promise;
  }

  cancel(generation: string, reason: string): boolean {
    const round = this.current;
    if (!round || round.generation !== generation) return false;
    this.finish(round, {kind: 'cancelled', reason});
    return true;
  }

  private finish(round: Round, result: ArenaReadyResult): void {
    if (this.current !== round) return;
    this.current = undefined;
    if (round.timer !== undefined) {
      try { this.port.clear(round.timer); } catch { /* A stale callback still checks the round. */ }
    }
    round.resolve(result);
  }

  private fail(round: Round, reason: string, member?: Member): undefined {
    this.finish(round, {kind: 'cancelled', reason, ...(member ? {participantId: member.participant.id} : {})});
    return undefined;
  }

  private notice(member: Member, text: string): void {
    try { this.port.notify?.(member.participant, text); } catch { /* State and timers still run. */ }
  }

  /** Every poll and every confirmation checks the entire locked roster before changing readiness. */
  private inspectRound(round: Round): Map<Member, ArenaReadyState> | undefined {
    if (this.current !== round) return;
    let now: number;
    try { now = this.port.now(); }
    catch { return this.fail(round, 'The arena Ready clock is unavailable.'); }
    if (!Number.isSafeInteger(now) || now < round.lastNow) return this.fail(round, 'The arena Ready clock changed.');
    round.lastNow = now;
    if (now >= round.deadline) {
      return this.fail(round, 'The 30-second Ready deadline expired.', round.members.find(member => !member.ready));
    }

    const states = new Map<Member, ArenaReadyState>();
    for (const member of round.members) {
      let state: ArenaReadyState;
      try { state = this.port.inspect(member.participant); }
      catch { return this.fail(round, 'A fighter’s eligibility could not be verified.', member); }
      if (!state.connected) return this.fail(round, state.reason || 'A fighter disconnected.', member);
      if (!state.valid) return this.fail(round, state.reason || 'A fighter’s arena reservation or life changed.', member);
      if (member.inside && !state.inside) return this.fail(round, state.reason || 'A fighter left the Colosseum public area.', member);
      if (member.ready && !state.eligible) return this.fail(round, state.reason || 'A confirmed fighter became ineligible.', member);
      member.inside ||= state.inside;
      states.set(member, state);

      const notice = state.inside && state.eligible ? undefined :
        state.reason || (state.inside ? 'You cannot confirm Ready yet.' : 'Enter the Colosseum public area before confirming Ready.');
      if (notice && notice !== member.notice) this.notice(member, notice);
      member.notice = notice;
    }
    return states;
  }

  private tick(round: Round): void {
    if (this.current !== round) return;
    round.timer = undefined;
    if (!this.inspectRound(round)) return;
    for (const member of round.members) {
      if (this.current !== round) return;
      if (!member.ready && !this.outstanding.has(member.participant.id)) this.open(round, member);
    }
    if (this.current !== round) return;
    try { round.timer = this.port.schedule(() => this.tick(round), POLL_TICKS); }
    catch { this.fail(round, 'The arena Ready timer could not be scheduled.'); }
  }

  private open(round: Round, member: Member): void {
    const {participant} = member;
    this.outstanding.add(participant.id);
    let response: Promise<ArenaReadyChoice>;
    try {
      response = this.port.show(participant, {deadline: round.deadline, stake: participant.stake});
    } catch {
      this.outstanding.delete(participant.id);
      return;
    }
    void response.then(
      choice => {
        this.outstanding.delete(participant.id);
        this.receive(round, member, choice);
      },
      () => { this.outstanding.delete(participant.id); },
    );
  }

  private receive(round: Round, member: Member, choice: ArenaReadyChoice): void {
    if (this.current !== round || member.ready || choice === 'retry') return;
    const states = this.inspectRound(round);
    if (!states) return;
    if (choice === 'leave') {
      this.fail(round, 'A fighter chose to leave the match.', member);
      return;
    }
    const state = states.get(member);
    if (choice !== 'ready' || !state) return;
    if (!state.inside || !state.eligible) {
      this.notice(member, member.notice || 'You cannot confirm Ready yet.');
      return;
    }
    member.ready = true;
    if (round.members.every(fighter => fighter.ready) && this.inspectRound(round)) {
      this.finish(round, {kind: 'ready', deadline: round.deadline});
    }
  }
}
