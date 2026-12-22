import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BANK_SIGN_REMOVALS,removeBankSigns,removeNetherHubSign,removeSign} from '../../src/runtime/structure_signs.js';

function block(typeId:string,text='',back=''){
 const state={typeId,text,back};
 return {state,block:{get typeId(){return state.typeId;},setType:(t:string)=>{state.typeId=t;},
  getComponent:(id:string)=>id==='minecraft:sign'&&/sign$/.test(state.typeId)?{getText:(side?:string)=>side==='Back'?state.back:state.text}:undefined} as any};
}

test('a leftover sign is removed, and the next run sees air',()=>{
 const s=block('minecraft:wall_sign','\nATM\n\n\n');
 assert.equal(removeSign(s.block,[['ATM']]),'removed');assert.equal(s.state.typeId,'minecraft:air');
 assert.equal(removeSign(s.block,[['ATM']]),'already');
});

test('screen tiles, other blocks and rewritten signs are never removed',()=>{
 const tile=block('economy:job_board');assert.equal(removeSign(tile.block,[['ATM']]),'skipped');assert.equal(tile.state.typeId,'economy:job_board');
 const mine=block('minecraft:wall_sign','\nMy Shop\n\n\n');assert.equal(removeSign(mine.block,[['ATM']]),'skipped');assert.equal(mine.state.typeId,'minecraft:wall_sign');
 assert.equal(removeSign(undefined,[['ATM']]),'skipped');
});

test('bank removals cover the ATM, Tickets and CEO signs and keep everything else',()=>{
 const origin={x:100,y:60,z:-40};
 const cells=new Map<string,ReturnType<typeof block>>([
  ['4,3,15',block('economy:job_board')],          // screen installed: kept
  ['7,3,15',block('minecraft:wall_sign','\nTickets\n\n\n')],
  ['9,3,11',block('minecraft:wall_sign','\nATM&Tickets\nmachine\n\n')],
  ['12,3,28',block('minecraft:air')],             // already cleaned by facade upgrade
  ['22,3,28',block('minecraft:wall_sign','\nATM\n\n\n')],
  ['16,15,15',block('minecraft:wall_sign','\nCEO\nMr. steve2443\n\n')],
  ['11,4,15',block('minecraft:wall_sign','\nTeller\n1\n\n')],   // not on the list
 ]);
 const dim={getBlock:(p:any)=>cells.get(`${p.x-origin.x},${p.y-origin.y},${p.z-origin.z}`)?.block};
 assert.deepEqual(removeBankSigns(dim as any,origin),{removed:4,already:1,skipped:1});
 assert.equal(cells.get('4,3,15')!.state.typeId,'economy:job_board');
 assert.equal(cells.get('11,4,15')!.state.typeId,'minecraft:wall_sign','Teller signs stay');
 assert.ok(!BANK_SIGN_REMOVALS.some(r=>r.x===11&&r.y===4));
 assert.deepEqual(removeBankSigns(dim as any,origin),{removed:0,already:5,skipped:1});
});

test('the Nether hub sign is removed only when it is the zone\'s single shipped sign',()=>{
 const zone={min:{x:0,y:0,z:0},max:{x:26,y:36,z:24}};
 const world=(entries:Array<[string,ReturnType<typeof block>]>)=>({
  getBlocks:(_v:unknown,_f:unknown,allowUnloaded:boolean)=>{assert.equal(allowUnloaded,false,'never accept a partial scan');return {getBlockLocationIterator:()=>entries.filter(([,b])=>b.state.typeId==='minecraft:wall_sign').map(([k])=>{const [x,y,z]=k.split(',').map(Number);return {x,y,z};})[Symbol.iterator]()};},
  getBlock:(p:any)=>new Map(entries).get(`${p.x},${p.y},${p.z}`)?.block});
 const blank=block('minecraft:wall_sign','\n\n\n\n');
 assert.equal(removeNetherHubSign(world([['19,4,4',blank]]) as any,zone),'removed');
 assert.equal(removeNetherHubSign(world([['19,4,4',blank]]) as any,zone),'already');
 const two=world([['1,1,1',block('minecraft:wall_sign')],['2,2,2',block('minecraft:wall_sign')]]);
 assert.equal(removeNetherHubSign(two as any,zone),'skipped','two signs: ambiguous, do nothing');
 const written=block('minecraft:wall_sign','\nWelcome\n\n\n');
 assert.equal(removeNetherHubSign(world([['19,4,4',written]]) as any,zone),'skipped');
 assert.equal(written.state.typeId,'minecraft:wall_sign');
});

test('a sign with writing on its back is kept even if the front matches',()=>{
 const s=block('minecraft:wall_sign','\nATM\n\n\n','\nMeet here at 8\n\n\n');
 assert.equal(removeSign(s.block,[['ATM']]),'skipped');assert.equal(s.state.typeId,'minecraft:wall_sign');
});

test('a partial scan of the hub throws instead of reporting "no sign", so it is retried',()=>{
 const unloaded={getBlocks:()=>{throw new Error('UnloadedChunksError');},getBlock:()=>undefined};
 assert.throws(()=>removeNetherHubSign(unloaded as any,{min:{x:0,y:0,z:0},max:{x:1,y:1,z:1}}));
});
