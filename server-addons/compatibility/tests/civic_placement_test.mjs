import test from 'node:test';
import assert from 'node:assert/strict';
import {createLandClaimBankModule} from './bank_test_helpers/bank_harness.mjs';

const bounds=JSON.stringify({dimension:'minecraft:overworld',min:{x:0,y:4,z:0},max:{x:30,y:13,z:30}});
function request(system,extra={}){system.afterEvents.scriptEventReceive.fire({id:'economy:civic_placement_check',sourceType:'Server',message:JSON.stringify({version:1,requestId:'request_1',bounds}),...extra});return system.sentScriptEvents.filter(e=>e.id==='economy:civic_placement_check_ack').map(e=>JSON.parse(e.message)).at(-1);}
test('claim clearance is read-only, requires trusted source, and echoes correlated exact bounds',()=>{
 const {db,world,system}=createLandClaimBankModule();db.loadAllData();const before=JSON.stringify(db.ALL_DATA);
 request(system,{sourceType:'Entity'});request(system,{sourceEntity:{}});request(system,{sourceBlock:{}});assert.equal(system.sentScriptEvents.length,0);
 assert.deepEqual(request(system),{requestId:'request_1',bounds,ready:true});assert.equal(JSON.stringify(db.ALL_DATA),before);
});
for(const type of ['player','bank','town clipped','town parent','other dimension'])test(`claim clearance handles ${type} overlap`,()=>{
 const {db,system}=createLandClaimBankModule();db.loadAllData();
 db.ALL_DATA.claims.push({id:'existing',owner:type==='player'?'Player':'Server',name:type,dimension:type==='other dimension'?'minecraft:nether':'minecraft:overworld',min:{x:type==='town clipped'?5:-10,z:-10},max:{x:40,z:40},civicManaged:type.startsWith('town'),civicKind:type.startsWith('town')?'town':undefined});
 const before=JSON.stringify(db.ALL_DATA.claims),ack=request(system);assert.equal(ack.ready,['town parent','other dimension'].includes(type));assert.equal(JSON.stringify(db.ALL_DATA.claims),before);
});
test('claim clearance rejects invalid world bounds and unavailable storage',()=>{
 const {db,system}=createLandClaimBankModule();assert.equal(request(system).ready,false);db.loadAllData();
 for(const invalid of [{min:{x:0,y:4,z:0},max:{x:80,y:13,z:30}},{min:{x:0,y:-65,z:0},max:{x:30,y:13,z:30}},{min:{x:5,y:4,z:0},max:{x:0,y:13,z:30}}]){
  const message=JSON.stringify({version:1,requestId:'bad',bounds:JSON.stringify({dimension:'minecraft:overworld',...invalid})});assert.equal(request(system,{message}).ready,false);
 }
});
