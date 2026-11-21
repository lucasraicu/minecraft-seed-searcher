// Reuse the existing actual 24-reward/fault probes with current source evidence.
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const out=dirname(fileURLToPath(import.meta.url)),root=resolve(out,'../..'),economy=resolve(root,'server-addons/economy');
const phase=process.argv[2];if(!['capture','restore'].includes(phase))throw Error('Choose capture or restore');
const entry=resolve(economy,'tools/bedrock',phase==='capture'?'native_isolated_auction_probe.js':'native_current_auction_restore_probe.js'),outfile=resolve(out,`auction_${phase}.js`);
const req=createRequire(resolve(economy,'package.json')),result=req('esbuild').buildSync({absWorkingDir:root,entryPoints:[entry],outfile,bundle:true,platform:'neutral',format:'esm',target:'es2022',metafile:true,external:['@minecraft/server','@minecraft/server-ui','@minecraft/server-gametest']});
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex'),inputs={};
for(const name of Object.keys(result.metafile.inputs))inputs[name]=sha(resolve(root,name));
for(const file of [fileURLToPath(import.meta.url),resolve(out,'auction_native.py'),resolve(out,'integrated_native.py'),resolve(economy,'tools/bedrock/harness.py'),resolve(root,'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py')])inputs[relative(root,file)]=sha(file);
const productionInputs=Object.keys(inputs).filter(name=>name.startsWith('server-addons/economy/src/'));
writeFileSync(resolve(out,`SOURCE_auction_${phase}.json`),JSON.stringify({phase:`auction_${phase}`,bundleSha256:sha(outfile),inputs,productionInputs,auctionInputs:productionInputs,image:'bedrock-verification-poc:1.26.60.6'},null,2)+'\n');
console.log(JSON.stringify({phase,inputs:Object.keys(inputs).length,productionInputs:productionInputs.length,bundleSha256:sha(outfile)}));
