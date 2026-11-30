import { hudClientPrelude } from './helpers/hud_client_inline.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function fixture() {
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
  const sandbox=vm.createContext({world,system:{runInterval(){}},ALL_DATA:{claims,globalSettings:{}},isStorageReady:()=>true,saveAllData:()=>true,observeClaimWrites:()=>{},getClaimAt:()=>claims[0],console});
  const code=readFileSync(new URL('../vendor/landclaim/scripts/team-bases.js',import.meta.url),'utf8').replace(/^import .*;\r?$/gm,'').replace(/^export /gm,'');
  const api=vm.runInContext(code+'\ninstallTeamBases(); ({baseScope,mayUseBase,ownsBase,baseOwnerLabel,quotaClaims})',sandbox);
  const access=scoreboard.addObjective('ec_base_access'),epoch=scoreboard.getObjective('lc_base_plots').getScore('!epoch');
  access.setScore('!ready',epoch);
  return {api,access,epoch,scoreboard,claim:claims[0],subscribe};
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
