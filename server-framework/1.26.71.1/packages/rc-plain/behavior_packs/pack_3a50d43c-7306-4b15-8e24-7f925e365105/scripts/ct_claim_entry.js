// Original local supplement for the private Central Town pack. No 5.x code.
import './main.js';
import { world } from '@minecraft/server';
import { getClaimAt, isStorageReady } from './database.js';
import { mayUseBase, ownsBase } from './team-bases.js';
import { isAdmin } from './utils.js';
import { isBankClaim } from './bank-bridge.js';

const storageAndDisplay = new Set([
  'minecraft:armor_stand','minecraft:chest_minecart','minecraft:hopper_minecart',
  'minecraft:chest_boat','minecraft:chest_raft'
]);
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
    const claim=getClaimAt(target.location,target.dimension.id);
    if(!claim || isBankClaim(claim) || isAdmin(player))return;
    if(!mayUseBase(player,claim) || ((claim.banned??[]).includes(player.name) && !ownsBase(player,claim)))event.cancel=true;
  } catch (error) {
    event.cancel=true;
    console.warn('[Central Town] Claim entity access unavailable: '+String(error));
  }
}
world.beforeEvents.playerInteractWithEntity.subscribe(guard);
