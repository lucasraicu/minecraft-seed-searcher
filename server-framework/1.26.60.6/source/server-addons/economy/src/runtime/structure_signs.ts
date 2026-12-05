import {gameplayPlayers} from './map_surveyor_identity.js';
import {BlockVolume,SignSide,system,world,type Block,type Dimension} from '@minecraft/server';
import {civicZones,type CivicZone} from './civic_zones.js';

/**
 * Removes leftover signs from already-built structures (STRUCTURES.md #1–#3, user
 * decision: "we don't need signs"). The template files are not edited, so template
 * hashes and placement records stay valid; the placed copy loses the sign on its next
 * display refresh.
 *
 * A block is removed only while it is still a sign showing one of the known texts.
 * Screen tiles, other blocks, and signs someone has rewritten are left alone. Safe to
 * run repeatedly. "Teller 1–5" signs and the blank chair-armrest signs are kept.
 */
export interface SignRemoval {readonly x:number;readonly y:number;readonly z:number;readonly texts:readonly (readonly string[])[];}

/** Bank template coordinates (relative to the bank origin). */
export const BANK_SIGN_REMOVALS:readonly SignRemoval[]=[
 // Former ATM/Tickets wall, now the Item Requests screen (often already screen tiles).
 {x:4,y:3,z:15,texts:[['ATM'],['Item','Requests']]},
 {x:7,y:3,z:15,texts:[['Tickets'],['Item','Requests']]},
 {x:9,y:3,z:11,texts:[['ATM&Tickets','machine'],['Item','Requests']]},
 // Front-entrance "ATM" signs; also on the facade-cleanup list for upgraded banks.
 {x:12,y:3,z:28,texts:[['ATM'],['Bank','Tellers']]},
 {x:22,y:3,z:28,texts:[['ATM'],['Bank','Tellers']]},
 // Upstairs office sign with a real-looking player name.
 {x:16,y:15,z:15,texts:[['CEO','Mr. steve2443'],['CEO','Office']]},
];
/** The Nether Portal Hub's single entrance sign: blank as shipped. */
export const NETHER_HUB_SIGN_TEXTS:readonly (readonly string[])[]=[[],['Nether','Portals']];

export function signLines(text:string|undefined):string[]{return String(text??'').split('\n').map(line=>line.trim()).filter(Boolean);}
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((line,i)=>line===b[i]);

type SignBlock=Pick<Block,'typeId'|'getComponent'|'setType'>;
export type RemovalResult='removed'|'already'|'skipped';
export function removeSign(block:SignBlock|undefined,texts:readonly (readonly string[])[]):RemovalResult{
 if(!block)return 'skipped';
 if(block.typeId==='minecraft:air')return 'already';
 if(!/sign$/.test(block.typeId))return 'skipped';
 const sign=block.getComponent('minecraft:sign');if(!sign)return 'skipped';
 // Both faces: the front must show a known text and the back must be blank, so a
 // sign someone wrote on (either side) is kept.
 const front=signLines(sign.getText(SignSide.Front)),back=signLines(sign.getText(SignSide.Back));
 if(back.length||!texts.some(text=>same(front,text)))return 'skipped';
 block.setType('minecraft:air');
 return 'removed';
}

export function removeBankSigns(dimension:Pick<Dimension,'getBlock'>,origin:{x:number;y:number;z:number}):Record<RemovalResult,number>{
 const result={removed:0,already:0,skipped:0};
 for(const spec of BANK_SIGN_REMOVALS){
  let block:SignBlock|undefined;
  try{block=dimension.getBlock({x:origin.x+spec.x,y:origin.y+spec.y,z:origin.z+spec.z});}catch{block=undefined;}
  result[removeSign(block,spec.texts)]++;
 }
 return result;
}

/**
 * Zone records keep bounds but not rotation, so find the hub's sign: remove it only
 * when the zone holds exactly one wall sign and it still shows the shipped text.
 * The scan refuses unloaded chunks (it throws), so a partial scan is never mistaken for
 * "no sign here"; the caller retries until the whole zone is loaded.
 */
export function removeNetherHubSign(dimension:Pick<Dimension,'getBlocks'|'getBlock'>,zone:Pick<CivicZone,'min'|'max'>):RemovalResult{
 const signs=[...dimension.getBlocks(new BlockVolume(zone.min,zone.max),{includeTypes:['minecraft:wall_sign']},false).getBlockLocationIterator()];
 if(signs.length===0)return 'already';
 if(signs.length!==1)return 'skipped';
 return removeSign(dimension.getBlock(signs[0]),NETHER_HUB_SIGN_TEXTS);
}

let installed=false;
/** Runs once per Nether hub when a player is close enough to load it. */
export function installStructureSignCleanup():void{
 if(installed)return;installed=true;
 const settled=new Set<string>();
 system.runInterval(()=>{
  try{
   for(const zone of civicZones()){
    if(zone.kind!=='nether_hub'||settled.has(zone.id))continue;
    const near=gameplayPlayers().some(p=>p.dimension.id===zone.dimension&&p.location.x>=zone.min.x-16&&p.location.x<=zone.max.x+16&&p.location.z>=zone.min.z-16&&p.location.z<=zone.max.z+16);
    if(!near)continue;
    let outcome:RemovalResult;
    try{outcome=removeNetherHubSign(world.getDimension(zone.dimension),zone);}
    catch{continue;/* Part of the hub isn't loaded yet; try again on a later pass. */}
    settled.add(zone.id);
    if(outcome==='removed')console.warn(`[STRUCTURE_SIGNS] Removed Nether Portal Hub sign in ${zone.id}`);
   }
  }catch(error){console.warn(`[STRUCTURE_SIGNS] ${String(error)}`);}
 },100);
}
