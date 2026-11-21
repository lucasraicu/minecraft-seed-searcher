/** Durable arena-height transaction. Ports own native blocks/backups; this state
 * machine never fills a region with air, reconstructs items, or retries writes. */
export interface RelocationPoint{x:number;y:number;z:number;}
export interface ArenaMovePlacement{origin:RelocationPoint;rotation:0|90|180|270;sourceSha256:string;}
export interface ArenaMovePreview{
 version:1;from:ArenaMovePlacement;to:ArenaMovePlacement;geometrySignature:string;worldSignature:string;
 cleanup:Array<{point:RelocationPoint;permutation:string}>;detachCount?:number;
}
export interface ArenaMoveRecord{
 version:1;id:string;preview:ArenaMovePreview;phase:'BACKUP'|'PLACING'|'CLEANUP'|'PUBLISHING'|'RESTART_REQUIRED'|'HELD';
 pairedBackup:{id:string;manifestSha256:string};nativeBackup?:string;cleanupCursor:number;pendingCleanup?:number;detachCursor?:number;pendingDetach?:RelocationPoint;detailCursor?:number;pendingDetail?:RelocationPoint;reason?:string;
}
export interface ArenaMovePort{
 /** Must verify real Operator, maintenance, exact saved geometry and no actors,
  * matches/queues/stakes/respawn/home/custody obligations on every invocation. */
 guard(preview:ArenaMovePreview):void;
 survey(preview:ArenaMovePreview):Promise<string>;
 /** Verify an actual stopped paired world+BP+RP backup bound to this preview.
  * Typed paths, a checkbox, or a source-only structure backup are insufficient. */
 pairedBackup(preview:ArenaMovePreview):{id:string;manifestSha256:string};
 load():ArenaMoveRecord|undefined;
 save(record:ArenaMoveRecord):void;
 /** Persist native source and complete union/terrain backup before any writes. */
 createNativeBackup(record:ArenaMoveRecord):Promise<string>;
 placeOriginal(record:ArenaMoveRecord):Promise<void>;
 verifyTarget(record:ArenaMoveRecord):Promise<void>;
 readPermutation(point:RelocationPoint):string;
 /** Only a durably detached backed-up original may already be air. */
 isDetachedOriginal?(point:RelocationPoint):boolean;
 /** Exactly one approved stale source-only block; no bounding-box fill. */
 clearOriginalBlock(point:RelocationPoint):void;
 publishGeometry(record:ArenaMoveRecord):Promise<void>;
 yield():Promise<void>;
}
function validPlacement(value:ArenaMovePlacement):boolean{return !!value&&[value.origin?.x,value.origin?.y,value.origin?.z].every(Number.isSafeInteger)&&[0,90,180,270].includes(value.rotation)&&/^[a-f0-9]{64}$/.test(value.sourceSha256);}
export function validateArenaMove(preview:ArenaMovePreview):void{
 if(preview.version!==1||!validPlacement(preview.from)||!validPlacement(preview.to)||preview.from.rotation!==preview.to.rotation||preview.from.sourceSha256!==preview.to.sourceSha256||preview.from.origin.x!==preview.to.origin.x||preview.from.origin.z!==preview.to.origin.z||preview.to.origin.y===preview.from.origin.y||Math.abs(preview.to.origin.y-preview.from.origin.y)>16||preview.to.origin.y< -64||preview.to.origin.y+23>319||typeof preview.geometrySignature!=='string'||!preview.geometrySignature||typeof preview.worldSignature!=='string'||!preview.worldSignature||!Array.isArray(preview.cleanup)||preview.cleanup.length>43*43*16)throw Error('Invalid exact arena-height relocation preview');
 if(preview.detachCount!==undefined&&(!Number.isSafeInteger(preview.detachCount)||preview.detachCount<0||preview.detachCount>43*24*43))throw Error('Invalid support-sensitive block count');
 const coordinates=new Set<string>();
 for(const cell of preview.cleanup){const p=cell.point,key=JSON.stringify(p);
  if(!p||![p.x,p.y,p.z].every(Number.isSafeInteger)||coordinates.has(key)||typeof cell.permutation!=='string'||!cell.permutation||p.x<preview.from.origin.x||p.x>=preview.from.origin.x+43||p.z<preview.from.origin.z||p.z>=preview.from.origin.z+43||p.y<preview.from.origin.y||p.y>=preview.from.origin.y+24||p.y>=preview.to.origin.y&&p.y<preview.to.origin.y+24)throw Error('Cleanup must contain distinct exact source-only arena blocks');coordinates.add(key);
 }
}
/** The transaction is deliberately single-use. Interrupted placement/cleanup or
 * publication stays HELD; recovery must inspect the saved native/paired backups
 * and actual partial state before any operator-approved repair or rollback. */
export async function relocateArenaHeight(preview:ArenaMovePreview,port:ArenaMovePort,id:string):Promise<ArenaMoveRecord>{
 const p=JSON.parse(JSON.stringify(preview)) as ArenaMovePreview;validateArenaMove(p);
 if(!/^arena_move_[a-z0-9_]{1,96}$/.test(id))throw Error('Invalid relocation transaction identity');
 if(port.load())throw Error('An arena relocation already has saved state; inspect recovery instead of repeating it');
 port.guard(p);const before=await port.survey(p);port.guard(p);
 if(before!==p.worldSignature)throw Error('Arena or destination changed after preview; no blocks moved');
 const paired=port.pairedBackup(p);
 if(!paired||!paired.id||!/^[a-f0-9]{64}$/.test(paired.manifestSha256))throw Error('A verified stopped paired world/packs backup is required before moving the arena');
 const record:ArenaMoveRecord={version:1,id,preview:p,phase:'BACKUP',pairedBackup:{...paired},cleanupCursor:0};port.save(record);
 try{
  record.nativeBackup=await port.createNativeBackup(record);if(!record.nativeBackup)throw Error('Persistent native backup could not be verified');port.save(record);port.guard(p);
  if(await port.survey(p)!==p.worldSignature)throw Error('Arena changed while its backups were being taken');port.guard(p);
  // Persist before the native write. Any lost reply remains an uncertain effect.
  record.phase='PLACING';port.save(record);await port.placeOriginal(record);port.guard(p);await port.verifyTarget(record);
  record.phase='CLEANUP';port.save(record);
  for(let index=0;index<p.cleanup.length;index++){
   port.guard(p);const cell=p.cleanup[index],actual=port.readPermutation(cell.point),detached=actual==='minecraft:air'&&port.isDetachedOriginal?.(cell.point)===true;if(!detached&&actual!==cell.permutation)throw Error('A stale source-only block changed; cleanup stopped without overwriting it');
   record.pendingCleanup=index;port.save(record);if(!detached)port.clearOriginalBlock(cell.point);
   if(port.readPermutation(cell.point)!=='minecraft:air')throw Error('Exact source-only cleanup readback is uncertain');
   record.cleanupCursor=index+1;delete record.pendingCleanup;port.save(record);
   if((index+1)%128===0){await port.yield();port.guard(p);}
  }
  await port.verifyTarget(record);port.guard(p);record.phase='PUBLISHING';port.save(record);await port.publishGeometry(record);
  record.phase='RESTART_REQUIRED';delete record.reason;port.save(record);return record;
 }catch(error){record.phase='HELD';record.reason=String(error).slice(0,500);try{port.save(record);}catch{}throw Error(`Arena relocation held for review: ${String(error)}. Preserve its paired and native backups; never repeat placement or blanket-clear the old area.`);}
}
