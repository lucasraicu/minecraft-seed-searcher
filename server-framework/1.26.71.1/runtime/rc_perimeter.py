"""Inspect the sanitized bank exclusion in its own pack context on an offline copy."""
import sys,subprocess as sp,json,os
from stage import stage
from probe import BASE,dump,digest,R
label=sys.argv[1];assert label.isidentifier()
pkg=BASE/'packages/rc-plain'
stage(pkg,label,'converted')
entry=next((R/'tests'/label/'behavior_packs').glob('pack_0db*/scripts/grave.js'))
original=digest(entry)
with entry.open('a') as file:file.write("""
system.runTimeout(async()=>{
 const out={ok:false,columns:[],floors:{}};
 try {
 const zone=readBankZone();if(!zone)throw Error('Missing bank exclusion');
 const {min,max}=zone.bounds, cx=(min.x+max.x)/2, cz=(min.z+max.z)/2,dimension=world.getDimension(zone.dimension);
 const positions=[];
 for(const d of [0,2,-2,4,-4])positions.push([min.x-2,cz+d],[max.x+2,cz+d],[cx+d,min.z-2],[cx+d,max.z+2]);
 dimension.runCommand('tickingarea add circle '+cx+' '+zone.origin.y+' '+cz+' 3 rcscan true');
 await new Promise(resolve=>system.runTimeout(resolve,65));
 for(const [x,z] of positions){
  const matches=[];
  for(let y=zone.origin.y-8;y<=zone.origin.y+8;y++){
   const floor=dimension.getBlock({x,y,z}),a=dimension.getBlock({x,y:y+1,z}),b=dimension.getBlock({x,y:y+2,z});
   if(!floor||!a||!b)throw Error('unloaded');
   if(!floor.isAir&&a.isAir&&b.isAir){
     matches.push([y,floor.typeId,solidFloor(floor)]);
     out.floors[floor.typeId]=(out.floors[floor.typeId]||0)+1;
   }
  }
  out.columns.push([x,z,matches]);
 }
 out.found=!!safeBankGraveLocation(dimension,zone.origin);out.ok=true;
 }catch(e){out.error=String(e)}
 console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(out));
},60);
""")
sp.run([sys.executable,'-B',BASE/'runtime/run_local.py',label,'stock',label],env=dict(os.environ,DELAY='30'),check=True)
path=R/'logs'/(label+'.log')
raw=path.read_text()
item,=[json.JSONDecoder().raw_decode(l.split('[ECONOMY_RECEIPT]',1)[1])[0] for l in raw.splitlines() if '[ECONOMY_RECEIPT]' in l]
print(item.get('error'),item['floors'],item.get('found'))
assert item['ok'] and len(item['columns'])==20 and ' ERROR' not in raw
dump(BASE/'verification'/(label+'.json'),dict(original=original,log=digest(path),**item))
