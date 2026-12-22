import {world} from '@minecraft/server';
export const ARENA_MOVE_KEY='bedrock_econ:arena_height_move_v1';
/** Process-local nonce: only a real new runtime can acknowledge the new geometry. */
export const ARENA_PROCESS_NONCE=`arena_boot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
export function arenaRelocationBlocksRuntime():boolean{
 try{
  const raw=world.getDynamicProperty(ARENA_MOVE_KEY);if(raw===undefined)return false;
  const record=JSON.parse(String(raw));
  return record.version!==1||record.phase!=='RESTART_REQUIRED'||record.bootNonce===ARENA_PROCESS_NONCE||typeof record.targetConfigurationSignature!=='string'||world.getDynamicProperty('bedrock_econ:combat_zone')!==record.targetConfigurationSignature;
 }catch{return true;}
}

export const ARENA_ATTENDANT_KEY='bedrock_econ:arena_attendant_v1';
export function savedArenaAttendant(entity:{id:string;typeId:string}):boolean{
 if(entity.typeId!=='economy:arena_attendant')return false;
 try{return JSON.parse(String(world.getDynamicProperty(ARENA_ATTENDANT_KEY))).id===entity.id;}catch{return false;}
}
