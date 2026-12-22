import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPlayerAttackAllowed,validHunterAttribution,type PvPPolicyInput } from '../../src/core/pvp_policy.js';
const input: PvPPolicyInput={attacker:'alice',target:'bob',sameDimension:true,attackerProtected:false,targetProtected:false,
  targetWanted:false,acceptedHunt:false,gracePeriod:false,now:1000,sameActiveArena:false,arenaOpponent:false,attackerInArena:false,targetInArena:false};
test('ordinary PvP is denied; wanted targets are attackable and wanted status is not permission to start unrelated fights',()=>{
  assert.equal(isPlayerAttackAllowed(input),false);
  assert.equal(isPlayerAttackAllowed({...input,targetWanted:true,acceptedHunt:true}),true);
  assert.equal(isPlayerAttackAllowed({...input,attacker:'bob',target:'charlie'}),false);
});
test('retaliation is specific to the hunter and expires at the exact ten-second boundary',()=>{
  assert.equal(isPlayerAttackAllowed({...input,retaliationExpires:11000,now:10999}),true);
  assert.equal(isPlayerAttackAllowed({...input,retaliationExpires:11000,now:11000}),false);
});
test('protected/cross-dimension and outsider/teammate arena attacks are denied regardless of bounty or retaliation',()=>{
  assert.equal(isPlayerAttackAllowed({...input,targetWanted:true,acceptedHunt:true,targetProtected:true}),false);
  assert.equal(isPlayerAttackAllowed({...input,targetWanted:true,acceptedHunt:true,sameDimension:false}),false);
  assert.equal(isPlayerAttackAllowed({...input,targetWanted:true,acceptedHunt:true,targetInArena:true}),false);
  assert.equal(isPlayerAttackAllowed({...input,attackerInArena:true,targetInArena:true,sameActiveArena:true,arenaOpponent:true}),true);
  assert.equal(isPlayerAttackAllowed({...input,attackerInArena:true,targetInArena:true,sameActiveArena:true,arenaOpponent:false}),false);
});
test('fall/lava attribution credits only the still-valid hunter in the original dimension',()=>{
  const tag={hunter:'alice',expires:11000,dimension:'minecraft:overworld'};
  assert.equal(validHunterAttribution(tag,10999,'minecraft:overworld'),'alice');
  assert.equal(validHunterAttribution(tag,11000,'minecraft:overworld'),undefined);
  assert.equal(validHunterAttribution(tag,1000,'minecraft:nether'),undefined);
});

test('an unaccepted bounty and overnight grace cannot authorize wilderness PvP',()=>{
  assert.equal(isPlayerAttackAllowed({...input,targetWanted:true}),false);
  assert.equal(isPlayerAttackAllowed({...input,targetWanted:true,acceptedHunt:true,gracePeriod:true}),false);
});

test('competitive wilderness permits ordinary fights before22:00, independently of hunting pause, bounties or retaliation',()=>{
  const current={...input,competitive:true,wildernessPeace:false};
  assert.equal(isPlayerAttackAllowed(current),true);
  assert.equal(isPlayerAttackAllowed({...current,gracePeriod:true}),true,'The hunt pause does not impose early wilderness peace');
  assert.equal(isPlayerAttackAllowed({...current,wildernessPeace:true,targetWanted:true,acceptedHunt:true}),false);
  assert.equal(isPlayerAttackAllowed({...current,wildernessPeace:undefined}),false,'Unknown peace classification fails closed');
});
test('competitive claim safety is bilateral; teams and actual respawn shields protect wilderness targets',()=>{
  const current={...input,competitive:true,wildernessPeace:false,targetWanted:true,acceptedHunt:true,retaliationExpires:9999};
  for(const patch of [{attackerProtected:true},{targetProtected:true},{sameSocialTeam:true},{targetRespawnShielded:true},{sameDimension:false}]){
    assert.equal(isPlayerAttackAllowed({...current,...patch}),false);
  }
  assert.equal(isPlayerAttackAllowed({...current,attackerInArena:true,targetInArena:true,sameActiveArena:true,arenaOpponent:true,sameSocialTeam:true,targetRespawnShielded:true,wildernessPeace:true}),true,'Admitted opposing arena sides override friendship, wilderness peace and wilderness shields');
  assert.equal(isPlayerAttackAllowed({...current,targetInArena:true,arenaOpponent:true}),false,'Spectators gain no direct damage permission');
});
