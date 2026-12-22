// Original local supplement for the private Central Town pack. No 5.x code.
import './main.js';
import { world, system, PlayerPermissionLevel } from '@minecraft/server';
import { ALL_DATA, getClaimAt, isStorageReady } from './database.js';
import { mayUseBase, ownsBase } from './team-bases.js';
import { isAdmin } from './utils.js';
import { isBankClaim } from './bank-bridge.js';
import { combatPlayer } from './combat-policy.js';

const storageAndDisplay = new Set([
  'minecraft:armor_stand','minecraft:chest_minecart','minecraft:hopper_minecart',
  'minecraft:chest_boat','minecraft:chest_raft'
]);
// Bedrock may not name a player for these. Private claims already stop all explosion block damage.
const unattributed = new Set(['entityExplosion','blockExplosion','magic']);
const faces = {Up:[0,1,0],Down:[0,-1,0],North:[0,0,-1],South:[0,0,1],East:[1,0,0],West:[-1,0,0]};
const exempt = player => isAdmin(player) || player.playerPermissionLevel === PlayerPermissionLevel.Operator;
const denied = (player, claim) => Boolean(claim) && !isBankClaim(claim) &&
  (!mayUseBase(player,claim) || ((claim.banned??[]).includes(player.name) && !ownsBase(player,claim)));
const lastWarning = new Map();
function unavailable(where, error) {
  const now = Date.now();
  if (now - (lastWarning.get(where) ?? 0) < 60000) return;
  lastWarning.set(where, now);
  console.warn(`[Central Town] Claim ${where} access unavailable: `+String(error));
}
function sensitive(id, tool) {
  if (!id.startsWith('minecraft:') || id==='minecraft:player') return false;
  return storageAndDisplay.has(id) || /_chest_(?:boat|raft)$/.test(id) ||
    tool==='minecraft:lead' || tool==='minecraft:name_tag' ||
    (tool==='minecraft:shears' && id==='minecraft:sheep');
}
export function guard(event){
  const {player,target,itemStack}=event;
  if (!target?.isValid) return;
  try {
    const tool=itemStack?.typeId ?? player.getComponent('minecraft:inventory')?.container?.getItem(player.selectedSlotIndex)?.typeId;
    if (!sensitive(target.typeId,tool)) return;
    if(!isStorageReady()){if(target.dimension.id==='minecraft:overworld')event.cancel=true;return;}
    if(!isAdmin(player) && denied(player,getClaimAt(target.location,target.dimension.id)))event.cancel=true;
  } catch (error) { event.cancel=true; unavailable('entity',error); }
}
/** Outsiders may not hurt animals, villagers, stands, boats or carts in a private claim. Monsters stay fair game. */
export function hurtGuard(event){
  const victim=event.hurtEntity, id=victim?.typeId;
  if (typeof id!=='string' || !id.startsWith('minecraft:') || id==='minecraft:player') return;
  const player=combatPlayer(event.damageSource);
  if (!player && !unattributed.has(event.damageSource?.cause)) return;
  try {
    if (player && exempt(player)) return;
    if (!victim.nameTag && victim.matches({families:['monster']})) return;
    if (!isStorageReady()) {if(victim.dimension.id==='minecraft:overworld')event.cancel=true;return;}
    const claim=getClaimAt(victim.location,victim.dimension.id);
    if (!claim || isBankClaim(claim)) return;
    if (!player || denied(player,claim)) event.cancel=true;
  } catch (error) { event.cancel=true; unavailable('damage',error); }
}
const pours = id => id==='minecraft:flint_and_steel' || id==='minecraft:fire_charge' ||
  (/bucket$/.test(id) && id!=='minecraft:milk_bucket');
/** Liquid and fire land beside the clicked block, so check both cells. */
export function bucketGuard(event){
  const {player,block,blockFace,itemStack}=event;
  if (event.cancel || !itemStack || !pours(itemStack.typeId)) return;
  try {
    if (exempt(player) || !isStorageReady()) return; // main.js already pauses the Overworld without storage.
    const {x,y,z}=block.location, o=faces[blockFace], cells=[{x,y,z}];
    if (o) cells.push({x:x+o[0],y:y+o[1],z:z+o[2]});
    if (cells.some(cell=>denied(player,getClaimAt(cell,block.dimension.id)))) event.cancel=true;
  } catch (error) { event.cancel=true; unavailable('bucket',error); }
}
const guards=[['playerInteractWithEntity',guard],['entityHurt',hurtGuard],['playerInteractWithBlock',bucketGuard]];
for (const [name,callback] of guards) world.beforeEvents[name].subscribe(callback);

const legacyLog=/^log:(?:minecraft:[a-z_]+:)?-?\d+,-?\d+,-?\d+$/;
/** Remove the old one-key-per-block history in small batches. */
export function sweepPlacementLog(){
  const ids=world.getDynamicPropertyIds().filter(id=>legacyLog.test(id));
  let next=0;
  const run=system.runInterval(()=>{
    for(let n=0;n<200 && next<ids.length;n++)world.setDynamicProperty(ids[next++],undefined);
    if(next<ids.length)return;
    system.clearRun(run);
    console.warn(`[Claims] Placement log cleanup removed ${ids.length}`);
  },1);
}
function report(){
  console.warn('[CLAIMS_RUNTIME] '+JSON.stringify({storageReady:isStorageReady(),claims:ALL_DATA.claims?.length??0,guards:guards.map(g=>g[0])}));
}
system.runTimeout(()=>{report();if(isStorageReady())sweepPlacementLog();},40);
system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id==='landclaim:runtime_audit' && event.sourceType==='Server' && !event.sourceEntity && !event.sourceBlock)report();
});
