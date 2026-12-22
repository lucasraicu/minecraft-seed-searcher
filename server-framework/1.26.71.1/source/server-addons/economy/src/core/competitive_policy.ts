import {calculateBountySchedule} from './bounty_engine.js';
import {utcEpochToChicagoCivil,chicagoCivilToUtcEpoch,shiftDateKey,parseDateKey} from './lottery_schedule.js';

export type CombatTermsVersion=1|2|3;
export const CURRENT_COMPETITIVE_TERMS=3 as const;
export interface PersonalCycleTerms {
  readonly version:CombatTermsVersion;
  readonly reserveCoins:number;
  readonly civicHunterCoins:25|50;
  readonly civicSurvivalCoins:50;
  readonly survivalTopUpCoins:0|25;
  readonly ascensionCoins:100|200;
}
const LEGACY:PersonalCycleTerms=Object.freeze({version:1,reserveCoins:250,civicHunterCoins:50,civicSurvivalCoins:50,survivalTopUpCoins:0,ascensionCoins:200});
const COMPETITIVE:PersonalCycleTerms=Object.freeze({version:2,reserveCoins:150,civicHunterCoins:25,civicSurvivalCoins:50,survivalTopUpCoins:25,ascensionCoins:100});
const FUNDED_COMPETITIVE:PersonalCycleTerms=Object.freeze({
  ...COMPETITIVE,version:CURRENT_COMPETITIVE_TERMS,ascensionCoins:200,
  reserveCoins:200+COMPETITIVE.civicHunterCoins+COMPETITIVE.survivalTopUpCoins,
});
export function personalCycleTerms(version:CombatTermsVersion):PersonalCycleTerms {
  if(version===1)return LEGACY;
  if(version===2)return COMPETITIVE;
  if(version===CURRENT_COMPETITIVE_TERMS)return FUNDED_COMPETITIVE;
  throw Error('Unknown combat promise version; operator review required');
}
const at=(key:string,hour:number,minute:number):number=>{const d=parseDateKey(key);return chicagoCivilToUtcEpoch(d.year,d.month,d.day,hour,minute).epochMs;};
export interface EveningWindow {
  readonly dateKey:string;readonly warningAt:number;readonly invitationAt:number;readonly cutoffAt:number;readonly resumesAt:number;
  readonly huntPaused:boolean;readonly wildernessPeace:boolean;readonly rosterLocked:boolean;readonly saturday:boolean;
}
/** Shared Chicago/DST boundary calculations. Hunt pause is not wilderness peace. */
export function eveningWindow(now:number):EveningWindow {
  const civil=utcEpochToChicagoCivil(now),warningAt=at(civil.dateKey,21,45),invitationAt=warningAt,cutoffAt=at(civil.dateKey,22,0);
  const saturday=new Date(Date.UTC(civil.year,civil.month-1,civil.day)).getUTCDay()===6;
  return {dateKey:civil.dateKey,warningAt,invitationAt,cutoffAt,resumesAt:at(shiftDateKey(civil.dateKey,1),0,0),huntPaused:now>=warningAt,
    wildernessPeace:now>=cutoffAt,rosterLocked:saturday&&now>=warningAt,saturday};
}
/** New postings after the hunt pause receive two future hunting sessions. Each
 * closes at 22:00; posting/fees never reopen tracking during the warning period. */
export function bountyScheduleForTerms(postedAt:number,version:CombatTermsVersion):{firstCutoff:number;resumeAt:number;expires:number} {
  personalCycleTerms(version);
  if(version===1)return calculateBountySchedule(postedAt);
  const window=eveningWindow(postedAt),firstDate=window.huntPaused?shiftDateKey(window.dateKey,1):window.dateKey,secondDate=shiftDateKey(firstDate,1);
  return {firstCutoff:at(firstDate,22,0),resumeAt:at(secondDate,0,0),expires:at(secondDate,22,0)};
}
export function validateBountyDeadline(postedAt:number,expiresAt:number,version:CombatTermsVersion|undefined):void {
  if(!Number.isSafeInteger(postedAt)||postedAt<=0||!Number.isSafeInteger(expiresAt)||expiresAt!==bountyScheduleForTerms(postedAt,version??1).expires)throw Error('Bounty deadline does not match its recorded promise version');
}
export function firstCompetitionSunday(launchAt:number):number {
  const civil=utcEpochToChicagoCivil(launchAt),day=new Date(Date.UTC(civil.year,civil.month-1,civil.day)).getUTCDay();
  return at(shiftDateKey(civil.dateKey,7-day),0,0);
}
export interface CompetitionWeek {readonly weekKey:string;readonly startAt:number;readonly cutoffAt:number;readonly nextStartAt:number;readonly open:boolean;}
export function competitionWeek(now:number):CompetitionWeek {
  const civil=utcEpochToChicagoCivil(now),day=new Date(Date.UTC(civil.year,civil.month-1,civil.day)).getUTCDay(),weekKey=shiftDateKey(civil.dateKey,-day);
  const startAt=at(weekKey,0,0),cutoffAt=at(shiftDateKey(weekKey,6),22,0),nextStartAt=at(shiftDateKey(weekKey,7),0,0);
  return {weekKey,startAt,cutoffAt,nextStartAt,open:now>=startAt&&now<cutoffAt};
}
