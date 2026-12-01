import {world,system} from '@minecraft/server';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
system.run(async()=>{const receipt={probe:'competitive-production-stack-v1',phase:"release_capture",status:'FAIL',checks:{},errors:[],clientTested:false,productionPacks:18,qualificationOverrides:false};
try{await wait(50);const dimension=world.getDimension('minecraft:overworld');if(dimension.runCommand('economy:bank').successCount<1)throw Error('Compiled production bank command unavailable');receipt.checks.productionCommands=true;
for(const id of ['economy:bank_empty','economy:arena_colosseum','economy:lottery_final','mystructure:nether_portal_hub'])if(!world.structureManager.get(id))throw Error('Compiled production asset missing: '+id);receipt.checks.productionAssets=true;
if(typeof world.beforeEvents.entityHurt?.subscribe!=='function'||typeof world.afterEvents.entityDie?.subscribe!=='function')throw Error('Native combat events unavailable');receipt.checks.nativeCombatEvents=true;
const boots=Number(world.getDynamicProperty('qualification:production_stack_boots')??0)+1;if(boots!==1)throw Error('Wrong stopped-world boot checkpoint');world.setDynamicProperty('qualification:production_stack_boots',boots);receipt.boots=boots;receipt.status='PASS';
}catch(error){receipt.errors.push(String(error));}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));});
