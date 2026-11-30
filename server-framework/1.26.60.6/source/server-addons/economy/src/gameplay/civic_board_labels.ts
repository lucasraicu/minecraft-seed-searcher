import {world,system,TextPrimitive,type Player} from '@minecraft/server';
import {civicZones,contains} from '../runtime/civic_zones.js';
import {financialServices} from './financial_gameplay.js';
import {bountyRow} from './bounty_presentation.js';
import {BOARD_ICONS} from './board_icons.js';
const clean=(text:string)=>text.replace(/§./g,'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,24);
export class CivicBoardLabelController{
 private shapes=new Map<string,TextPrimitive>();
 constructor(private readonly readState:typeof financialServices=financialServices){}
 clear():void{for(const shape of this.shapes.values())try{shape.remove();}catch{}this.shapes.clear();}
 refresh(players:readonly Player[],now=Date.now()):void{
  const active=new Set<string>(),state=this.readState();
  for(const zone of civicZones().filter(zone=>zone.kind==='bounty')){
   const fixture=zone.fixtures.find(row=>row.service==='bounty');if(!fixture)continue;
   const viewers=players.filter(player=>player.isValid&&contains(zone,player.dimension.id,player.location)&&Math.hypot(player.location.x-fixture.x,player.location.y-fixture.y,player.location.z-fixture.z)<=16);
   if(!viewers.length)continue;
   const dimension=world.getDimension(zone.dimension);if(dimension.getBlock(fixture)?.typeId!==fixture.typeId)continue;
   const bounties=state?.combat.bounties()??[],rows=bounties.slice(0,3).map(bounty=>`${clean(state!.platform.engine.getAccount(bounty.target)?.displayName??'Player')} · ${bountyRow(bounty,now,state!.combat.isWanted(bounty.target,now),state!.combat.newTermsVersion)}`);
   // Short enough to read at scale 0.55 from the approach; details live in the board menu.
   const text=[`${BOARD_ICONS.bounty} BOUNTIES`,...rows,...(rows.length?[]:[state?'No targets right now':'Bounty board']),'Use the board for details'].join('\n');
   const key=JSON.stringify([zone.id,zone.dimension,fixture.x,fixture.y,fixture.z]);let shape=this.shapes.get(key);
   if(!shape){shape=new TextPrimitive({dimension,x:fixture.x+.5,y:fixture.y+2.2,z:fixture.z+.5},text);shape.defaultVisibleToAll=false;shape.scale=.55;shape.color={red:1,green:1,blue:1,alpha:1};shape.depthTest=true;shape.backgroundColorOverride={red:0,green:0,blue:0,alpha:0};world.primitiveShapesManager.addText(shape,dimension);this.shapes.set(key,shape);}
   else if(shape.text!==text)shape.setText(text);
   shape.visibleTo=[...viewers];active.add(key);
  }
  for(const [id,shape] of this.shapes)if(!active.has(id)){try{shape.remove();}catch{}this.shapes.delete(id);}
 }
}
let installed=false;
export function installCivicBoardLabels():void{if(installed)return;installed=true;const controller=new CivicBoardLabelController();system.runInterval(()=>{try{controller.refresh(world.getAllPlayers());}catch(error){controller.clear();console.warn(`[CIVIC_BOARD_LABELS] ${String(error)}`);}},40);}
