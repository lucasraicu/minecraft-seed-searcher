import test from 'node:test';
import assert from 'node:assert/strict';
import {createLandClaimBankModule} from './bank_test_helpers/bank_harness.mjs';
function fixture(){
 const env=createLandClaimBankModule();env.db.loadAllData();let now=100000;
 env.context.Date=class extends Date{static now(){return now;}};
 const zone={version:1,zoneId:'renovation_bank',dimension:'minecraft:overworld',bounds:{min:{x:100,y:10,z:100},max:{x:136,y:50,z:140}},origin:{x:102,y:16,z:102},createClaim:true,fixtures:{stalls:[],boards:[]}};
 const emit=(id,data,sourceType='Server',extra={})=>env.system.afterEvents.scriptEventReceive.fire({id,message:JSON.stringify(data),sourceType,sourceEntity:null,sourceBlock:null,...extra});
 emit('economy:bank_protection',zone);assert(env.db.getVerifiedBankZone());
 const counter={x:106,y:17,z:118,typeId:'economy:market_stall'},shelf={x:106,y:18,z:118,typeId:'minecraft:birch_shelf'};
 const player={id:'op',playerPermissionLevel:2,dimension:{id:'minecraft:overworld'},location:{x:107,y:17,z:118}};
 const request={version:1,nonce:'renovation_nonce',playerId:player.id,zoneId:zone.zoneId,expiresAt:now+120000,cells:[counter,shelf]};
 return {...env,zone,counter,shelf,player,request,emit,clock:n=>{now=n;},allowed:(p=counter,type=p.typeId)=>env.db.isAuthorizedBankRenovation(player,p,type)};
}
test('renovation authorizes only the exact counter/shelf cells, operator identity, dimension and reach',()=>{
 const f=fixture();assert.equal(f.allowed(),false);f.emit('economy:bank_renovation',f.request);
 assert.equal(f.allowed(),true);assert.equal(f.allowed(f.shelf),true);
 assert.equal(f.allowed(f.counter,'minecraft:hopper'),false);assert.equal(f.allowed({...f.counter,x:107}),false);
 assert.equal(f.allowed({...f.counter,y:29}),false);assert.equal(f.allowed({...f.counter,z:119}),false);
 f.player.playerPermissionLevel=1;assert.equal(f.allowed(),false);f.player.playerPermissionLevel=2;
 f.player.id='another_op';assert.equal(f.allowed(),false);f.player.id='op';
 f.player.dimension.id='minecraft:nether';assert.equal(f.allowed(),false);f.player.dimension.id='minecraft:overworld';
 f.player.location.x+=20;assert.equal(f.allowed(),false);
});
test('forged sources, staff-storage cells, wrong types and overlong leases grant no placement',()=>{
 for(const [source,extra] of [['Entity',{}],['Block',{}],['Server',{sourceEntity:{id:'forger'}}],['Server',{sourceBlock:{}}]]){
  const f=fixture();f.emit('economy:bank_renovation',f.request,source,extra);assert.equal(f.allowed(),false);
 }
 for(const edit of [r=>{r.cells[0].y+=12;},r=>{r.cells[1].typeId='minecraft:chest';},r=>{r.expiresAt++;},r=>{r.zoneId='different';},r=>{r.cells.push({...r.cells[0]});}]){
  const f=fixture(),request=structuredClone(f.request);edit(request);f.emit('economy:bank_renovation',request);assert.equal(f.allowed(),false);
 }
});
test('leases expire exactly, reject clock regression and do not revive on bridge restart',()=>{
 const f=fixture();f.emit('economy:bank_renovation',f.request);f.clock(f.request.expiresAt-1);assert.equal(f.allowed(),true);
 f.clock(f.request.expiresAt);assert.equal(f.allowed(),false);f.clock(99999);assert.equal(f.allowed(),false);
 const cold=fixture();assert.equal(cold.allowed(),false);
});
test('a removed or changed administrative claim immediately retires placement authority',()=>{
 const f=fixture();f.emit('economy:bank_renovation',f.request);assert.equal(f.allowed(),true);
 const claim=f.db.ALL_DATA.claims[0];claim.owner='Private owner';assert.equal(f.allowed(),false);claim.owner='Server';
 f.db.ALL_DATA.claims.push({id:999,owner:'Other player',dimension:'minecraft:overworld',min:{x:105,z:117},max:{x:107,z:119}});assert.equal(f.allowed(),false);
 f.db.ALL_DATA.claims=[];assert.equal(f.allowed(),false);
});
test('only explicitly registered birch shelves receive public fixture acknowledgement',()=>{
 const f=fixture(),shelf={typeId:'minecraft:birch_shelf',location:{x:106,y:18,z:118},dimension:{id:'minecraft:overworld'}};
 f.emit('economy:bank_protection',{...f.zone,fixtures:{stalls:[],boards:[{x:4,y:2,z:16,typeId:'minecraft:birch_shelf'}]}});
 const zone=f.db.getVerifiedBankZone(),claim=f.db.ALL_DATA.claims.find(c=>c.id===zone.claimId);
 assert.equal(f.db.isAuthorizedBankFixtureBlock(shelf,claim),true);
 assert.equal(f.db.isAuthorizedBankFixtureBlock({...shelf,location:{...shelf.location,z:119}},claim),false);
});
