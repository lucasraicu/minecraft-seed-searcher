import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
const out=dirname(fileURLToPath(import.meta.url)),economy=resolve(out,'../../server-addons/economy'),req=createRequire(resolve(economy,'package.json')),generated=resolve(out,'registry-cache-benchmark');mkdirSync(generated,{recursive:true});
const entry=`import {world} from '@minecraft/server';
import {readRegistryRecord} from '${resolve(economy,'src/core/column_registry_codec.ts')}';
import {readNativeRegistry,writeNativeRegistry} from '${resolve(economy,'src/runtime/native_registry_store.ts')}';
const key='economy:benchmark_registry';
export const seed=value=>writeNativeRegistry(key,value);
export const cached=()=>readNativeRegistry(key);
// This is the pre-cache adapter read path: the same unchanged bounded codec,
// directly reading/parsing every native property on every call.
export const uncached=()=>readRegistryRecord({get:name=>{const value=world.getDynamicProperty(name);return value===undefined?undefined:JSON.parse(value);},set:()=>{},remove:()=>{}},key);
export {world};`;
const result=req('esbuild').buildSync({stdin:{contents:entry,resolveDir:economy,sourcefile:'registry_cache_comparison.ts'},outfile:resolve(generated,'comparison.mjs'),bundle:true,platform:'node',format:'esm',metafile:true,alias:{'@minecraft/server':resolve(economy,'tests/runtime/.generated/mock_minecraft.mjs')}});
const module=await import(pathToFileURL(resolve(generated,'comparison.mjs'))),config=JSON.parse(readFileSync(resolve(economy,'config/bank-setup-layout.json'))),value={version:1,capacity:40,bankId:'benchmark_bank',dimension:'minecraft:overworld',revision:160,phase:'READY',columns:config.bays.map(b=>({columnId:`column_${b.bayNumber}`,stallId:b.stallId,units:b.units.map(u=>({...u,a:{x:u.a.x+29000000,y:u.a.y+80,z:u.a.z-29000000},b:{x:u.b.x+29000000,y:u.b.y+80,z:u.b.z-29000000}}))}))};
module.seed(value);const expected=JSON.stringify(value);if(JSON.stringify(module.cached())!==expected||JSON.stringify(module.uncached())!==expected)throw Error('Comparison data differs');
const original=module.world.getDynamicProperty.bind(module.world);let reads=0;module.world.getDynamicProperty=name=>{reads++;return original(name);};
const iterations=500,measure=fn=>{for(let i=0;i<20;i++)fn();const samples=[];let propertyReads=0;for(let run=0;run<5;run++){reads=0;const start=performance.now();for(let i=0;i<iterations;i++)if(fn().columns.length!==40)throw Error('Invalid registry');samples.push(performance.now()-start);propertyReads=reads;}samples.sort((a,b)=>a-b);return {medianMilliseconds:samples[2],samplesMilliseconds:samples,propertyReadsPer500Calls:propertyReads};};
const before=measure(module.uncached),after=measure(module.cached);if(before.propertyReadsPer500Calls!==after.propertyReadsPer500Calls)throw Error('Cached adapter skipped referenced property reads');
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex'),inputs=Object.fromEntries(Object.keys(result.metafile.inputs).filter(p=>!p.endsWith('registry_cache_comparison.ts')).map(p=>[p,sha(p)]));
const report={environment:process.version,scope:'Node comparison of the pre-cache codec read path and current native adapter, not BDS tick qualification',columns:40,bytes:Buffer.byteLength(expected),iterations,medianRuns:5,before,after,speedup:before.medianMilliseconds/after.medianMilliseconds,allReferencedPropertiesStillRead:true,inputs};writeFileSync(resolve(out,'REGISTRY_CACHE_BENCHMARK_20261029.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,inputs:Object.keys(inputs).length}));
