import {system,world,TextPrimitive} from '@minecraft/server';
import {mapCommission,mapFramePoint} from '../runtime/map_commissioning.js';
import {isMapSurveyor} from '../runtime/map_surveyor_identity.js';
import {projectWallMarker} from '../core/map_wall_projection.js';

export function installMapWallDots():void {
  const shapes=new Map<string,TextPrimitive>();
  let pending='',sentAt=0,sequence=0;
  function retire(keep:Set<string>){
    for(const [id,shape] of shapes)if(!keep.has(id)){
      try{shape.remove();}catch{/* The dimension can already have discarded the primitive. */}
      shapes.delete(id);
    }
  }
  function scene(){
    const record=mapCommission();
    if(!record?.townFinalReported||record.reports.length!==64||record.reports.some(r=>!r.mounted||r.locked))return;
    const first=mapFramePoint(record,1,1),last=mapFramePoint(record,1,8),bottom=mapFramePoint(record,8,1);
    const players=world.getAllPlayers().filter(p=>p.isValid&&p.dimension.id==='minecraft:overworld'&&!isMapSurveyor(p));
    const viewers=players.filter(p=>Math.hypot(p.location.x-(first.x+last.x+1)/2,
      p.location.y-(first.y+bottom.y+1)/2,p.location.z-(first.z+last.z+1)/2)<=16);
    if(viewers.length)return {first,last,bottom,players,viewers,rotation:record.rotation};
  }
  type BaseRow={id:number;name:string;x:number;z:number};
  const labels=new Map<number,TextPrimitive>();
  function retireLabels(keep:Set<number>){
    for(const [id,label] of labels)if(!keep.has(id)){
      try{label.remove();}catch{/* Already discarded. */}
      labels.delete(id);
    }
  }
  let bases:{request:string;tick:number;border:{x:number;z:number};parts:Map<number,BaseRow[]>;count?:number}|undefined;
  system.afterEvents.scriptEventReceive.subscribe(event=>{
    if(event.id!=='economy:map_wall_base_rows'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||!bases)return;
    try{
      const data=JSON.parse(event.message);
      if(data.request!==bases.request||system.currentTick-bases.tick>=40)return;
      if(!Number.isSafeInteger(data.pages)||data.pages<1||!Number.isSafeInteger(data.page)||data.page<0||data.page>=data.pages||
        !Array.isArray(data.rows)||data.rows.length>16||bases.parts.has(data.page)||(bases.count!==undefined&&bases.count!==data.pages))throw Error('Invalid base directory page');
      bases.count=data.pages;bases.parts.set(data.page,data.rows);
      if(bases.parts.size!==data.pages)return;
      const wall=scene(),keep=new Set<number>(),seen=new Set<number>();
      if(wall){
        const dimension=world.getDimension('minecraft:overworld');
        for(const rows of bases.parts.values())for(const row of rows){
          if(!Number.isSafeInteger(row.id)||row.id<1||seen.has(row.id)||typeof row.name!=='string'||!Number.isFinite(row.x)||!Number.isFinite(row.z))throw Error('Invalid base directory record');
          seen.add(row.id);
          const name=row.name.replace(/§.|[\u0000-\u001f\u007f]/gu,'').trim();
          const pos=projectWallMarker(wall.first,wall.last,wall.bottom,bases.border,row);
          if(!pos||!name)continue;
          const location={dimension,...pos};let label=labels.get(row.id);
          if(!label){
            label=new TextPrimitive(location,name);label.defaultVisibleToAll=false;label.useRotation=true;
            label.rotation={x:0,y:(540-wall.rotation)%360,z:0};label.depthTest=true;label.scale=.25;
            label.visibleTo=wall.viewers;world.primitiveShapesManager.addText(label,dimension);labels.set(row.id,label);
          }else{
            label.setLocation(location);if(label.text!==name)label.setText(name);label.visibleTo=wall.viewers;
          }
          keep.add(row.id);
        }
      }
      retireLabels(keep);bases=undefined;
    }catch{bases=undefined;retireLabels(new Set());}
  });
  system.runInterval(()=>{
    try{
      const current=scene();
      if(pending||!current)retire(new Set());
      if(pending||bases||!current)retireLabels(new Set());
      bases=undefined;
      pending='';
      if(!current)return;
      sentAt=system.currentTick;pending='wall_'+sentAt+'_'+(++sequence);
      system.sendScriptEvent('economy:map_wall_border',pending);
    }catch{pending='';retire(new Set());}
  },40);
  system.afterEvents.scriptEventReceive.subscribe(event=>{
    if(event.id!=='economy:map_wall_geometry'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||!pending||event.message.length>240)return;
    try{
      const border=JSON.parse(event.message);
      if(border.request!==pending||!Number.isSafeInteger(border.x)||!Number.isSafeInteger(border.z)||system.currentTick-sentAt>=40)return;
      if(border.x!==-64||border.z!==-64){pending='';retire(new Set());retireLabels(new Set());return;}
      pending='';
      const wall=scene(),keep=new Set<string>();
      if(wall){
        const dimension=world.getDimension('minecraft:overworld');
        for(const player of wall.players){
          const pos=projectWallMarker(wall.first,wall.last,wall.bottom,border,player.location);
          if(!pos)continue;
          const location={dimension,...pos};let dot=shapes.get(player.id);
          if(!dot){
            dot=new TextPrimitive(location,'●');dot.defaultVisibleToAll=false;dot.scale=.35;
            dot.depthTest=true;dot.useRotation=true;dot.rotation={x:0,y:(540-wall.rotation)%360,z:0};
            dot.backfaceVisible=true;dot.textBackfaceVisible=true;
            dot.backgroundColorOverride={red:0,green:0,blue:0,alpha:0};
            dot.visibleTo=wall.viewers;world.primitiveShapesManager.addText(dot,dimension);shapes.set(player.id,dot);
          }else{dot.setLocation(location);dot.visibleTo=wall.viewers;}
          keep.add(player.id);
        }
      }
      retire(keep);
      if(wall){
        bases={request:border.request,tick:system.currentTick,border:{x:border.x,z:border.z},parts:new Map()};
        system.sendScriptEvent('economy:map_wall_bases',border.request);
      }else retireLabels(new Set());
    }catch{retire(new Set());}
  });
}
