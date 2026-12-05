export interface SurveyRecord {
  /** Claim held while a surveyor may be online. `nextTile` exists only in legacy daily-refresh records. */
  active?: { id: string; nextTile?: number };
  /** Legacy daily-refresh fields: read once for migration, never written. */
  scheduledDay?: string;
  checkpoint?: { wall: string; nextTile: number };
}
export interface SurveyConditions {
  maintenance: boolean;
  /** The rolling TPS window is not yet full or averages below the start threshold. */
  lagged: boolean;
  commissioned: boolean;
}
export interface SurveyStore {
  read(): SurveyRecord;
  save(value: SurveyRecord): void;
}

export function surveyTile(index: number, centerX: number, centerZ: number) {
  if (!Number.isInteger(index) || index < 0 || index >= 64) throw Error('Invalid map tile');
  const row=Math.floor(index/8), column=index%8;
  const x=centerX-896+column*256, z=centerZ-896+row*256;
  if (![x,z].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=30_000_000)) throw Error('Invalid map centre');
  return {row:row+1,column:column+1,x,z};
}

/**
 * One claim at a time. Progress lives in the dirty-tile set, not here: a run
 * that stops leaves its unfinished tiles dirty for the next slot.
 */
export class MapSurveySchedule {
  constructor(private readonly store:SurveyStore) {}

  begin(conditions:SurveyConditions, id:string):boolean {
    if (!id) throw Error('Invalid survey schedule');
    const record=this.store.read();
    if(record.active||conditions.maintenance||conditions.lagged||!conditions.commissioned)return false;
    this.store.save({active:{id}});
    return true;
  }

  owns(id:string):boolean {
    return this.store.read().active?.id===id;
  }

  /**
   * Tiles a legacy interrupted full refresh never reached. Its checkpoint
   * existed only while a full pass was incomplete, so tiles from `nextTile`
   * onward are stale relative to the rest of the wall.
   */
  legacyDirty():number[] {
    const next=this.store.read().checkpoint?.nextTile;
    return next===undefined?[]:Array.from({length:64-next},(_,i)=>next+i);
  }

  /** Call after the legacy dirty tiles are persisted elsewhere. Keeps an active claim for recovery. */
  dropLegacy():void {
    const record=this.store.read();
    if(record.scheduledDay===undefined&&record.checkpoint===undefined&&record.active?.nextTile===undefined)return;
    this.store.save(record.active?{active:{id:record.active.id}}:{});
  }

  stop(id:string):void {
    const record=this.store.read();
    if(record.active?.id===id){
      const {active,...remaining}=record;
      this.store.save(remaining);
    }
  }
}
