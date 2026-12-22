// Compile the original source, prove byte equality, then adapt only the trophy port for this variant.
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)),base=resolve(here,'..'),eco=resolve(base,'source/server-addons/economy');
const {build}=createRequire(resolve(eco,'package.json'))('esbuild');
const [mode,out]=process.argv.slice(2);
const options={absWorkingDir:eco,write:false,bundle:true,format:'esm',platform:'neutral',target:'es2022',external:['@minecraft/*']};
const source=resolve(eco,'src/runtime/combat_trophies.ts');
const original=readFileSync(source,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw Error('Unexpected source anchor '+a);return s.replace(a,()=>b)}
const port=readFileSync(resolve(here,'portrait_port.ts'),'utf8');
let code=once(original,"/** A named vanilla head is a trophy, not a claim to reproduce the target's skin. */",port);
code=once(code,"const head=new ItemStack('minecraft:player_head',1);","const head=portrait(record.target);");
code=once(code,"item?.typeId==='minecraft:player_head'","item && (item.typeId==='minecraft:player_head'||portraitType(item.typeId))");
code=once(code,"  return matches===1",`  const worn=player.getComponent('minecraft:equippable')?.getEquipment(EquipmentSlot.Head);
  inspect(worn);
  return matches===1`);
if(mode==='source'){writeFileSync(out,code,{flag:'wx'});process.exit(0)}
const patches=JSON.parse(readFileSync(resolve(here,'pre_device_patches.json'),'utf8')).economy,patched=new Set();
let count=0;
const bank={name:'bank-guard',setup(b){b.onLoad({filter:/runtime\/bank(_access_policy)?\.ts$/},args=>{
 const rows=patches.filter(p=>resolve(eco,'..',p.file)===args.path);if(!rows.length)return;
 patched.add(rows[0].file);
 return {contents:rows.reduce((s,p)=>once(s,p.old,p.new),readFileSync(args.path,'utf8')),loader:'ts',resolveDir:dirname(args.path)};
})}};
const plugins=[bank,...(mode==='plain'?[]:[{name:'trophy-only',setup(b){b.onLoad({filter:/combat_trophies\.ts$/},args=>{
 if(args.path!==source)return;count++;return {contents:code,loader:'ts',resolveDir:dirname(source)};
})}}])];
if(['plain','product'].includes(mode)){
 const originalBundle=(await build({...options,entryPoints:['src/main.ts']})).outputFiles[0].contents;
 if(!Buffer.from(originalBundle).equals(readFileSync(out)))throw Error('Phase 5 cannot be reproduced');
}
const entryPoints=[['plain','product'].includes(mode)?'src/main.ts':resolve(here,mode+'.js')];
const compiled=await build({...options,entryPoints,plugins});
if(patched.size!==new Set(patches.map(p=>p.file)).size)throw Error('A bank patch was not bundled');
if(count!==(mode==='plain'?0:1))throw Error('Unexpected number of trophy port loads');
writeFileSync(out,compiled.outputFiles[0].contents);
