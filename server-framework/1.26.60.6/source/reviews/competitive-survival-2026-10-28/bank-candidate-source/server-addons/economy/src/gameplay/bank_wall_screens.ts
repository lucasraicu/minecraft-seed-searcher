import {world,system,TextPrimitive,type Player} from '@minecraft/server';
import type {EconomyPlatform} from './types.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import {BANK_SCREENS} from '../runtime/bank_screens_layout.js';
import {getRankedLeaderboard} from './leaderboard_ui.js';

const clean=(value:unknown,max=30)=>String(value??'').replace(/§./g,'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,max);
export function wallScreenText(platform:EconomyPlatform):Record<'market'|'wealth'|'requests',string>{
 const lots=[...platform.engine.getLedger().lots.values()].filter(lot=>lot.status==='ACTIVE');
 const ranking=getRankedLeaderboard(platform);
 const requests=(platform.requests?.all()??[]).filter(job=>job.status==='OPEN');
 return {
  market:['MARKET DIRECTORY',`${lots.length} active listings`,...lots.slice(0,4).map(lot=>`${clean(lot.itemPreview.nameTag||lot.itemPreview.typeId.replace('minecraft:',''),22)}  ${lot.priceCoins} coins`),...(lots.length?[]:['No listings yet']), 'Tap screen to browse'].join('\n'),
  wealth:['WEALTH RANKINGS',...ranking.entries.slice(0,5).map(entry=>`${entry.rank}. ${clean(entry.displayName,20)}  ${entry.coins.toLocaleString()}`),...(ranking.entries.length?[]:['No ranked accounts yet']),'Tap screen for full rankings'].join('\n'),
  requests:['SPECIAL REQUESTS',`${requests.length} open requests`,...requests.slice(0,1).map(job=>`${clean(job.item.typeId.replace('minecraft:',''),18)} x${job.item.count}  ${job.reward} coins`),...(requests.length?[]:['No open requests yet']),'Tap screen to browse or post'].join('\n')
 };
}
export class BankWallScreenController{
 private shapes=new Map<string,TextPrimitive>();private key='';private content='';
 clear():void{for(const shape of this.shapes.values())try{shape.remove();}catch{}this.shapes.clear();this.key='';this.content='';}
 refresh(platform:EconomyPlatform,players:readonly Player[]):void{
  const bank=platform.bank.getState();
  if(!bank||bank.structureHash!==BANK_LAYOUT.structureHash){this.clear();return;}
  const viewers=players.filter(p=>p.isValid&&p.dimension.id===bank.dimension&&Math.hypot(p.location.x-bank.cx,p.location.z-bank.cz)<64);
  if(!viewers.length){this.clear();return;}
  const key=JSON.stringify([bank.dimension,bank.origin]),texts=wallScreenText(platform),encoded=JSON.stringify(texts);
  if(key!==this.key)this.clear();this.key=key;
  for(const screen of BANK_SCREENS){
   let shape=this.shapes.get(screen.id);
   if(!shape){
    const height=screen.height,location={dimension:world.getDimension(bank.dimension),x:bank.origin.x+screen.x+(screen.direction==='east'?.08:screen.direction==='west'?.92:screen.width/2),y:bank.origin.y+screen.y+height/2,z:bank.origin.z+screen.z+(screen.direction==='south'?.08:screen.width/2)};
    shape=new TextPrimitive(location,texts[screen.id]);shape.useRotation=true;shape.rotation={x:0,y:screen.direction==='east'?270:screen.direction==='west'?90:180,z:0};
    shape.depthTest=true;shape.backfaceVisible=false;shape.textBackfaceVisible=false;shape.backgroundColorOverride={red:0,green:0,blue:0,alpha:0};
    shape.color={red:1,green:1,blue:1,alpha:1};shape.defaultVisibleToAll=false;shape.visibleTo=[...viewers];
    shape.scale=screen.id==='requests'?.55:1;shape.lineGapHeight=1;
    world.primitiveShapesManager.addText(shape,location.dimension);this.shapes.set(screen.id,shape);
   }else if(this.content!==encoded)shape.setText(texts[screen.id]);
   shape.visibleTo=[...viewers];
  }
  this.content=encoded;
 }
}
let installed=false;
export function installBankWallScreens(platform:EconomyPlatform):void{
 if(installed)return;installed=true;
 const controller=new BankWallScreenController();
 system.runInterval(()=>{try{controller.refresh(platform,world.getAllPlayers());}catch(error){controller.clear();console.warn(`[BANK_SCREENS] ${String(error)}`);}},40);
}
