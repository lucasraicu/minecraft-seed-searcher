import {formatDeadlineReminderNotice,type DeadlineReminderInput,type TownNoticePacket} from './town_notice_formatters.js';

const MINUTE_MS = 60_000;
const MAX_SAVED_NOTICES = 128;

export const TOWN_NOTICE_PROPERTY = 'bedrock_econ:town_notice_history_v1';

export interface TownNoticeClaim {
  readonly id: string;
  readonly expiresAt: number;
}

export interface TownNoticeStore {
  getDynamicProperty(id: string): unknown;
  setDynamicProperty(id: string, value: string): void;
}

function validClaim(claim: TownNoticeClaim): boolean {
  return !!claim && typeof claim.id === 'string' && /^[-A-Za-z0-9:._/]{1,144}$/.test(claim.id)
    && Number.isSafeInteger(claim.expiresAt) && claim.expiresAt > 0;
}

function readClaims(raw: unknown): TownNoticeClaim[] {
  if (raw === undefined) return [];
  if (typeof raw !== 'string') throw Error('Town notice history is unreadable');
  const saved = JSON.parse(raw);
  if (saved?.version !== 1 || !Array.isArray(saved.claims) || saved.claims.length > MAX_SAVED_NOTICES
      || saved.claims.some((claim: TownNoticeClaim) => !validClaim(claim))
      || new Set(saved.claims.map((claim: TownNoticeClaim) => claim.id)).size !== saved.claims.length) {
    throw Error('Town notice history is unreadable');
  }
  return saved.claims;
}

export function townNoticeWasClaimed(store:TownNoticeStore,now:number,id:string):boolean {
  return readClaims(store.getDynamicProperty(TOWN_NOTICE_PROPERTY)).some(row=>row.id===id&&row.expiresAt>now);
}

/** Reserve a pass of chat notices before calling the external message ports. */
export function claimTownNotices<T extends TownNoticeClaim>(
  store: TownNoticeStore, now: number, candidates: readonly T[],
): T[] {
  if (!candidates.length) return [];
  if (!Number.isSafeInteger(now) || now < 0 || candidates.some(claim => !validClaim(claim))) {
    throw Error('Invalid town notice request');
  }
  const saved = readClaims(store.getDynamicProperty(TOWN_NOTICE_PROPERTY)).filter(claim => claim.expiresAt > now);
  const ids = new Set(saved.map(claim => claim.id));
  const due: T[] = [];
  for (const event of candidates) {
    if (event.expiresAt <= now || ids.has(event.id)) continue;
    saved.push({id: event.id, expiresAt: event.expiresAt});
    ids.add(event.id);
    due.push(event);
  }
  if (!due.length) return [];
  if (saved.length > MAX_SAVED_NOTICES) throw Error('Town notice history has no capacity');
  const bytes = JSON.stringify({version: 1, claims: saved});
  store.setDynamicProperty(TOWN_NOTICE_PROPERTY, bytes);
  if (store.getDynamicProperty(TOWN_NOTICE_PROPERTY) !== bytes) throw Error('Town notice history write is uncertain');
  return due;
}

export function deadlineReminderMinutes(now: number, deadline: number): 15 | 1 | undefined {
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(deadline)) return;
  const remaining = deadline - now;
  if (remaining > 14 * MINUTE_MS && remaining <= 15 * MINUTE_MS) return 15;
  if (remaining > 0 && remaining <= MINUTE_MS) return 1;
}

type DeadlineSources = Pick<DeadlineReminderInput,'daily'|'mega'|'crown'|'competitive'>;
type ReminderClaim = TownNoticeClaim & {input: DeadlineReminderInput};

export function claimDeadlineReminders(store: TownNoticeStore, now: number, sources: DeadlineSources): TownNoticePacket[] {
  const eligible: ReminderClaim[] = [];
  const add = (source: string, deadline: number, values: DeadlineSources, finalMinuteOnly = false) => {
    const minutes = deadlineReminderMinutes(now, deadline);
    if (!minutes || (finalMinuteOnly && minutes !== 1)) return;
    eligible.push({
      id: `gazebo:${source}:${deadline}:${minutes}`,
      expiresAt: deadline,
      input: {...values, nowMs: now, deadlineAtMs: deadline, window: minutes === 1 ? '1_MIN' : '15_MIN'},
    });
  };
  const {daily, mega, crown, competitive} = sources;
  if (daily?.open) add(`daily:${daily.round}`, daily.closesAtMs, {daily});
  if (mega?.open && mega.funded) add(`mega:${mega.roundId}`, mega.closesAtMs, {mega});
  if (crown?.open) add(`crown:${crown.auctionId}`, crown.closesAtMs, {crown});
  if (competitive?.enabled && competitive.wildernessPeaceAtMs !== undefined) {
    add('peace', competitive.wildernessPeaceAtMs, {competitive}, true);
  }
  const byDeadline = new Map<number, DeadlineReminderInput>();
  for (const {input} of claimTownNotices(store, now, eligible)) {
    byDeadline.set(input.deadlineAtMs, {...byDeadline.get(input.deadlineAtMs), ...input});
  }
  return [...byDeadline.values()].map(formatDeadlineReminderNotice);
}

const PERSONAL_PROPERTY='bedrock_econ:town_personal_notices_v1';
const PERSONAL_LIMIT=40;
const PERSONAL_AGE_MS=24*60*MINUTE_MS;

type PersonalNotice={
  id:string;accountId:string;text:string;expiresAt:number;
};

function readPersonalNotices(store:TownNoticeStore,now:number):PersonalNotice[] {
  const raw=store.getDynamicProperty(PERSONAL_PROPERTY);
  if(raw===undefined)return [];
  if(typeof raw!=='string')throw Error('Saved private notices are unreadable');
  const rows=JSON.parse(raw);
  if(!Array.isArray(rows)||rows.length>PERSONAL_LIMIT||rows.some(row=>
    !validClaim(row)||typeof row.accountId!=='string'||!row.accountId||row.accountId.length>100||
    typeof row.text!=='string'||!row.text||row.text.length>400)){
    throw Error('Saved private notices are unreadable');
  }
  return rows.filter(row=>row.expiresAt>now);
}

function savePersonalNotices(store:TownNoticeStore,rows:PersonalNotice[]):void {
  const bytes=JSON.stringify(rows);
  // A saved dynamic string has a native byte ceiling. Its UTF-16 length times
  // three also bounds UTF-8, including paired surrogates.
  if(bytes.length*3>30_000)throw Error('Private notice queue has no byte capacity');
  store.setDynamicProperty(PERSONAL_PROPERTY,bytes);
  if(store.getDynamicProperty(PERSONAL_PROPERTY)!==bytes)throw Error('Private notice save is uncertain');
}

export function queueOfflineTownNotices(
  store:TownNoticeStore,now:number,packets:readonly TownNoticePacket[],isOnline:(account:string)=>boolean,
):void {
  const offline=packets.flatMap(packet=>packet.messages.flatMap((notice,index)=>{
    const accountId=notice.recipientAccountId;
    if(notice.audience!=='PRIVATE'||!accountId||isOnline(accountId)||notice.text.length>400)return [];
    const row={id:`${packet.dedupeKey}:${index}`,accountId,text:notice.text,expiresAt:now+PERSONAL_AGE_MS};
    return validClaim(row)?[row]:[];
  }));
  if(!offline.length)return;
  const saved=readPersonalNotices(store,now);
  const accepted=new Set(saved.map(notice=>notice.id));
  let changed=false;
  for(const row of offline){
    if(accepted.has(row.id)||saved.length>=PERSONAL_LIMIT)continue;
    saved.push(row);accepted.add(row.id);changed=true;
  }
  if(changed)savePersonalNotices(store,saved);
}

export function takeOfflineTownNotices(store:TownNoticeStore,now:number,accountId:string):string[] {
  const saved=readPersonalNotices(store,now),due=saved.filter(row=>row.accountId===accountId);
  if(due.length)savePersonalNotices(store,saved.filter(row=>row.accountId!==accountId));
  return due.map(row=>row.text);
}
