import test from 'node:test';
import assert from 'node:assert/strict';
import {claimCombatDenied,combatPlayer} from '../vendor/landclaim/scripts/combat-policy.js';
const player=(x,dimension='minecraft:overworld')=>({typeId:'minecraft:player',location:{x,y:70,z:0},dimension:{id:dimension}});
const claimAt=(location,dimension)=>location.x<10&&['minecraft:overworld','minecraft:nether','minecraft:the_end'].includes(dimension)?{flags:{pvp:false}}:undefined;
test('private claim PvP protection is bilateral in all three dimensions, independent of accepted bounty status',()=>{
  for(const dimension of ['minecraft:overworld','minecraft:nether','minecraft:the_end']){
    const inside=player(0,dimension),outside=player(20,dimension);
    assert.equal(claimCombatDenied(outside,{damagingEntity:inside,cause:'entityAttack'},true,claimAt),true);
    assert.equal(claimCombatDenied(inside,{damagingEntity:outside,cause:'entityAttack'},true,claimAt),true);
    assert.equal(claimCombatDenied(outside,{damagingEntity:player(30,dimension),cause:'entityAttack'},true,claimAt),false);
  }
});
test('projectile owner location is checked and unrelated native nonplayer damage does not acquire player permissions',()=>{
  const owner=player(0),victim=player(20),projectile={getComponent:()=>({owner})};
  assert.equal(combatPlayer({damagingProjectile:projectile}),owner);
  assert.equal(combatPlayer({damagingEntity:projectile}),owner);
  assert.equal(claimCombatDenied(victim,{damagingProjectile:projectile,cause:'projectile'},true,claimAt),true);
  assert.equal(claimCombatDenied(player(0),{damagingEntity:{typeId:'minecraft:zombie'},cause:'entityAttack'},true,claimAt),false);
});
test('unattributed harmful magic cannot damage a protected claim player, and unavailable claim storage closes PvP everywhere',()=>{
  assert.equal(claimCombatDenied(player(0),{cause:'magic'},true,claimAt),true);
  assert.equal(claimCombatDenied(player(20),{cause:'magic'},true,claimAt),false);
  for(const dimension of ['minecraft:overworld','minecraft:nether','minecraft:the_end'])assert.equal(claimCombatDenied(player(20,dimension),{damagingEntity:player(30,dimension)},false,claimAt),true);
  assert.equal(claimCombatDenied(player(20),{cause:'fall'},false,claimAt),false);
});
