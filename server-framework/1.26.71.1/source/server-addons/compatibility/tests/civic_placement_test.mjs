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

test('height-only arena claim clearance exempts only the exact saved server arena and stays read-only',()=>{
 const {db,system}=createLandClaimBankModule();db.loadAllData();const original={id:'civic:arena',kind:'arena',dimension:'minecraft:overworld',min:{x:100,y:4,z:200},max:{x:142,y:27,z:242}};
 db.ALL_DATA.claims.push({id:'civic:arena',owner:'Server',civicManaged:true,civicKind:'arena',dimension:original.dimension,min:{x:100,z:200},max:{x:142,z:242},baseY:39});
 const bounds=JSON.stringify({dimension:original.dimension,min:{x:100,y:1,z:200},max:{x:142,y:24,z:242}}),before=JSON.stringify(db.ALL_DATA.claims),message=JSON.stringify({version:1,requestId:'arena_move',bounds,relocateArenaFrom:original});
 assert.equal(request(system,{message}).ready,true);assert.equal(JSON.stringify(db.ALL_DATA.claims),before);
 const {relocateArenaFrom,...noException}=JSON.parse(message);assert.equal(request(system,{message:JSON.stringify(noException)}).ready,false,'ordinary placement must still reject existing arena claims');
 db.ALL_DATA.claims.push({id:'player',owner:'Player',dimension:original.dimension,min:{x:110,z:210},max:{x:115,z:215}});assert.equal(request(system,{message}).ready,false,'foreign claims remain protected');
});
for(const defect of ['changed footprint','wrong base','wrong owner','duplicate','horizontal move'])test(`arena claim relocation refuses ${defect}`,()=>{
 const {db,system}=createLandClaimBankModule();db.loadAllData();const original={id:'civic:arena',kind:'arena',dimension:'minecraft:overworld',min:{x:100,y:4,z:200},max:{x:142,y:27,z:242}},claim={id:'civic:arena',owner:'Server',civicManaged:true,civicKind:'arena',dimension:original.dimension,min:{x:100,z:200},max:{x:142,z:242},baseY:39};
 if(defect==='wrong base')claim.baseY=40;if(defect==='wrong owner')claim.owner='Player';if(defect==='changed footprint')claim.max.x=143;db.ALL_DATA.claims.push(claim);if(defect==='duplicate')db.ALL_DATA.claims.push({...claim});
 const target={dimension:original.dimension,min:{x:defect==='horizontal move'?101:100,y:1,z:200},max:{x:defect==='horizontal move'?143:142,y:24,z:242}};
 assert.equal(request(system,{message:JSON.stringify({version:1,requestId:'arena_move',bounds:JSON.stringify(target),relocateArenaFrom:original})}).ready,false);
});
