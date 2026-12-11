import {gameplayPlayers} from '../runtime/map_surveyor_identity.js';
import {world,system,TextPrimitive,type Player} from '@minecraft/server';
import type {EconomyPlatform} from './types.js';
import {bankLabelViewers} from './bank_label_visibility.js';
/** Native name tags cannot be restricted per viewer; use gated owned text instead. */
export class BankTellerLabelController{
 private shapes=new Map<string,TextPrimitive>();
 clear():void{for(const shape of this.shapes.values())try{shape.remove();}catch{}this.shapes.clear();}
 refresh(platform:EconomyPlatform,players:readonly Player[]):void{
  const bank=platform.bank.getState();if(!bank){this.clear();return;}
  const viewers=bankLabelViewers(bank,players,'public');if(!viewers.length){this.clear();return;}
  const dimension=world.getDimension(bank.dimension),live=new Set<string>();
  for(const teller of dimension.getEntities({type:'economy:teller',tags:['economy:bank']})){
   if(!teller.isValid||!platform.bank.isTeller(teller))continue;
   const location={dimension,x:teller.location.x,y:teller.location.y+2.3,z:teller.location.z};
   const local=bankLabelViewers(bank,viewers,'public',location,16);if(!local.length)continue;
   live.add(teller.id);let shape=this.shapes.get(teller.id);
   if(shape&&(shape.location.x!==location.x||shape.location.y!==location.y||shape.location.z!==location.z)){shape.remove();this.shapes.delete(teller.id);shape=undefined;}
   if(!shape){
    shape=new TextPrimitive(location,'Bank Teller');shape.defaultVisibleToAll=false;shape.visibleTo=local;
    shape.depthTest=true;shape.color={red:.4,green:1,blue:1,alpha:1};shape.scale=.65;
    shape.backgroundColorOverride={red:0,green:0,blue:0,alpha:0};world.primitiveShapesManager.addText(shape,dimension);this.shapes.set(teller.id,shape);
   }else shape.visibleTo=local;
  }
  for(const [id,shape] of this.shapes)if(!live.has(id)){try{shape.remove();}catch{}this.shapes.delete(id);}
 }
}
let installed=false;
export function installBankTellerLabels(platform:EconomyPlatform):void{
 if(installed)return;installed=true;const controller=new BankTellerLabelController();
 system.runInterval(()=>{try{controller.refresh(platform,gameplayPlayers());}catch(error){controller.clear();console.warn(`[BANK_TELLER_LABELS] ${String(error)}`);}},20);
}
