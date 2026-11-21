import {world,system,GameMode,ItemStack,EntityDamageCause} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {EconomyEngine} from '../../server-addons/economy/src/core/engine.js';
import {FinancialGateway} from '../../server-addons/economy/src/core/financial_gateway.js';
import {TemplateShop,NETHERITE_TEMPLATE_ITEM} from '../../server-addons/economy/src/core/template_shop.js';
import {WorldStoragePort} from '../../server-addons/economy/src/runtime/storage.js';
import {MinecraftInventory} from '../../server-addons/economy/src/runtime/inventory.js';
import {prepareTemplatePurchase} from '../../server-addons/economy/src/gameplay/template_shop_ui.js';
import {installCivicGuard} from '../../server-addons/economy/src/gameplay/civic_guard.js';
import {saveCivicZone,townAt,civicZones} from '../../server-addons/economy/src/runtime/civic_zones.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {createBankRuntime} from '../../server-addons/economy/src/runtime/bank.js';
const wait=(ticks:number)=>new Promise<void>(resolve=>system.runTimeout(resolve,ticks));
const assert=(value:unknown,message:string)=>{if(!value)throw Error(message);};
system.run(async()=>{
 const receipt:any={probe:'native-civic-bank-template-v1',status:'FAIL',checks:{},errors:[],clientTested:false,fullArenaQualified:false};let player:any;
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('civic_proof',{dimension,from:{x:0,y:64,z:0},to:{x:159,y:120,z:159}});await wait(3);
  dimension.getBlock({x:120,y:79,z:120})!.setType('minecraft:stone');
  player=gameTest.spawnSimulatedPlayer({dimension,x:120,y:80,z:120},'CivicProof',GameMode.Survival);await wait(3);
  player.setDynamicProperty('bedrock_econ:account_id','template_buyer');world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`,'template_buyer');world.setDynamicProperty('bedrock_econ:account_binding:template_buyer',player.id);
  const engine=new EconomyEngine(new WorldStoragePort(),{} as any,new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Native ledger initialize');engine.getOrCreateAccount('template_buyer','CivicProof');engine.commit();
  player.getComponent('minecraft:inventory').container.setItem(0,new ItemStack('minecraft:diamond',20));assert(engine.deposit('template_buyer',20).ok,'Native backed deposit');
  const shop=new TemplateShop(new FinancialGateway(engine)),now=Date.now(),plan=prepareTemplatePurchase(player,()=>true,'native-template-receipt');
  assert(shop.purchase('template_buyer',1,plan,now).phase==='DELIVERED','Native template purchase');
  const inv=player.getComponent('minecraft:inventory').container;
  const template=inv.getItem(0);assert(template?.typeId===NETHERITE_TEMPLATE_ITEM&&template.getLore().includes('§8Bank purchase: native-template-receipt'),'Native template item readback');
  const cold=new EconomyEngine(new WorldStoragePort(),{} as any,new MinecraftInventory(),{storageBackend:'cow'});assert(cold.initialize().ok,'Cold native ledger read');
  let duplicateWrites=0;new TemplateShop(new FinancialGateway(cold)).purchase('template_buyer',1,{...plan,deliver:()=>{duplicateWrites++;return 'DELIVERED';}},now+1);
  assert(duplicateWrites===0&&cold.getAccount('template_buyer')!.coins===100&&cold.getDiagnostics().invariantHolds,'Cold purchase no replay/accounting');receipt.checks.nativeTemplateAndColdReplay=true;
  installCivicGuard(()=>false);
  saveCivicZone({id:'civic:town',kind:'town',name:'Central Town',dimension:'minecraft:overworld',min:{x:112,y:-64,z:112},max:{x:140,y:319,z:140},fixtures:[]});
  await wait(12);assert(townAt('minecraft:overworld',player.location),'Actual claim acknowledgement activates manual town');
  const cow=dimension.spawnEntity('minecraft:cow',{x:121,y:80,z:120}),villager=dimension.spawnEntity('minecraft:villager_v2',{x:122,y:80,z:120});
  const zombie=dimension.spawnEntity('minecraft:zombie',{x:125,y:80,z:120});await wait(3);assert(!zombie.isValid&&cow.isValid&&villager.isValid,'Hostile removed, passives preserved');
  const invader=dimension.spawnEntity('minecraft:zombie',{x:150,y:80,z:120});invader.teleport({x:128,y:80,z:120});await wait(2);assert(!invader.isValid,'Boundary invader removed');
  const attacker=dimension.spawnEntity('minecraft:zombie',{x:150,y:80,z:120});const before=player.getComponent('minecraft:health').currentValue;player.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:attacker});await wait(1);assert(player.getComponent('minecraft:health').currentValue===before,'Town native damage suppressed');
  receipt.checks.nativeTownHostileAndPassivePolicy=true;
  const asset=world.structureManager.get(BANK_LAYOUT.name);assert(asset,'Active bank loaded');world.structureManager.place(asset!,dimension,{x:10,y:80,z:10});
  for(const p of BANK_LAYOUT.terminals)assert(dimension.getBlock({x:10+p.x,y:80+p.y,z:10+p.z})?.typeId===p.typeId,'Native wall board placed');
  assert(dimension.getBlock({x:15,y:81,z:31})?.isAir,'Removed bench remains air');
  world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify({cx:26,cz:28,origin:{x:10,y:80,z:10},dimension:'minecraft:overworld',structureHash:BANK_LAYOUT.structureHash,bounds:{min:{x:8,y:74,z:8},max:{x:44,y:113,z:48}}}));
  const bank=createBankRuntime(BANK_LAYOUT);bank.refreshDisplays();bank.refreshDisplays();createBankRuntime(BANK_LAYOUT).refreshDisplays();
  assert(dimension.getEntities({type:'economy:teller',location:{x:26,y:82,z:21},maxDistance:30}).length===5,'Five distinct native teller stations');
  receipt.checks.nativeRemodeledBankBoardsFiveTellers=true;
  const ids=['economy:arena_colosseum','economy:lottery_final','economy:nether_portal_hub'];const sizes=[[43,24,43],[31,10,31],[27,37,25]];
  for(let i=0;i<ids.length;i++){const a=world.structureManager.get(ids[i]);assert(a&&[a.size.x,a.size.y,a.size.z].join()===sizes[i].join(),`Grounded asset ${ids[i]} native size`);}
  world.structureManager.place(ids[0],dimension,{x:60,y:80,z:10});
  assert(dimension.getBlock({x:80,y:80,z:30})?.typeId==='minecraft:dirt','Arena base starts at requested Y');
  world.structureManager.place(ids[1],dimension,{x:60,y:80,z:70});
  assert(dimension.getBlock({x:75,y:80,z:85})?.typeId==='minecraft:chiseled_quartz_block','Gazebo upper floor export begins at requested Y');
  world.structureManager.place(ids[2],dimension,{x:10,y:80,z:70});
  receipt.checks.nativeGroundedAssetsPlaced=true;
  receipt.checks.nativeGroundedAssetsAvailable=true;receipt.zones=civicZones();receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{try{player?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
