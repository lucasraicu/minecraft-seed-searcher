import {readStorageRegistry} from '../runtime/bank_storage.js';
/** Shared maintenance/native-storage preflight. Fenced-operation review must be
 * able to inspect fences; ordinary item approval still requires them resolved. */
export function isRecoveryReady(platform:any,allowFencedOperations=false):boolean {
 try{
  const bank=platform?.bank,engine=platform?.engine;
  if(!bank||!engine||typeof bank.isMaintenance!=='function'||!bank.isMaintenance())return false;
  if(!engine.getDiagnostics?.()?.invariantHolds||engine.isFrozen?.()||engine.getLedger?.()?.corrupted)return false;
  if(!allowFencedOperations&&typeof engine.getFencedOpIds==='function'&&engine.getFencedOpIds().length>0)return false;
  if(typeof bank.getEscrowContainer!=='function')return false;
  if(engine.getConfig?.()?.storageBackend==='cow'){
   const state=bank.getState?.(),registry=state&&readStorageRegistry(state);if(!registry||registry.phase!=='READY')return false;
   for(let index=0;index<registry.units.length;index++)if(bank.getEscrowContainer(index)?.size!==54)return false;
   return true;
  }
  for(let index=0;index<80;index++)if(bank.getEscrowContainer(index)?.size!==27)return false;
  return true;
 }catch{return false;}
}
