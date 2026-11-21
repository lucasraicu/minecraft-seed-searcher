import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const out=dirname(fileURLToPath(import.meta.url)),root=resolve(out,'../..'),base=resolve(root,'..');
const phase=process.argv[2];if(!['bank_setup','bank_setup_fixture','bank_setup_40','bank_setup_capture','bank_setup_shelf_restore','bank_setup_shelves','shelf_rotation'].includes(phase))throw Error('Unknown scoped probe');
const req=createRequire(resolve(root,'server-addons/economy/package.json')),outfile=resolve(out,phase+'.js');
const result=req('esbuild').buildSync({absWorkingDir:base,entryPoints:[resolve(out,phase==='shelf_rotation'?'shelf_rotation.ts':phase==='bank_setup_shelf_restore'?'bank_setup_shelf_restore.ts':'bank_setup.ts')],outfile,bundle:true,platform:'neutral',format:'esm',target:'es2022',metafile:true,define:{__QUAL_BANK_FIXTURE__:String(phase==='bank_setup_fixture'||phase==='bank_setup_40'||phase==='bank_setup_capture'||phase==='bank_setup_shelves'),__QUAL_SHELF_SERVICE__:String(phase==='bank_setup_shelves')},external:['@minecraft/server','@minecraft/server-ui','@minecraft/server-gametest']});
const digest=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const gates=['competitive_qualification.ts','bank_setup_evidence.ts','auction_qualification.ts'].map(name=>'source/server-addons/economy/src/runtime/'+name);
const inputs=Object.fromEntries(Object.keys(result.metafile.inputs).filter(name=>!gates.includes(name)).map(p=>[p,digest(resolve(base,p))]));
for(const name of ['generate_competitive_qualification.py','generate_bank_setup.py','packaging/auction_qualification.py']){const p='source/server-addons/economy/tools/'+name;inputs[p]=digest(resolve(base,p));}
if(phase.startsWith('bank_setup'))for(const p of ['source/server-addons/economy/generated/bank-empty.mcstructure','source/server-addons/economy/config/bank-setup-layout.json','source/server-addons/economy/config/storefront-layout.json','source/reviews/competitive-survival-2026-10-28/compatibility-dist/The land claim Addon[4.0.0].mcaddon','source/reviews/competitive-survival-2026-10-28/compatibility-dist/Gravestones V2.0.8.mcaddon'])inputs[p]=digest(resolve(base,p));
if(phase.startsWith('bank_setup'))for(const p of ['source/server-addons/economy/economy_bp/entities/display_extractor.json','source/server-addons/economy/economy_rp/entity/display_extractor.entity.json','source/server-addons/economy/economy_rp/models/entity/economy_display_extractor.geo.json'])inputs[p]=digest(resolve(base,p));
if(phase.startsWith('bank_setup'))for(const p of ['source/server-addons/economy/config/shelf-workspace.json','source/server-addons/economy/tools/generate_shelf_workspace.py'])inputs[p]=digest(resolve(base,p));
writeFileSync(resolve(out,'SOURCE_'+phase+'.json'),JSON.stringify({phase,bundleSha256:digest(outfile),excludedGeneratedGates:gates,inputs},null,2)+'\n');
console.log(JSON.stringify({phase,inputs:Object.keys(inputs).length,bundleSha256:digest(outfile)}));
