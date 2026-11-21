// Add policy-only instrumentation to the actual integrated source closure.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const out=dirname(fileURLToPath(import.meta.url)),base=resolve(out,'../../..'),stage=process.argv[2];if(!['capture','restore'].includes(stage))throw Error('Choose policy capture or restore');
const phase='competitive_policy_'+stage,result=spawnSync(process.execPath,[resolve(out,'build_integrated.mjs'),phase],{stdio:'inherit'});if(result.status!==0)process.exit(result.status??1);
const path=resolve(out,'SOURCE_'+phase+'.json'),manifest=JSON.parse(readFileSync(path));
for(const name of ['policy_native.py','policy_claim_fixture.js','build_policy.mjs']){const file=resolve(out,name);manifest.inputs[relative(base,file)]=createHash('sha256').update(readFileSync(file)).digest('hex');}
writeFileSync(path,JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({phase,policyFixtureBound:true,inputs:Object.keys(manifest.inputs).length}));
