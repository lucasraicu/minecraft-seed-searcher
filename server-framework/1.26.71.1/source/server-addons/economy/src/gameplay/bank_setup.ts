import {PlayerPermissionLevel,system,type Player} from '@minecraft/server';
import {MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {SessionManager} from './validation.js';
import {previewFinishBankSetup,finishBankSetup} from '../runtime/bank_setup.js';
import {BANK_SETUP_NATIVE_QUALIFIED,BANK_SETUP_NATIVE_REASON} from '../runtime/bank_setup_evidence.js';
import {requestBankProtection,bankProtectionReady} from '../runtime/bank_protection_bridge.js';
import {BANK_LAYOUT} from '../runtime/layout.js';

export async function openFinishBankSetup(player:Player,platform:EconomyPlatform):Promise<void> {
  const token=SessionManager.token(player),state=platform.bank.getState();
  const assertAuthorized=()=>{
    if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator||!SessionManager.isCurrent(player,token))throw Error('Operator session changed. Reopen Bank Setup.');
    if(!state||JSON.stringify(platform.bank.getState())!==JSON.stringify(state)||player.dimension.id!==state.dimension||!platform.bank.isMaintenance())throw Error('Return to this registered bank in maintenance mode and reopen setup.');
    if(Math.hypot(player.location.x-state.cx,player.location.z-state.cz)>48)throw Error('Return to the bank before continuing setup.');
    if(!platform.services?.gateway.ready)throw Error('The financial root needs recovery before setup can continue.');
  };
  try{
    assertAuthorized();
    if(!BANK_SETUP_NATIVE_QUALIFIED)throw Error(BANK_SETUP_NATIVE_REASON);
    const preview=previewFinishBankSetup(state!);
    const result=await new MessageFormData().title('Finish Bank Setup').body(
      `Bank origin: ${state!.origin.x}, ${state!.origin.y}, ${state!.origin.z}\n\n`+
      `40 numbered bays, four chests high\nBottom floor Y: ${state!.origin.y+13}\n`+
      '160 double chests: 120 Market + 40 Requests\nBottom to top: Market A, B, C, Requests\n'+
      `${preview.verifiedPairs}/160 pairs already verified\n\n`+
      'Build and verify the remaining pairs, then check protection and commissioning. The 40 downstairs counters and shelves are placed separately.\n\n'+
      'Confirm that the bank administrative claim is configured for placement, fire, piston and fluid protection.'
    ).button1(preview.resuming?'Resume Setup':'Build & Verify').button2('Cancel').show(player);
    if(result.canceled||result.selection!==0)return;
    assertAuthorized();player.sendMessage('§eBank setup started. Each verified pair is saved; remain connected in maintenance mode.');
    const services=platform.services!;
    await finishBankSetup(state!,{
      assertAuthorized,
      publishServices:registry=>{const account=platform.account(player),issuer=`columns_register:${account}`;services.register(registry,account,services.gateway.nextSequence(issuer),Date.now());},
      verifyServices:registry=>JSON.stringify(services.registry())===JSON.stringify(registry),
      progress:done=>{if(done%20===0&&player.isValid)player.sendMessage(`§eUpstairs storage: ${done}/160 pairs verified.`);}
    });
    assertAuthorized();requestBankProtection(state!,true,BANK_LAYOUT);
    await new Promise<void>(resolve=>system.runTimeout(resolve,20));assertAuthorized();
    if(!bankProtectionReady(state!,BANK_LAYOUT))throw Error('All 160 pairs are ready. Land Claim or Grave protection has not acknowledged this bank; keep maintenance on and inspect addon logs.');
    platform.bank.refreshDisplays();
    const dimension=player.dimension;
    for(const teller of BANK_LAYOUT.tellers){
      const location={x:state!.origin.x+teller.x,y:state!.origin.y+teller.y,z:state!.origin.z+teller.z};
      if(!dimension.getEntities({type:teller.typeId,location,maxDistance:.5}).some(entity=>platform.bank.isTeller(entity)))throw Error('A teller station is missing or unauthorized. Storage stays ready; inspect the teller stations before commissioning.');
    }
    const status=platform.bank.commission(player,true);
    if(status!=='ready'||!platform.engine.getBankCommission()?.commissioned||platform.bank.isMaintenance())throw Error('Storage is ready; commissioning is still pending. Check Bank Status before opening services.');
    platform.bank.refreshDisplays();
    player.sendMessage('§aBank commissioned: 40 storage bays and 160 pairs verified. Tellers and Server Card activation are ready. Place and link the 40 downstairs counter/shelf units next.');
  }catch(error){if(player.isValid)player.sendMessage(`§cBank setup: ${String(error instanceof Error?error.message:error).slice(0,350)}`);}
}
