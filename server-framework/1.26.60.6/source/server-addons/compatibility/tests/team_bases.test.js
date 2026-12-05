import { hudClientPrelude } from './helpers/hud_client_inline.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function fixture(saving=()=>true) {
  const objectives=new Map(), subscribe={};
  const scoreboard={
    getObjective:id=>objectives.get(id),
    addObjective(id){
      const values=new Map(),board={
        getScore(key){if(!values.has(key))throw Error("Failed to resolve identity for '"+key+"'");return values.get(key);},
        setScore:(key,value)=>values.set(key,value),
        removeParticipant:p=>values.delete(typeof p==='string'?p:p.displayName),
        getScores:()=>[...values].map(([displayName,score])=>({participant:{displayName},score})),
        getParticipants:()=>[...values.keys()].map(displayName=>({displayName}))
      };objectives.set(id,board);return board;
    }
  };
  const world={scoreboard,afterEvents:Object.fromEntries(['blockContainerOpened','blockContainerClosed','playerLeave'].map(name=>[name,{subscribe:callback=>{subscribe[name]=callback;}}]))};
  const claims=[{owner:'old-name',members:['Trusted'],banned:[]}];
  const sandbox=vm.createContext({world,system:{runInterval(){},afterEvents:{scriptEventReceive:{subscribe:fn=>{subscribe.wall=fn;}}},sendScriptEvent:(id,data)=>{subscribe.reply={id,...JSON.parse(data)};}},ALL_DATA:{claims,globalSettings:{}},isStorageReady:()=>true,saveAllData:saving,observeClaimWrites:()=>{},getClaimAt:()=>claims[0],console});
  const code=readFileSync(new URL('../vendor/landclaim/scripts/team-bases.js',import.meta.url),'utf8').replace(/^import .*;\r?$/gm,'').replace(/^export /gm,'');
  const api=vm.runInContext(code+'\ninstallTeamBases(); ({baseScope,mayUseBase,ownsBase,baseOwnerLabel,quotaClaims,reconcileTeamLand,safeBaseDeparture,installMapBaseDirectory})',sandbox);
  const access=scoreboard.addObjective('ec_base_access'),epoch=scoreboard.getObjective('lc_base_plots').getScore('!epoch');
  access.setScore('!ready',epoch);
  return {world,api,access,epoch,scoreboard,claim:claims[0],claims,subscribe};
}
test('legacy claims keep access until adoption, team members share both bases, departures and missing epochs remove access',()=>{
  const {api,claim,access,epoch}=fixture();
  const old={id:'11',name:'old-name'},trusted={id:'22',name:'Trusted'},newcomer={id:'33',name:'New'};
  for(const p of [old,trusted,newcomer])access.setScore('p|'+p.id,0);
  assert.equal(api.mayUseBase(old,claim),true);assert.equal(api.mayUseBase(trusted,claim),true);
  assert.equal(api.baseScope(old).limit,1);
  access.setScore('p|11',19);access.setScore('n|1|North Bank',1);access.setScore('b|'+claim.baseId,1);
  assert.equal(api.baseScope(old).limit,2);assert.equal(api.baseOwnerLabel(claim),'North Bank');
  assert.equal(api.mayUseBase(trusted,claim),false);
  access.setScore('p|33',20);assert.equal(api.mayUseBase(newcomer,claim),true);
  access.setScore('p|11',0);assert.equal(api.mayUseBase(old,claim),false);
  access.setScore('!ready',epoch-1);assert.equal(api.mayUseBase(newcomer,claim),false);
  access.setScore('!ready',epoch);assert.equal(api.mayUseBase(newcomer,claim),true);
});
test('opening and closing a protected chest controls the membership guard and disconnect clears it',()=>{
  const {subscribe,scoreboard}=fixture(),actor={id:'11',typeId:'minecraft:player'},block={location:{},dimension:{id:'minecraft:overworld'}};
  const open=()=>subscribe.blockContainerOpened({block,openSource:{entity:actor}}),opened=scoreboard.getObjective('lc_open_base');
  open();assert.equal(opened.getScore('p|11'),1);subscribe.blockContainerClosed({block,closeSource:{entity:actor}});
  assert.deepEqual(opened.getScores(),[]);open();subscribe.playerLeave({playerId:'11'});subscribe.playerLeave({playerId:'11'});assert.deepEqual(opened.getScores(),[]);
});

test('member-level block and chest events use current team membership at both bases',()=>{
  const {api,claim,access}=fixture();
  const before={},after={};
  const signals=(target,names)=>Object.fromEntries(names.map(name=>[name,{subscribe(handler){target[name]=handler;}}]));
  const world={
    beforeEvents:signals(before,['playerBreakBlock','playerPlaceBlock','playerInteractWithBlock','explosion','entityHurt','itemUse']),
    afterEvents:signals(after,['playerBreakBlock','playerPlaceBlock']),
  };
  const second={...claim,baseId:claim.baseId+1};
  const dimension={id:'minecraft:overworld'};
  const player={id:'22',name:'Teammate',playerPermissionLevel:1,dimension};
  const sandbox=vm.createContext({...api,world,system:{run(){},runInterval(){}},PlayerPermissionLevel:{Operator:2},
    ALL_DATA:{globalSettings:{}},isStorageReady:()=>true,getClaimAt:p=>p.x===10?claim:second,
    isAdmin:()=>false,isBankClaim:()=>false,isAuthorizedBankRenovation:()=>false,
    DEFAULT_CLAIM_TOOL:'minecraft:stick',INSPECTOR_TOOL:'minecraft:compass'});
  const code=readFileSync(new URL('../vendor/landclaim/scripts/protection-manager.js',import.meta.url),'utf8').replace(/^import .*;\r?$/gm,'').replace(/^export /gm,'');
  vm.runInContext(hudClientPrelude()+code+'\ninitializeProtection();',sandbox);
  access.setScore('b|'+claim.baseId,1);access.setScore('b|'+second.baseId,1);
  for(const [rosterScore,denied] of [[0,true],[20,false],[0,true]]){
    access.setScore('p|22',rosterScore);
    for(const x of [10,30])for(const action of ['playerBreakBlock','playerPlaceBlock','playerInteractWithBlock']){
      const event={player,block:{dimension,location:{x,y:64,z:5},typeId:'minecraft:chest'},face:'Up',cancel:false};
      before[action](event);assert.equal(event.cancel,denied,action+' at '+x+' with roster '+rosterScore);
    }
  }
});

test('expired grace releases only the exact solo house after a verified save; a failed save keeps its protection',()=>{
 let commit=false;
 const {api,claims,claim,access}=fixture(verify=>verify===true?commit:true);
 access.setScore('expire|'+claim.baseId+'|name:other',1);
 api.reconcileTeamLand();assert.equal(claims.length,1);
 access.setScore('expire|'+claim.baseId+'|name:old-name',1);
 api.reconcileTeamLand();assert.equal(claims[0],claim);
 commit=true;api.reconcileTeamLand();assert.equal(claims.length,0);
});
test('a reclaimed public house starts private once and managers can publish it later',()=>{
 const {api,claim,access}=fixture();
 claim.isPublished=true;
 access.setScore('reclaim|'+claim.baseId,2);access.setScore('b|'+claim.baseId,2);
 api.reconcileTeamLand();assert.equal(claim.baseTeam,2);assert.equal(claim.isPublished,false);
 claim.isPublished=true;api.reconcileTeamLand();assert.equal(claim.isPublished,true);
});

test('name-owned claim migration requires a matching online binding and refuses conflicting native ownership',()=>{
 const {world,api,claim,claims,access}=fixture();
 world.getAllPlayers=()=>[{name:'old-name',id:'p1'}];
 api.reconcileTeamLand();assert.equal(claim.basePlayerId,undefined);
 access.setScore('legacy|old-name|p1',1);
 claims.push({owner:'old-name',basePlayerId:'p2',baseId:100});
 api.reconcileTeamLand();assert.equal(claim.basePlayerId,undefined);
 claims.pop();api.reconcileTeamLand();assert.equal(claim.basePlayerId,'p1');
 access.setScore('p|p1',0);
 assert.equal(api.ownsBase({name:'changed',id:'p1'},claim),true);
});

test('a cold permission projection holds the departure; a migrated solo house follows its owner ID through a rename',()=>{
 const {api,claim,access,epoch}=fixture();
 claim.basePlayerId='p1';
 assert.equal(api.safeBaseDeparture(claim,{playerName:'Renamed',nativePlayerId:'p1'}),true);
 assert.equal(api.safeBaseDeparture(claim,{playerName:'old-name',nativePlayerId:'p2'}),false);
 assert.throws(()=>api.safeBaseDeparture(claim,{playerName:'old-name'}),/Stable departure identity/);
 access.setScore('!ready',epoch-1);
 assert.throws(()=>api.safeBaseDeparture(claim,{playerName:'Renamed',nativePlayerId:'p1'}),/loading/);
});
test('wall directory uses one owner or team name per published base and hides reclaimed or withdrawn bases',()=>{
 const {world,api,access,claims,claim,subscribe}=fixture();
 world.getAllPlayers=()=>[{id:'original',name:'New solo name'}];
 Object.assign(claim,{basePlayerId:'original',isPublished:true,min:{x:-6,z:0},max:{x:5,z:5}});
 claims.push({...claim,baseId:2,baseTeam:7},{...claim,baseId:3,baseTeam:7},{...claim,baseId:4,isPublished:false});
 access.setScore('n|7|Blue',7);api.installMapBaseDirectory();
 const ask=()=>subscribe.wall({id:'economy:map_wall_bases',message:'wall_2_1',sourceType:'Server'});
 ask();assert.deepEqual(subscribe.reply.rows.map(r=>r.name),['New solo name','Blue','Blue']);
 assert.deepEqual(subscribe.reply.rows.map(r=>r.id),[claim.baseId,2,3]);
 assert.equal(subscribe.reply.rows[0].x,0);
 access.setScore('reclaim|'+claim.baseId,7);claims[1].isPublished=false;
 ask();assert.deepEqual(subscribe.reply.rows.map(r=>r.id),[3]);
});
test('an online renamed owner refreshes only the label of an ID-owned solo base; a failed save restores it',()=>{
 let commit=false;
 const {world,api,claim,claims,access,subscribe}=fixture(verify=>verify===true?commit:true);
 Object.assign(claim,{basePlayerId:'p1',isPublished:true,min:{x:0,z:0},max:{x:3,z:3}});
 claims.push({owner:'Team #4',baseId:claim.baseId+1,baseTeam:4,isPublished:true,min:{x:0,z:0},max:{x:1,z:1}});
 world.getAllPlayers=()=>[{id:'p1',name:'Renamed'}];
 api.reconcileTeamLand();assert.equal(claim.owner,'old-name','Unsaved rename is rolled back');
 commit=true;api.reconcileTeamLand();assert.equal(claim.owner,'Renamed');assert.equal(claims[1].owner,'Team #4');
 world.getAllPlayers=()=>[];access.setScore('n|4|Blue',4);api.installMapBaseDirectory();
 subscribe.wall({id:'economy:map_wall_bases',message:'wall_0_0',sourceType:'Server'});
 assert.deepEqual(subscribe.reply.rows.map(r=>r.name),['Renamed','Blue'],'Offline owner keeps the current name');
 access.setScore('p|p1',0);
 assert.equal(api.ownsBase({id:'p1',name:'Renamed'},claim),true);assert.equal(api.ownsBase({id:'p2',name:'old-name'},claim),false);
});
