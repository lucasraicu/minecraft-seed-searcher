import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
function fixture(){
 const T=1793500000000,acks=[];let handler,ready=true,claim={id:'home',owner:'Alice',members:['Bob'],flags:{pvp:false},banned:[]};
 const query=[];const system={afterEvents:{scriptEventReceive:{subscribe:fn=>{handler=fn;}}},sendScriptEvent:(id,message)=>acks.push({id,...JSON.parse(message)})};
 const scope=vm.createContext({system,isStorageReady:()=>ready,getClaimAt:(point,dimension)=>{query.push({point,dimension});return claim;},Date:{now:()=>T+1}});
 const path=new URL('../vendor/landclaim/scripts/departure-safety.js',import.meta.url),source=fs.readFileSync(path,'utf8').replace(/^import .*;\s*$/gm,'').replace('export function','function');
 vm.runInContext(source+'\ninstallDepartureSafety();',scope);
 const packet={version:1,requestId:'nonce',accountId:'account',consequenceId:'clog_account_1',playerName:'Alice',departedAt:T,location:{dimension:'minecraft:nether',x:12.5,y:65,z:20.5}};
 const send=(change={},origin={sourceType:'Server'})=>handler({id:'economy:departure_safety',...origin,message:JSON.stringify({...packet,...change})});
 return {acks,query,packet,send,setReady:value=>{ready=value;},setClaim:value=>{claim=value;},claim:()=>claim};
}
test('the exact captured departure point is read from the existing claim authority in every dimension',()=>{
 const f=fixture();for(const dimension of ['minecraft:overworld','minecraft:nether','minecraft:the_end']){
  f.send({location:{...f.packet.location,dimension}});assert.equal(f.acks.at(-1).safe,true);assert.equal(f.acks.at(-1).claimId,'home');assert.equal(f.query.at(-1).dimension,dimension);
  assert.deepEqual(f.acks.at(-1).location,{...f.packet.location,dimension});
 }
});
test('only a current owner or trusted, non-banned member of a PvP-protected claim qualifies',()=>{
 const f=fixture();f.send({playerName:'Bob'});assert.equal(f.acks.at(-1).safe,true);
 f.send({playerName:'Stranger'});assert.equal(f.acks.at(-1).safe,false);
 f.setClaim({...f.claim(),banned:['Bob']});f.send({playerName:'Bob'});assert.equal(f.acks.at(-1).safe,false);
 f.setClaim({...f.claim(),flags:{pvp:true}});f.send();assert.equal(f.acks.at(-1).safe,false);
 f.setClaim(undefined);f.send();assert.equal(f.acks.at(-1).safe,false);
});
test('unavailable claims, stale timestamps, malformed positions and client-source events grant no exemption or execution',()=>{
 const f=fixture();f.setReady(false);f.send();assert.equal(f.acks.length,0);f.setReady(true);
 f.send({}, {sourceType:'Entity',sourceEntity:{id:'op'}});f.send({}, {sourceType:'Server',sourceBlock:{}});
 f.send({departedAt:f.packet.departedAt-6000});f.send({departedAt:f.packet.departedAt+100});f.send({location:{...f.packet.location,x:null}});
 assert.equal(f.acks.length,0);assert.equal(f.query.length,0);
});
