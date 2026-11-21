import assert from 'node:assert/strict';
// @ts-ignore shared runner fixture
import {world,Container} from '@minecraft/server';
import {BANK_SETUP_BAYS,BANK_SETUP_TEMPLATE_SHA256} from '../../src/runtime/bank_setup_layout.js';
import {NativeColumnWitness} from '../../src/runtime/player_columns.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {PlayerServices} from '../../src/core/player_services.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from '../core/mock_ports.js';
export function fixture(){
 const origin={x:100,y:70,z:100},dimension='minecraft:overworld';
 const state={origin,dimension,cx:116,cz:118,structureHash:BANK_SETUP_TEMPLATE_SHA256,bounds:{min:{x:98,y:64,z:98},max:{x:134,y:103,z:138}}};
 const dim=world.getDimension(dimension) as any,blocks=new Map<string,any>(),unloaded=new Set<string>();let writes=0,failAt=0;
 const key=(p:any)=>`${p.x},${p.y},${p.z}`;
 function at(p:any):any {
  if(unloaded.has(key(p)))return;
  if(!blocks.has(key(p))){
   const b:any={dimension:dim,location:{...p},typeId:p.y===origin.y+12?'minecraft:stone':'minecraft:air',permutation:{getState:()=>undefined}};
   Object.defineProperty(b,'isAir',{get:()=>b.typeId==='minecraft:air'});Object.defineProperty(b,'isSolid',{get:()=>b.typeId==='minecraft:stone'});
   b.setPermutation=(perm:any)=>{
    writes++;if(writes===failAt)throw Error('INJECTED_BLOCK_FAILURE');b.typeId=perm.type.id;b.permutation=perm;
    if(b.typeId==='minecraft:chest'){
     b.container=new Container(27);
     const facing=perm.getState('facing_direction'),delta=facing<4?[{x:1,z:0},{x:-1,z:0}]:[{x:0,z:1},{x:0,z:-1}];
     for(const d of delta){const n=blocks.get(key({x:p.x+d.x,y:p.y,z:p.z+d.z}));if(n?.typeId==='minecraft:chest'&&n.permutation.getState('facing_direction')===facing){const shared=new Container(54);b.container=shared;n.container=shared;}}
    }
   };
   b.getComponent=(id:string)=>(id==='minecraft:inventory'||id==='inventory')&&b.typeId==='minecraft:chest'?{container:b.container}:undefined;
   blocks.set(key(p),b);
  }
  return blocks.get(key(p));
 }
 dim.getBlock=at;
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});
 assert.equal(engine.initialize().ok,true);const gateway=new FinancialGateway(engine),services=new PlayerServices(gateway,new NativeColumnWitness());
 let authorized=true;
 const port={assertAuthorized:()=>{if(!authorized)throw Error('OP/session/maintenance changed');},
  publishServices:(registry:any)=>services.register(registry,'operator',gateway.nextSequence('columns_register:operator'),1000),
  verifyServices:(registry:any)=>JSON.stringify(registry)===JSON.stringify(services.registry()),progress:(_done:number,_total:number)=>{}};
 const target=BANK_SETUP_BAYS[0].units[0].a,first={x:origin.x+target.x,y:origin.y+target.y,z:origin.z+target.z};
 return {state,dim,at,first,unloaded,port,engine,services,storage,escrow,inventory,get writes(){return writes;},failWrite:(n:number)=>{failAt=n;},revoke:()=>{authorized=false;},authorize:()=>{authorized=true;}};
}
