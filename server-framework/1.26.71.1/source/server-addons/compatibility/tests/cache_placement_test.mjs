import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('cache base authority checks server origin, both real claim lookups, team ownership, bans and the current claim revision',()=>{
 const player={id:'p',name:'Player',isValid:true,location:{x:1,y:65,z:1},dimension:{id:'minecraft:overworld'}},claim={baseId:9,team:1};
 let handler;const answers=[];let feetClaim=claim,pointClaim=claim,ready=true;
 const sandbox={world:{getAllPlayers:()=>[player],scoreboard:{getObjective:()=>({getScore:key=>key==='boot'?12:18})}},system:{afterEvents:{scriptEventReceive:{subscribe:f=>handler=f}},sendScriptEvent:(id,msg)=>answers.push(JSON.parse(msg))},
  isStorageReady:()=>ready,baseScope:()=>({team:1}),baseTeam:c=>c.team,getClaimAt:p=>p.x===1?feetClaim:pointClaim};
 const code=readFileSync(new URL('../vendor/landclaim/scripts/cache-placement.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replace(/^export /gm,'');
 vm.runInNewContext(code+'\ninstallCachePlacement()',sandbox);
 const request=(type='Server')=>handler({id:'economy:cache_base_check',sourceType:type,message:JSON.stringify({version:1,id:'r',player:'p',team:1,target:{dimension:'minecraft:overworld',x:2,y:65,z:1}})});
 request('Entity');assert.equal(answers.length,0);request();assert.equal(answers.at(-1).allowed,true);assert.equal(answers.at(-1).revision,18);
 feetClaim={baseId:8,team:1};request();assert.equal(answers.at(-1).allowed,false);feetClaim=claim;
 pointClaim={baseId:9,team:2};request();assert.equal(answers.at(-1).allowed,false);
 pointClaim={...claim,banned:['Player']};request();assert.equal(answers.at(-1).allowed,false);
 ready=false;const count=answers.length;request();assert.equal(answers.length,count);
});
