import {gameplayPlayers} from '../runtime/map_surveyor_identity.js';
import {world,system,TextPrimitive,type Player} from '@minecraft/server';
import {bankLabelViewers} from './bank_label_visibility.js';
import type {EconomyPlatform} from './types.js';
import {BANK_SETUP_BAYS,BANK_SETUP_TEMPLATE_SHA256} from '../runtime/bank_setup_layout.js';
import {storefrontBindings,storefrontSlots,inspectStorefrontSlot} from '../runtime/storefronts.js';

const clean=(value:string)=>Array.from(value.replace(/§./g,'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').trim()).slice(0,24).join('')||'Assigned player';
export class BankBayLabelController {
  private shapes=new Map<string,TextPrimitive>();private originKey='';private generation=-1;
  private storefrontShapes=new Map<string,TextPrimitive>();private storefrontKey='';
  clear():void {for(const shape of [...this.shapes.values(),...this.storefrontShapes.values()])try{shape.remove();}catch{}this.shapes.clear();this.storefrontShapes.clear();this.storefrontKey='';this.originKey='';this.generation=-1;}
  refresh(platform:EconomyPlatform,players:readonly Player[]):void {
    // Viewer gates run before the storage registry read (load + checksum): an empty town skips the Bank state
    // read too, and a town with nobody in a label zone only reads the Bank state needed to classify them.
    // Either way existing labels are cleared, exactly as the original did once it reached these checks.
    if(!players.some(player=>player.isValid)){this.clear();return;}
    const bank=platform.bank.getState();
    if(!bank||bank.structureHash!==BANK_SETUP_TEMPLATE_SHA256){this.clear();return;}
    const staffViewers=bankLabelViewers(bank,players,'upstairs'),publicViewers=bankLabelViewers(bank,players,'public');
    if(!staffViewers.length&&!publicViewers.length){this.clear();return;}
    const registry=platform.services?.registry();
    if(registry?.phase!=='READY'){this.clear();return;}
    const dimension=world.getDimension(bank.dimension),key=JSON.stringify([bank.origin,bank.dimension]);
    if(key!==this.originKey)this.clear();this.originKey=key;
    const owners=new Map(platform.services!.ownership().map(row=>[row.columnId,row.accountId]));
    const generation=platform.engine.getLedger().generation,changed=this.generation!==generation;
    if(!staffViewers.length){for(const shape of this.shapes.values())try{shape.remove();}catch{}this.shapes.clear();}
    for(const bay of staffViewers.length?BANK_SETUP_BAYS:[]){
      const column=registry.columns.find(c=>c.columnId===`column_${bay.bayNumber}`&&c.stallId===bay.stallId);
      if(!column||bay.units.some(expected=>{
        const actual=column.units.find(u=>u.unitId===expected.unitId);
        return !actual||actual.role!==expected.role||actual.facing!==expected.facing||['a','b'].some(half=>{
          const a=actual[half as 'a'|'b'],e=expected[half as 'a'|'b'];return a.x!==bank.origin.x+e.x||a.y!==bank.origin.y+e.y||a.z!==bank.origin.z+e.z;
        });
      })){this.clear();throw Error('Bay labels require the exact verified stable storage mapping');}
      const unit=bay.units[0],first=dimension.getBlock({x:bank.origin.x+unit.a.x,y:bank.origin.y+unit.a.y,z:bank.origin.z+unit.a.z});
      if(!first){for(const suffix of ['owner','market1','market2','market3','job']){const id=`${bay.bayNumber}:${suffix}`,shape=this.shapes.get(id);try{shape?.remove();}catch{}this.shapes.delete(id);}continue;}
      const owner=owners.get(column.columnId),ownerText=owner?clean(platform.engine.getAccount(owner)?.displayName??'Assigned player'):'Unassigned';
      const rows=[{id:'owner',text:`Stall ${String(bay.bayNumber).padStart(2,'0')}\n${ownerText}`,unit:bay.units[3],dy:1.15},
        ...bay.units.map(u=>({id:u.role,text:({market1:'Market A',market2:'Market B',market3:'Market C',job:'Item Requests'} as const)[u.role],unit:u,dy:.45}))];
      for(const row of rows){
        const id=`${bay.bayNumber}:${row.id}`;let shape=this.shapes.get(id);
        if(!shape){
          const facing=row.unit.facing,front=facing===2?{x:0,z:-.53}:facing===3?{x:0,z:.53}:facing===4?{x:-.53,z:0}:{x:.53,z:0};
          const location={dimension,x:bank.origin.x+(row.unit.a.x+row.unit.b.x)/2+.5+front.x,y:bank.origin.y+row.unit.a.y+row.dy,z:bank.origin.z+(row.unit.a.z+row.unit.b.z)/2+.5+front.z};
          shape=new TextPrimitive(location,row.text);shape.useRotation=true;shape.rotation={x:0,y:facing===2?0:facing===3?180:facing===4?90:270,z:0};
          shape.depthTest=true;shape.backfaceVisible=false;shape.textBackfaceVisible=false;shape.backgroundColorOverride={red:0,green:0,blue:0,alpha:0};
          shape.color={red:1,green:1,blue:1,alpha:1};shape.scale=row.id==='owner'?.7:.55;shape.lineGapHeight=.1;shape.defaultVisibleToAll=false;
          world.primitiveShapesManager.addText(shape,dimension);this.shapes.set(id,shape);
        }else if(changed)shape.setText(row.text);
        const localViewers=bankLabelViewers(bank,staffViewers,'upstairs',shape.location);
        if(!localViewers.length){try{shape.remove();}catch{}this.shapes.delete(id);continue;}
        shape.visibleTo=localViewers;
      }
    }
    const storefronts=storefrontBindings(bank),frontKey=JSON.stringify(storefronts);
    if(frontKey!==this.storefrontKey){for(const shape of this.storefrontShapes.values())try{shape.remove();}catch{}this.storefrontShapes.clear();this.storefrontKey=frontKey;}
    for(const binding of storefronts){
      const slot=storefrontSlots(bank).find(s=>s.slotId===binding.slotId)!;
      try{inspectStorefrontSlot(bank,slot.slotId,true);}catch{
        try{this.storefrontShapes.get(binding.stallId)?.remove();}catch{}this.storefrontShapes.delete(binding.stallId);continue;
      }
      const stall=platform.engine.getLedger().stalls.get(binding.stallId);
      const inStock=stall?.lotIds.some(id=>platform.engine.getLedger().lots.get(id)?.status==='ACTIVE');
      const text=clean(stall?.displayName??`Stall ${String(binding.bayNumber).padStart(2,'0')}`)+(stall&&!inStock?'\nSold out':'');
      const location={dimension,x:slot.shelf.x+.5,y:slot.shelf.y+1.15,z:slot.shelf.z+.5};
      const viewers=bankLabelViewers(bank,publicViewers,'public',location);
      if(!viewers.length){try{this.storefrontShapes.get(binding.stallId)?.remove();}catch{}this.storefrontShapes.delete(binding.stallId);continue;}
      let shape=this.storefrontShapes.get(binding.stallId);
      if(!shape){
        shape=new TextPrimitive(location,text);shape.useRotation=true;shape.rotation={x:0,y:slot.facing==='east'?270:90,z:0};
        shape.depthTest=true;shape.backfaceVisible=false;shape.textBackfaceVisible=false;shape.backgroundColorOverride={red:0,green:0,blue:0,alpha:0};
        shape.scale=.55;shape.lineGapHeight=.1;shape.defaultVisibleToAll=false;
        world.primitiveShapesManager.addText(shape,dimension);this.storefrontShapes.set(binding.stallId,shape);
      }else if(changed)shape.setText(text);
      shape.color=stall?{red:1,green:1,blue:.33,alpha:1}:{red:1,green:1,blue:1,alpha:1};
      shape.visibleTo=[...viewers];
    }
    this.generation=generation;
  }
}
let installed=false;
export function installBankBayLabels(platform:EconomyPlatform):void {
  if(installed)return;installed=true;const controller=new BankBayLabelController();
  system.runInterval(()=>{try{controller.refresh(platform,gameplayPlayers());}catch(error){controller.clear();console.warn(`[Bank bay labels] ${String(error)}`);}},40);
}
