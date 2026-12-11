import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,MockPlayer} from './mock_minecraft.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {graceKey} from '../../src/core/team_bases.js';
import {teamBaseBridge} from '../../src/runtime/team_base_bridge.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from '../core/mock_ports.js';

class Objective {
  scores=new Map<string,number>();
  getScore(key:string){if(!this.scores.has(key))throw Error('Failed to resolve identity');return this.scores.get(key);}
  setScore(key:string,value:number){this.scores.set(key,value);}
  getScores(){return [...this.scores].map(([displayName,score])=>({participant:{displayName},score}));}
  removeParticipant(p:{displayName:string}){return this.scores.delete(p.displayName);}
}

test('a solo owner in team grace is reminded once per day band and again in the final hour',()=>{
  const storage=new MockStoragePort(),engine=new EconomyEngine(storage,new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});
  assert.equal(engine.initialize().ok,true);engine.getOrCreateAccount('a','A');engine.commit();
  const gateway=new FinancialGateway(engine),start=Date.UTC(2026,11,2,12),until=start+3*3_600_000;
  gateway.transact({issuer:'test_grace',sequence:1,body:{},now:start},draft=>{draft.state(graceKey(5),{serial:5,account:'a',owner:'A',teamId:'team_1',until});return {};});
  const objectives=new Map<string,Objective>([['lc_base_plots',new Objective()]]);objectives.get('lc_base_plots')!.setScore('!epoch',1);
  const player=new MockPlayer('native_a','A'),w=world as any,originalNow=Date.now;
  const saved={scoreboard:w.scoreboard,players:w.getAllPlayers,interval:system.runInterval};
  let refresh:()=>void=()=>{};
  try{
    w.scoreboard={getObjective:(id:string)=>objectives.get(id),addObjective:(id:string)=>{const o=new Objective();objectives.set(id,o);return o;}};
    w.getAllPlayers=()=>[player];world.setDynamicProperty('bedrock_econ:account_binding:a','native_a');
    system.runInterval=((fn:()=>void)=>{refresh=fn;return 1;}) as any;
    let now=start;Date.now=()=>now;
    teamBaseBridge({engine} as any,gateway).start();
    refresh();refresh();
    assert.equal(objectives.get('ec_base_access')!.scores.get('grace|5'),1);
    assert.deepEqual(player.messagesSent.filter(m=>m.includes('unclaimed')),['Your solo base will be unclaimed in 3 hours. Move your valuables or reclaim it in Teams.']);
    now=until-30*60_000;refresh();refresh();
    assert.deepEqual(player.messagesSent.filter(m=>m.includes('unclaimed')).slice(1),['Your solo base will be unclaimed in 30 minutes. Move your valuables or reclaim it in Teams.']);
  }finally{
    Date.now=originalNow;w.scoreboard=saved.scoreboard;w.getAllPlayers=saved.players;system.runInterval=saved.interval;
    world.setDynamicProperty('bedrock_econ:account_binding:a',undefined);
  }
});
