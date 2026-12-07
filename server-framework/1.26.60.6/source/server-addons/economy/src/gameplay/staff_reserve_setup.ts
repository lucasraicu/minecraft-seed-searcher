import {staffFundingLines} from './treasury_funding_status.js';
import {feeWeek,FEE_SOURCES,readWeeklyFees} from '../core/weekly_fees.js';
import {PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ActionFormData,ModalFormData,MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {financialServices} from './financial_gameplay.js';
import {SessionManager,validateCoordinateText} from './validation.js';
import {inspectStaffReserveSite,prepareStaffReserveChest} from '../runtime/staff_reserve_bank.js';
/** Runs within the existing OP admin session; no broad renovation permission. */
export async function openStaffReserveSetup(player:Player,platform:EconomyPlatform):Promise<void>{
  const state=financialServices(),session=SessionManager.token(player),bank=platform.bank.getState(),bankSnapshot=JSON.stringify(bank);
  const guard=()=>{
    if(!state||state.platform!==platform||!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator||!SessionManager.isCurrent(player,session))throw Error('Operator session changed. Reopen Staff Diamond Reserve.');
    if(!bank||!platform.bank.isMaintenance()||player.dimension.id!==bank.dimension||JSON.stringify(platform.bank.getState())!==bankSnapshot)throw Error('Return to this bank in maintenance mode.');
  };
  try{
    guard();const reserve=state!.staffReserve,config=reserve.config();
    const holds=platform.engine.getLedger().publicHolds;
    const weeks=[...holds.keys()].filter(k=>k.startsWith('weekly:fees:')).map(k=>k.slice(12)).sort().reverse();
    const menu=await new ActionFormData().title('Staff Diamond Reserve').body(
      [config?`Registered chest: ${config.x}, ${config.y}, ${config.z}.`:'No staff chest registered.',
        ...staffFundingLines(state!,Date.now()),
        'Register empty, then stock ordinary diamonds. Refill pauses during maintenance.'].join('\n'))
      .button(config?'Inspect registered chest':'Register empty staff chest').button('Choose another staff point').button('Back').button('Weekly fee totals').show(player);guard();
    if(menu.canceled||menu.selection===undefined||menu.selection===2)return;
    if(menu.selection===3){
      const keys=weeks.length?weeks:[feeWeek(Date.now())];
      const index=new ActionFormData().title('Weekly fee totals').body('Select a Chicago competition week.').button('Close');
      keys.forEach(key=>index.button(key));
      const choice=await index.show(player);guard();
      if(choice.canceled||!choice.selection||!keys[choice.selection-1])return;
      const week=keys[choice.selection-1],tally=readWeeklyFees(holds,week);
      await new ActionFormData().title('Weekly fees · '+week).body(FEE_SOURCES.map(source=>source+' · '+(tally[source]??0)+' coins').join('\n')).button('Close').show(player);
      return;
    }
    if(menu.selection===0&&config){
      const inspected=inspectStaffReserveSite(platform,config);if(!inspected.container)throw Error('Registered staff chest is unavailable.');
      if(inspected.source.sourceId!==config.sourceId)throw Error('The chest at the registered point no longer matches its registration.');
      // Report the verified ordinary-diamond stock the refill would actually use, not just occupied slots.
      const stock=reserve.verifiedStock();
      if(stock.status!=='VERIFIED')throw Error(`Registered chest at ${config.x}, ${config.y}, ${config.z} holds something other than ordinary diamonds, or cannot be read. Refill stays blocked until it holds only ordinary diamonds.`);
      player.sendMessage(`§e[Staff reserve] Verified registered single chest at ${config.x}, ${config.y}, ${config.z}: ${stock.diamonds} ordinary diamonds (${stock.diamonds!*10} coins of backing). Diamonds backing player balances and existing commitments remain separate.`);return;
    }
    if(platform.isNativeStaffReserveQualified?.()!==true)throw Error('Staff reserve placement and custody are awaiting native qualification. No chest or diamonds were changed.');
    const modal=await new ModalFormData().title('Choose Staff Chest Point')
      .textField('Absolute X · whole number','X').textField('Absolute Y · upstairs staff floor','Y').textField('Absolute Z · whole number','Z').show(player);guard();
    if(modal.canceled)return;
    const values=(modal.formValues??[]).map(value=>typeof value==='string'?value:undefined),x=validateCoordinateText(values[0],-29999000,29999000,'X'),
      y=validateCoordinateText(values[1],-64,319,'Y'),z=validateCoordinateText(values[2],-29999000,29999000,'Z');
    if(!x.valid||!y.valid||!z.valid)throw Error(!x.valid?x.error:!y.valid?y.error:!z.valid?z.error:'Enter three whole coordinates.');
    const point={x:x.value!,y:y.value!,z:z.value!},preview=inspectStaffReserveSite(platform,point,true);
    if(Math.hypot(player.location.x-point.x,player.location.y-point.y,player.location.z-point.z)>8)throw Error('Stand within 8 blocks of the selected staff chest point.');
    if (config && preview.source.sourceId === config.sourceId) {
      if (!preview.container || reserve.verifiedStock().status !== 'VERIFIED')
        throw Error('The registered chest is missing, unreadable, or holds items other than ordinary diamonds.');
      player.sendMessage('§e[Staff reserve] This chest is already registered. Its verified stock and refill target were preserved.');
      return;
    }
    if(!preview.empty)throw Error('Choose an empty chest. Stock it after registration.');
    if(config&&!inspectStaffReserveSite(platform,config).empty)throw Error('Empty the old staff chest before moving its registration. Never move customer goods.');
    const confirmation=await new MessageFormData().title('Register Staff Diamond Reserve').body(
      `Exact point: ${point.x}, ${point.y}, ${point.z} in ${bank!.dimension}.\n${preview.container?'Use this existing empty single chest.':'Place one empty ordinary chest in this air cell.'}\nNo surrounding blocks are removed. This becomes the sole staff funding source. Stock it with your diamonds after registration.`)
      .button1('Cancel').button2('Register this point').show(player);guard();if(confirmation.canceled||confirmation.selection!==1)return;
    const authorized=()=>{guard();if(Math.hypot(player.location.x-point.x,player.location.y-point.y,player.location.z-point.z)>8)throw Error('Return within 8 blocks of the staff chest.');
      if(reserve.config()?.revision!==config?.revision)throw Error('Staff reserve changed. Reopen its setup.');
      if(config&&!inspectStaffReserveSite(platform,config).empty)throw Error('The previous staff chest is no longer empty.');
    };
    const source=await prepareStaffReserveChest(platform,state!.gateway,platform.account(player),point,authorized);authorized();
    reserve.configure(platform.account(player),source,config?.revision??0,Date.now(),authorized);
    // Read the registration and the chest back before reporting success.
    const saved=reserve.config(),verified=saved&&inspectStaffReserveSite(platform,saved);
    if(!saved||saved.sourceId!==source.sourceId||!verified?.container||verified.source.sourceId!==source.sourceId||!verified.empty)
      throw Error('The registration was saved but the chest could not be verified. Inspect the registered chest before stocking it.');
    player.sendMessage(`§a[Staff reserve] Empty chest registered and verified at ${source.x}, ${source.y}, ${source.z}. Stock ordinary diamonds, then leave maintenance mode to allow verified refills.`);
  }catch(error){if(player.isValid)player.sendMessage(`§e[Staff reserve] ${String(error instanceof Error?error.message:error).slice(0,280)}`);}
}
