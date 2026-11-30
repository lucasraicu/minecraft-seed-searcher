import {world,system,GameMode,PlayerPermissionLevel,ItemStack} from '@minecraft/server';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {FinancialGateway} from '../../server-addons/economy/src/core/financial_gateway.js';
import {TeamService} from '../../server-addons/economy/src/core/teams.js';
import {teamBaseBridge} from '../../server-addons/economy/src/runtime/team_base_bridge.js';
import {LotteryServices} from '../../server-addons/economy/src/core/lottery_services.js';
import {WeeklyCompetition} from '../../server-addons/economy/src/core/weekly_competition.js';
import {getVerifiedWealthRanking} from '../../server-addons/economy/src/gameplay/verified_wealth_snapshot.js';
import {reconcileGazeboHost,gazeboHostAnchor} from '../../server-addons/economy/src/runtime/gazebo_host.js';
import {wait,assert} from '../competitive-survival-2026-10-28/native_support.js';
declare const RESTORING:boolean;
const stateKey='qualification:multiplayer_readiness';
let sequence=0;
const replies=new Map<number,any>();
system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id==='qualification:p2p_land_ack'&&event.sourceType==='Server'&&!event.sourceEntity&&!event.sourceBlock){
    const answer=JSON.parse(event.message);replies.set(answer.serial,answer);
  }
});
async function land(player:string,slot:number,create=false,expectedTeam=0){
  const serial=++sequence;
  system.sendScriptEvent('qualification:p2p_land',JSON.stringify({serial,player,slot,create,expectedTeam}));
  for(let tick=0;tick<45;tick++){
    await wait(1);
    const answer=replies.get(serial);if(!answer)continue;
    replies.delete(serial);assert(!answer.error,answer.error);return answer;
  }
  throw Error('Missing Land Claim response');
}
system.run(async()=>{
  const result={probe:'multiplayer-readiness',status:'FAIL',checks:{} as Record<string,unknown>,errors:[] as string[]};
  const players:any[]=[];
  try{
    const dim=world.getDimension('minecraft:overworld');
    await world.tickingAreaManager.createTickingArea('p2p_people_'+Number(RESTORING),{dimension:dim,from:{x:0,y:75,z:0},to:{x:79,y:115,z:111}});
    await wait(8);configureBankLayout(BANK_LAYOUT);
    const platform=createPlatform(),engine=platform.engine,gateway=new FinancialGateway(engine);
    const bridge=teamBaseBridge(platform,gateway),teams=new TeamService(gateway,()=>true,bridge);
    const lottery=new LotteryServices(gateway),weekly=new WeeklyCompetition(gateway);
    assert(engine.getBankCommission()?.commissioned&&!platform.bank.isMaintenance(),'The surveyed bank is not open');
    const host=reconcileGazeboHost();assert(host&&gazeboHostAnchor(host),'The gazebo NPC is unavailable');
    result.checks.gazeboPrompt=host!.nameTag;
    if(RESTORING){
      const saved=JSON.parse(String(world.getDynamicProperty(stateKey)));
      bridge.publish();
      assert(teams.member(saved.a).teamId===saved.team&&!teams.member(saved.b).teamId,'Roster was not restored');
      assert(engine.getAccount(saved.a)?.coins===saved.balanceA&&engine.getAccount(saved.b)?.coins===saved.balanceB,'Balances changed on restart');
      const scores=weekly.killStandings(saved.week);
      assert(scores.players.get(saved.a)?.allTime===1&&scores.teams.get(saved.team)?.allTime===1,'Restart lost or repeated kill credit');
      assert(lottery.daily(saved.now).tickets.some(t=>t.accountId===saved.a&&t.tickets===1),'Lottery entry lost');
      assert(bridge.plots().length===saved.plots,'Protected land lost on restart');
      result.checks.restored={balances:true,team:true,kills:true,lottery:true,bases:true};
    }else{
      const names=['SurveyA','SurveyB','SurveyC'];
      for(let tick=0;tick<520&&names.some(name=>!world.getAllPlayers().some(p=>p.name===name));tick++)await wait(1);
      for(const name of names){
        const player=world.getAllPlayers().find(p=>p.name===name);
        assert(player&&player.playerPermissionLevel===PlayerPermissionLevel.Member,'Missing regular network player '+name);
        players.push(player);
      }
      result.checks.memberSessions=players.map(p=>({name:p.name,level:p.playerPermissionLevel}));
      assert(players.every(p=>!p.hasTag('Admin')&&!p.hasTag('admin')),'Fixture player has administrative land tags');
      const [a,b,c]=players.map(p=>platform.account(p));
      bridge.publish();
      const first=await land('SurveyA',0,true),other=await land('SurveyB',1,true);
      assert(first.created&&other.created&&!(await land('SurveyA',2,true)).created,'Solo one-base cap failed');
      const now=Date.UTC(2026,10,30,18),seq=(actor:string)=>gateway.nextSequence('teams:'+actor);
      const {teamId}=teams.create(a,'Survey Team','SUR',seq(a),now,[first.baseId]);
      teams.invite(a,b,seq(a),now);teams.join(b,teamId,seq(b),now,[other.baseId]);
      for(const owner of ['SurveyA','SurveyB'])for(const slot of [0,1]){
        const r=await land(owner,slot);assert(r.uses&&r.label==='Survey Team','Teammate cannot use an adopted base');
      }
      const number=Number(teamId.slice(5));
      assert(!(await land('SurveyB',2,true,number)).created&&!(await land('SurveyC',0)).uses,'Team base cap or outsider access failed');
      result.checks.sharedBases={count:2,soloCap:1,outsiderDenied:true};
      // The ordinary network clients receive a tap instruction after teleportation.
      const target={x:34,y:82,z:98},approach={x:34.5,y:82,z:99.5};
      dim.getBlock({x:34,y:81,z:99})!.setType('minecraft:stone');
      dim.getBlock({x:34,y:82,z:99})!.setType('minecraft:air');
      dim.getBlock({x:34,y:83,z:99})!.setType('minecraft:air');
      dim.getBlock({...target,y:83})!.setType('minecraft:air');
      dim.getBlock(target)!.setType('minecraft:chest');
      const opened:string[]=[],interacted:string[]=[];
      const same=(p:any)=>p.x===target.x&&p.y===target.y&&p.z===target.z;
      world.afterEvents.blockContainerOpened.subscribe(ev=>{
        if(same(ev.block.location)&&ev.openSource?.entity)opened.push(ev.openSource.entity.id);
      });
      world.afterEvents.playerInteractWithBlock.subscribe(ev=>{
        if(same(ev.block.location))interacted.push(ev.player.id);
      });
      const attempts:string[]=[];
      world.beforeEvents.playerInteractWithBlock.subscribe(ev=>{
        if(same(ev.block.location))attempts.push(ev.player.id);
      });
      const touch=async(player:any)=>{
        player.teleport(approach,{dimension:dim,facingLocation:target});await wait(6);
        player.sendMessage('P2P_CHEST');
        for(let i=0;i<60&&!attempts.includes(player.id);i++)await wait(1);
        await wait(5);
      };
      await touch(players[2]);await touch(players[1]);
      result.checks.chestEvents={attempts,opened,interacted};
      assert(attempts.includes(players[2].id)&&attempts.includes(players[1].id),'Client taps did not reach the Bedrock interaction event');
      assert(!opened.includes(players[2].id),'Outsider opened a protected chest');
      assert(opened.includes(players[1].id),'Teammate could not open the same chest');
      result.checks.physicalChest={outsiderDenied:true,teammateAllowed:true};
      players[1].teleport({x:16,y:82,z:18},{dimension:dim});await wait(12);
      const inv=players[0].getComponent('minecraft:inventory').container;inv.setItem(0,new ItemStack('minecraft:diamond',12));
      const deposit=engine.deposit(a,12);assert(deposit.ok,'Native bank deposit failed');
      const payment=engine.transferCoins(a,b,25,String((engine.getAccount(a)?.lastTransferSequence??0)+1));
      assert(payment.ok,'Player transfer failed: '+JSON.stringify(payment));
      const bought=lottery.buyDaily(a,1,gateway.nextSequence('daily:'+a),now);
      lottery.buyDaily(b,1,gateway.nextSequence('daily:'+b),now);
      assert(bought.cost===5&&lottery.daily(now).tickets.length===2,'Daily entries missing');
      const launch=weekly.activate(a,now-14*86400000,()=>{});assert(launch.firstWeekStartAt<now,'Competition fixture clock');
      const credit=gateway.transact({issuer:'readiness_death',sequence:1,body:{a,c},now},draft=>weekly.captureCredit(draft,{killer:a,victim:c,lifeSequence:1,now,wilderness:true,serverVerified:true}));
      assert(credit.teamPoint&&credit.weekKey,'Wilderness credit missing');
      const wealth=getVerifiedWealthRanking(platform);assert(wealth.status==='healthy'&&wealth.entries.some(e=>e.accountId===b&&e.totalWealth===20),'Verified player wealth mismatch');
      teams.kick(a,b,teams.team(teamId)!.revision,seq(a),now);
      assert(!(await land('SurveyB',1)).uses&&(await land('SurveyA',1)).uses,'Departed member retained access or removed team land');
      assert((await land('SurveyB',2,true)).created,'Departed solo player could not claim one new base');
      const scores=weekly.killStandings(credit.weekKey);
      assert(scores.players.get(a)?.weekly===1&&scores.teams.get(teamId)?.allTime===1,'Player or team score missing');
      result.checks.moneyAndScores={transfer:25,buyers:2,personalKills:1,teamKills:1};
      world.setDynamicProperty(stateKey,JSON.stringify({a,b,team:teamId,now,week:credit.weekKey,balanceA:engine.getAccount(a)!.coins,balanceB:engine.getAccount(b)!.coins,plots:bridge.plots().length}));
    }
    assert(engine.getDiagnostics().invariantHolds,'Bank backing differs from its obligations');
    result.status='PASS';
  }catch(error){result.errors.push(String(error));}
  finally{console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(result));}
});
