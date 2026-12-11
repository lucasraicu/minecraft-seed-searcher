// Compile one reviewed disposable entry point and bind its complete input closure.
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs';
import {resolve,dirname,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const out=dirname(fileURLToPath(import.meta.url)),root=resolve(out,'../..'),base=resolve(root,'..'),economy=resolve(root,'server-addons/economy');
const phase=process.argv[2];if(!/^competitive_(market|shelf|policy|arena|height|stall)(?:_[a-z0-9]+)*_(capture|restore)$/.test(phase??''))throw Error('Unknown integrated native scope');
const require=createRequire(resolve(economy,'package.json')),outfile=resolve(out,phase+'.js'),gates=['competitive_qualification.ts','bank_setup_evidence.ts','auction_qualification.ts'].map(name=>'source/server-addons/economy/src/runtime/'+name);
const labels='source/server-addons/economy/src/gameplay/ui/menu_labels.ts',labelCheck=resolve(economy,'tools/menu_label_boundary.py');
execFileSync('python3',[labelCheck,economy],{stdio:'inherit'});
const result=require('esbuild').buildSync({absWorkingDir:base,entryPoints:[resolve(out,phase+'.ts')],outfile,bundle:true,platform:'neutral',format:'esm',target:'es2022',metafile:true,external:['@minecraft/server','@minecraft/server-ui','@minecraft/server-gametest']});
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex'),inputs={};
function bind(path){const name=relative(base,path);if(name.startsWith('../'))throw Error('Native input escapes the version root');if(!gates.includes(name)&&name!==labels)inputs[name]=digest(path);}
function tree(path){for(const name of readdirSync(path)){const child=resolve(path,name);if(child===resolve(economy,'economy_bp/scripts'))continue;if(statSync(child).isDirectory())tree(child);else bind(child);}}
bind(labelCheck);
if(phase.startsWith('competitive_stall_'))bind(resolve(out,'grace_plot_fixture.js'));
if(phase.startsWith('competitive_market_'))bind(resolve(out,'market_cache_fixture.js'));
for(const name of Object.keys(result.metafile.inputs))bind(resolve(base,name));
// Bind complete authored production source/config/assets and the actual overlaid
// archives. A source edit cannot inherit an unrelated historical probe PASS.
// The production compiled main is neither staged nor executed by these scoped
// probes. Its authored TS closure is bound; final production-pack startup is a
// separate release check after native gate generation and the production build.
for(const name of ['src','config','economy_bp','economy_rp'])tree(resolve(economy,name));
tree(resolve(root,'server-addons/compatibility/vendor'));
bind(resolve(root,'server-addons/compatibility/shared/menu-inventory.js'));
for(const name of ['generated/bank-empty.mcstructure','tools/generate_competitive_qualification.py','tools/generate_bank_setup.py','tools/packaging/auction_qualification.py','tools/bedrock/harness.py'])bind(resolve(economy,name));
for(const name of ['native_check.py','integrated_native.py','build_integrated.mjs','compatibility-dist/The land claim Addon[4.0.0].mcaddon','compatibility-dist/Gravestones V2.0.8.mcaddon','compatibility-dist/delta-provenance-manifest.json'])bind(resolve(out,name));
bind(resolve(root,'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py'));bind(resolve(root,'server-addons/compatibility/build.py'));
writeFileSync(resolve(out,'SOURCE_'+phase+'.json'),JSON.stringify({phase,bundleSha256:digest(outfile),excludedGeneratedGates:gates,presentationOnly:[labels],inputs},null,2)+'\n');
console.log(JSON.stringify({phase,inputs:Object.keys(inputs).length,bundleSha256:digest(outfile),excludedGeneratedGates:gates}));
