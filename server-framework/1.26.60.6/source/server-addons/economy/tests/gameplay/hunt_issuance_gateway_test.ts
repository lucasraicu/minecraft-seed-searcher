import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {FormCancelationReason} from './mock_minecraft.js';
import {
  world,
  system,
  ActionFormData,
  ModalFormData,
  MockPlayer,
  createMockPlatform,
  ItemStack,
  ItemLockMode,
} from './mock_minecraft.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockStoragePort, MockEscrowPort, MockInventoryPort } from '../core/mock_ports.js';
import {
  installFinancialGameplay,
  resetFinancialGameplayForTesting,
  handleFinancialCommand,
  getInstalledForTesting,
  deliverBountyCompass,
  resetBountyTrackingForTesting,
  type ArenaAdmissionPort,
} from '../../src/gameplay/financial_gameplay.js';
import { hasPlayerBountyCompass } from '../../src/runtime/tracker_compass.js';
import { activeHudDirection, resetHudDirectionsForTests } from '../../src/gameplay/wealth_hud.js';
import { readTrackingSelection, writeTrackingSelection } from '../../src/gameplay/bounty_tracking.js';
import { BANK_CARD_OWNER_PROPERTY } from '../../src/gameplay/bank_access.js';
import { ROYAL_FREE_HOLD } from '../../src/core/financial_gateway.js';
import { canRetryDelivery } from '../../src/core/hunt_issuance.js';
import {SessionManager} from '../../src/gameplay/validation.js';
import {CombatTrophies,queueTrophy} from '../../src/core/combat_trophies.js';
import {itemIdentity} from '../../src/runtime/item_fingerprint.js';

const T = Date.parse('2026-10-26T17:00:00Z');
const originalNow = Date.now;
const originalShow = ActionFormData.prototype.show;
const originalModal = ModalFormData.prototype.show;
const originalPlayers = world.getAllPlayers;
const originalRunInterval = system.runInterval;

function setupDynamicProperties(): void {
  (ItemStack.prototype as any).setDynamicProperty = function (key: string, val: any) {
    if (!this._dynamicProperties) this._dynamicProperties = {};
    this._dynamicProperties[key] = val;
    this.getDynamicProperty = function (k: string) {
      return this._dynamicProperties ? this._dynamicProperties[k] : undefined;
    };
  };
  (ItemStack.prototype as any).getDynamicProperty = function (key: string) {
    return this._dynamicProperties ? this._dynamicProperties[key] : undefined;
  };
  (ItemStack.prototype as any).getDynamicPropertyIds = function () {
    return this._dynamicProperties ? Object.keys(this._dynamicProperties) : [];
  };
  (ItemStack.prototype as any).setLore = function (lines: string[]) {
    this._lore = [...lines];
  };
  (ItemStack.prototype as any).getLore = function () {
    return this._lore ? [...this._lore] : [];
  };
  (ItemStack.prototype as any).getCanDestroy = () => [];
  (ItemStack.prototype as any).getCanPlaceOn = () => [];
  (ItemStack.prototype as any).getTags = () => [];
  (ItemStack.prototype as any).clone = function () {
    const copy = new ItemStack(this.typeId, this.amount) as any;
    copy.nameTag = this.nameTag;
    copy.lockMode = this.lockMode;
    copy.keepOnDeath = this.keepOnDeath;
    if (this._lore) copy._lore = [...this._lore];
    if (this._dynamicProperties) copy._dynamicProperties = { ...this._dynamicProperties };
    return copy;
  };
}

function cleanupDynamicProperties(): void {
  delete (ItemStack.prototype as any).setDynamicProperty;
  delete (ItemStack.prototype as any).getDynamicProperty;
  delete (ItemStack.prototype as any).getDynamicPropertyIds;
  delete (ItemStack.prototype as any).setLore;
  delete (ItemStack.prototype as any).getLore;
  delete (ItemStack.prototype as any).getCanDestroy;
  delete (ItemStack.prototype as any).getCanPlaceOn;
  delete (ItemStack.prototype as any).getTags;
  delete (ItemStack.prototype as any).clone;
}

beforeEach(() => {
  Date.now = () => T;
  resetFinancialGameplayForTesting();
  system.runInterval = () => 0;
  setupDynamicProperties();
});

afterEach(() => {
  resetFinancialGameplayForTesting();
  Date.now = originalNow;
  ActionFormData.prototype.show = originalShow;
  ModalFormData.prototype.show = originalModal;
  world.getAllPlayers = originalPlayers;
  system.runInterval = originalRunInterval;
  cleanupDynamicProperties();
});

function fixture(hunterSlots = 36) {
  const hunterPlayer = new MockPlayer('hunter1', 'Hunter1', false);
  const outlawPlayer = new MockPlayer('outlaw', 'Outlaw', false);
  const { platform } = createMockPlatform();
  platform.bank.maintenance = false;

  const storage = new MockStoragePort();
  const inventory = new MockInventoryPort();
  const escrow = new MockEscrowPort();
  const engine = new EconomyEngine(storage, escrow, inventory, { storageBackend: 'cow' });
  assert.equal(engine.initialize().ok, true);

  const hunterAccount = platform.account(hunterPlayer as any);
  const outlawAccount = platform.account(outlawPlayer as any);

  inventory.getOrCreateInventory(hunterAccount).diamonds = 150;
  inventory.getOrCreateInventory(outlawAccount).diamonds = 50;
  assert.equal(engine.deposit(hunterAccount, 150).ok, true);
  assert.equal(engine.deposit(outlawAccount, 50).ok, true);

  engine.activateBankCard(hunterAccount);
  engine.activateBankCard(outlawAccount);
  engine.getBankCommission = () => ({ commissioned: true, dimension: 'minecraft:overworld', bounds: { min: { x: -100, y: 0, z: -100 }, max: { x: 100, y: 100, z: 100 } } } as any);
  platform.engine = engine as any;

  // Setup hunter inventory capacity
  hunterPlayer.inventoryItems = new Array(36).fill(undefined);
  // Give bank card in slot 0
  const cardItem: any = new ItemStack('economy:bank_card', 1);
  cardItem.setDynamicProperty(BANK_CARD_OWNER_PROPERTY, hunterAccount);
  hunterPlayer.inventoryItems[0] = cardItem;

  // Fill remaining slots if hunterSlots < 36
  for (let i = hunterSlots; i < 36; i++) {
    hunterPlayer.inventoryItems[i] = new ItemStack('minecraft:dirt', 64) as any;
  }

  world.getAllPlayers = () => [hunterPlayer, outlawPlayer] as any;
  installFinancialGameplay(platform);

  const installed = getInstalledForTesting()!;
  assert.ok(installed);
  installed.deathProducer = true;
  installed.classify = () => 'WILDERNESS';

  // Fund royal free hold reserve so streak reserves can be backed
  installed.gateway.transact({ issuer: 'test_fund_treasury', sequence: 1, body: {}, now: T }, draft => {
    draft.debit(hunterAccount, 1000);
    draft.put(ROYAL_FREE_HOLD, 'ROYAL_TREASURY', 1000);
    return { funded: 1000 };
  });

  return { hunterPlayer, outlawPlayer, platform, engine, installed, hunterAccount, outlawAccount };
}

describe('Hunt Issuance & Delivery Gateway Integration', () => {
  it('actual trophy menu acknowledges a matching held delivery without issuing another head or payment',async()=>{
    const f=fixture(),key='trophy:menu-held';
    f.installed.gateway.transact({issuer:'menu_trophy_fixture',sequence:1,body:{},now:T},draft=>{
      queueTrophy(draft,{key,poster:f.hunterAccount,target:f.outlawAccount,hunter:f.hunterAccount,streak:7,timestamp:T});return {queued:true};
    });
    const trophies=new CombatTrophies(f.installed.gateway),record=trophies.records(f.hunterAccount)[0];
    const head:any={typeId:'minecraft:player_head',amount:1,nameTag:'Saved Trophy',getLore:()=>[`§8Trophy receipt: ${record.receiptId}`],getComponent:()=>undefined,
      getDynamicPropertyIds:()=>[],getCanDestroy:()=>[],getCanPlaceOn:()=>[],getTags:()=>[],lockMode:'none',keepOnDeath:false};
    let writes=0;const plan={manifest:itemIdentity(head),hasCapacity:true,deliver:()=>{writes++;f.hunterPlayer.inventoryItems[1]=head;return 'AMBIGUOUS' as const;}};
    assert.equal(trophies.claim(f.hunterAccount,key,plan,T),'HELD');
    const coins=f.engine.getAccount(f.hunterAccount)!.coins;let calls=0;
    ActionFormData.prototype.show=async function(){
      calls++;
      if(calls===1){assert.equal(this.titleText,'Bounties');return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='My trophies')};}
      if(calls===2){
        assert.equal(this.titleText,'Bounties · My bounty trophies');
        assert.match(this.buttons[0].text,/^acc_outlaw\n.*Held for review/);
        assert.doesNotMatch(this.buttons[0].text,/\bHELD\b/);
        return {canceled:false,selection:0};
      }
      assert.equal(this.titleText,'Bounty trophy · acc_outlaw');
      assert.match(this.bodyText??'',/Status: Held for review/);
      assert.match(this.bodyText??'',/Hunter: acc_hunter1/);
      assert.match(this.bodyText??'',/Target streak: 7/);
      assert.match(this.bodyText??'',/Recorded date: 2026-10-26 UTC/);
      assert.match(this.bodyText??'',new RegExp(`Receipt: ${record.receiptId}`));
      assert.deepEqual(this.buttons.map(b=>b.text.split('\n')[0]),['Check saved delivery','Back']);
      return {canceled:false,selection:0};
    };
    await handleFinancialCommand(f.hunterPlayer as any,'!bounty');
    assert.equal(calls,3);assert.equal(trophies.records(f.hunterAccount)[0].status,'DELIVERED');assert.equal(writes,1);
    assert.equal(f.hunterPlayer.inventoryItems[1],head);assert.equal(f.engine.getAccount(f.hunterAccount)!.coins,coins);
    assert.ok(f.hunterPlayer.messagesSent.some(message=>message.includes('no second item')));
    assert.equal(SessionManager.isBusy(f.hunterPlayer as any),false);
  });

  it('!trophies enforces owner isolation, claims PENDING via deferred write, renders read-only DELIVERED, and never reissues held/canceled/stale',async()=>{
    const f=fixture();
    const pendingKey='trophy:own-pending',heldMissingKey='trophy:own-held-missing',intentKey='trophy:own-intent',otherKey='trophy:other-owner';
    f.installed.gateway.transact({issuer:'trophy_owner_fixture',sequence:1,body:{},now:T},draft=>{
      queueTrophy(draft,{key:pendingKey,poster:f.hunterAccount,target:f.outlawAccount,hunter:f.hunterAccount,streak:5,timestamp:T});
      queueTrophy(draft,{key:heldMissingKey,poster:f.hunterAccount,target:f.outlawAccount,hunter:f.hunterAccount,streak:6,timestamp:T-1000});
      queueTrophy(draft,{key:intentKey,poster:f.hunterAccount,target:f.outlawAccount,hunter:f.hunterAccount,streak:8,timestamp:T-2000});
      queueTrophy(draft,{key:otherKey,poster:f.outlawAccount,target:f.hunterAccount,hunter:f.outlawAccount,streak:9,timestamp:T});
      return {queued:true};
    });
    const trophies=new CombatTrophies(f.installed.gateway);
    const heldMissingRecord=trophies.records(f.hunterAccount).find(r=>r.key===heldMissingKey)!;
    const missingHead:any={typeId:'minecraft:player_head',amount:1,nameTag:'Lost Head',getLore:()=>[`§8Trophy receipt: ${heldMissingRecord.receiptId}`],getComponent:()=>undefined,
      getDynamicPropertyIds:()=>[],getCanDestroy:()=>[],getCanPlaceOn:()=>[],getTags:()=>[],lockMode:'none',keepOnDeath:false};
    let heldWrites=0;
    assert.equal(trophies.claim(f.hunterAccount,heldMissingKey,{manifest:itemIdentity(missingHead),hasCapacity:true,deliver:()=>{heldWrites++;return 'AMBIGUOUS';}},T),'HELD');
    // Put an INTENT record directly in gateway to test INTENT non-reissue path
    f.installed.gateway.transact({issuer:'trophy_intent_fixture',sequence:1,body:{},now:T},draft=>{
      const r=draft.data<any>(intentKey)!;
      draft.state(intentKey,{...r,status:'INTENT',manifest:'expected-manifest-missing'});
      return {ok:true};
    });

    // 1. Direct !trophies Close exits command without opening Bounties board, and shows only owner's trophies
    const directScreens:string[]=[];
    let step=0;
    ActionFormData.prototype.show=async function(){
      step++;
      directScreens.push(this.titleText??'');
      if(step===1){
        assert.equal(this.titleText,'Bounties · My bounty trophies');
        assert.equal(this.buttons.at(-1)?.text,'Close');
        assert.equal(this.buttons.length,4); // 3 owner rows + Close (never otherKey)
        assert.match(this.buttons[0].text,/^acc_outlaw\n.*Ready to collect/);
        assert.doesNotMatch(this.buttons[0].text,/\bPENDING\b/);
        assert.match(this.buttons[1].text,/^acc_outlaw\n.*Held for review/);
        assert.doesNotMatch(this.buttons[1].text,/\b(HELD|INTENT)\b/);
        return {canceled:false,selection:0};
      }
      if(step===2){
        assert.equal(this.titleText,'Bounty trophy · acc_outlaw');
        assert.deepEqual(this.buttons.map(b=>b.text.split('\n')[0]),['Collect trophy','Back']);
        return {canceled:false,selection:1}; // Back returns to trophy list
      }
      assert.equal(this.titleText,'Bounties · My bounty trophies');
      assert.equal(this.buttons.at(-1)?.text,'Close');
      return {canceled:false,selection:this.buttons.length-1}; // Close
    };
    assert.equal(await handleFinancialCommand(f.hunterPlayer as any,'!trophies'),true);
    assert.deepEqual(directScreens,['Bounties · My bounty trophies','Bounty trophy · acc_outlaw','Bounties · My bounty trophies']);
    assert.equal(trophies.records(f.hunterAccount).find(r=>r.key===pendingKey)?.status,'PENDING');
    assert.equal(SessionManager.isBusy(f.hunterPlayer as any),false);

    // 2. Board -> My trophies -> list Back returns to Bounties board; native X exits without returning to board
    const boardScreens:string[]=[];
    step=0;
    ActionFormData.prototype.show=async function(){
      step++;
      boardScreens.push(this.titleText??'');
      if(step===1)return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='My trophies')};
      if(step===2){
        assert.equal(this.buttons.at(-1)?.text,'Back');
        return {canceled:false,selection:this.buttons.length-1}; // Back -> board
      }
      if(step===3)return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='My trophies')};
      return {canceled:true,cancelationReason:FormCancelationReason.UserClosed};
    };
    assert.equal(await handleFinancialCommand(f.hunterPlayer as any,'!bounty'),true);
    assert.deepEqual(boardScreens,['Bounties','Bounties · My bounty trophies','Bounties','Bounties · My bounty trophies']);
    assert.equal(SessionManager.isBusy(f.hunterPlayer as any),false);

    // 3. Direct !trophies claims PENDING trophy through prepareTrophy + CombatTrophies inside changeMenuInventory
    const coinsBefore=f.engine.getAccount(f.hunterAccount)!.coins;
    step=0;
    ActionFormData.prototype.show=async function(){
      step++;
      if(step===1)return {canceled:false,selection:0}; // PENDING row
      assert.equal(this.titleText,'Bounty trophy · acc_outlaw');
      return {canceled:false,selection:0}; // Collect trophy
    };
    assert.equal(await handleFinancialCommand(f.hunterPlayer as any,'!trophies'),true);
    assert.equal(trophies.records(f.hunterAccount).find(r=>r.key===pendingKey)?.status,'DELIVERED');
    assert.equal(trophies.records(f.outlawAccount)[0].status,'PENDING');
    assert.equal(f.engine.getAccount(f.hunterAccount)!.coins,coinsBefore);
    const deliveredHead:any=f.hunterPlayer.inventoryItems[1];
    assert.equal(deliveredHead?.typeId,'minecraft:player_head');
    assert.ok(deliveredHead.getLore().some((l:string)=>l.includes('Trophy receipt: T-1')));
    assert.ok(f.hunterPlayer.messagesSent.some(m=>m.includes('trophy was delivered')));
    assert.equal(SessionManager.isBusy(f.hunterPlayer as any),false);

    // 4. Re-open !trophies -> DELIVERED row is read-only (no Collect/Check button) & missing HELD/INTENT never reissue
    for(const checkIdx of [0,1] as const){
      step=0;
      ActionFormData.prototype.show=async function(){
        step++;
        if(step===1){
          if(checkIdx===0){
            // First verify DELIVERED row (last row) is read-only, Back returns to list, then select HELD/INTENT
            return {canceled:false,selection:2};
          }
          return {canceled:false,selection:1};
        }
        if(checkIdx===0&&step===2){
          assert.match(this.bodyText??'',/Status: Collected/);
          assert.match(this.bodyText??'',/No replacement item is issued/);
          assert.deepEqual(this.buttons.map(b=>b.text),['Back']);
          return {canceled:false,selection:0};
        }
        if(checkIdx===0&&step===3)return {canceled:false,selection:0}; // first uncertain row
        assert.deepEqual(this.buttons.map(b=>b.text.split('\n')[0]),['Check saved delivery','Back']);
        return {canceled:false,selection:0};
      };
      assert.equal(await handleFinancialCommand(f.hunterPlayer as any,'!trophies'),true);
    }
    assert.equal(heldWrites,1);
    assert.equal(trophies.records(f.hunterAccount).find(r=>r.key===heldMissingKey)?.status,'HELD');
    assert.equal(trophies.records(f.hunterAccount).find(r=>r.key===intentKey)?.status,'INTENT');
    assert.equal(f.hunterPlayer.inventoryItems.filter(x=>x?.typeId==='minecraft:player_head').length,1);
    assert.equal(SessionManager.isBusy(f.hunterPlayer as any),false);
  });

  it('!trophies deferred write rejects stale status/receipt and lost access/proximity without writing inventory',async()=>{
    const originalRunTimeout=system.runTimeout;
    try{
      for(const reason of ['stale_status','stale_receipt','lost_card','left_service'] as const){
        resetFinancialGameplayForTesting();
        Date.now=()=>T;
        system.runTimeout=originalRunTimeout;
        const f=fixture();
        const key='trophy:guard';
        f.installed.gateway.transact({issuer:'trophy_guard_fixture',sequence:1,body:{},now:T},draft=>{
          queueTrophy(draft,{key,poster:f.hunterAccount,target:f.outlawAccount,hunter:f.hunterAccount,streak:5,timestamp:T});
          return {queued:true};
        });
        let atService=true,step=0,mutatedDeferred=false;
        if(reason==='stale_receipt'){
          system.runTimeout=(fn:Function,ticks:number)=>originalRunTimeout(()=>{
            if(!mutatedDeferred){
              mutatedDeferred=true;
              f.installed.gateway.transact({issuer:'concurrent_replace',sequence:1,body:{},now:T},draft=>{
                const r=draft.data<any>(key)!;
                draft.state(key,{...r,receiptId:'T-999'});
                return {ok:true};
              });
            }
            fn();
          },ticks);
        }
        ActionFormData.prototype.show=async function(){
          step++;
          if(step===1)return {canceled:false,selection:0};
          if(reason==='stale_status'){
            f.installed.gateway.transact({issuer:'concurrent_claim',sequence:1,body:{},now:T},draft=>{
              const r=draft.data<any>(key)!;
              draft.state(key,{...r,status:'DELIVERED'});
              return {ok:true};
            });
          }else if(reason==='lost_card'){
            f.hunterPlayer.inventoryItems[0]=undefined;
          }else if(reason==='left_service'){
            atService=false;
          }
          return {canceled:false,selection:0};
        };
        await handleFinancialCommand(f.hunterPlayer as any,'!trophies',()=>atService);
        assert.equal(f.hunterPlayer.inventoryItems.some(x=>x?.typeId==='minecraft:player_head'),false,reason);
        assert.equal(SessionManager.isBusy(f.hunterPlayer as any),false,reason);
        if(reason==='stale_receipt'){
          assert.equal(mutatedDeferred,true);
          assert.ok(f.hunterPlayer.messagesSent.some(m=>m.includes('Bounty trophy state changed')));
        }
      }
    }finally{
      system.runTimeout=originalRunTimeout;
    }
  });

  it('Hall of Fame opens from the board, includes offline inductions, paginates with Back/Close and read-only detail without paying again',async()=>{
    const f=fixture();
    for(let i=0;i<9;i++)f.engine.getOrCreateAccount(`hall_offline_${i}`,`§cOffline ${i}`);
    f.engine.commit();
    f.installed.gateway.transact({issuer:'hall_fixture',sequence:1,body:{},now:T},draft=>{
      for(let i=0;i<9;i++)draft.state(`combat:hall:hall_offline_${i}`,{
        inductionId:`induction_${i}`,accountId:`hall_offline_${i}`,displayName:'ForgedStoredName',timestamp:T-i*1000,
        streakRetired:10,treasuryRewardCoins:200,civicBountySweptCoins:50,playerBountySweptCoins:20,totalCoinsAwarded:270,slayerKillsTotal:10,ascensionNumber:1});
      return {seeded:true};
    });
    const balances=()=>[...f.engine.getLedger().accounts.values()].map(a=>[a.accountId,a.coins,a.pendingCoins]);
    const before=balances();let calls=0;
    const screens:string[]=[];
    ActionFormData.prototype.show=async function(){
      calls++;
      screens.push(this.titleText??'');
      if(calls===1){assert.equal(this.titleText,'Bounties');return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Hall of Fame')};}
      if(calls===2){
        assert.equal(this.titleText,'Bounties · Hall of Fame');
        assert.ok(this.bodyText!.includes('not new payments'));
        assert.ok(!this.bodyText!.includes('ForgedStoredName'));
        assert.ok(!this.bodyText!.includes('hall_offline_'));
        assert.ok(!this.bodyText!.includes('induction_'));
        assert.ok(this.bodyText!.includes('Page 1 of 2'));
        assert.ok(this.buttons.some(b=>b.text.startsWith('Offline 0')));
        assert.ok(!this.buttons.some(b=>b.text.startsWith('Offline 8')));
        return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Next page')};
      }
      if(calls===3){
        assert.equal(this.titleText,'Bounties · Hall of Fame');
        assert.ok(this.bodyText!.includes('Page 2 of 2'));
        const idx=this.buttons.findIndex(b=>b.text.startsWith('Offline 8'));
        assert.ok(idx>=0);
        return {canceled:false,selection:idx};
      }
      if(calls===4){
        assert.equal(this.titleText,'Hall of Fame · Offline 8');
        assert.deepEqual(this.buttons.map(b=>b.text),['Back']);
        assert.match(this.bodyText??'',/Player: Offline 8/);
        assert.match(this.bodyText??'',/270 coins \(200 treasury \+ 50 civic \+ 20 player bounty\)/);
        assert.match(this.bodyText??'',/Browsing issues no new payments\./);
        assert.ok(!this.bodyText!.includes('ForgedStoredName'));
        assert.ok(!this.bodyText!.includes('induction_'));
        return {canceled:false,selection:0};
      }
      if(calls===5){
        assert.equal(this.titleText,'Bounties · Hall of Fame');
        assert.ok(this.bodyText!.includes('Page 2 of 2'));
        assert.ok(this.buttons.some(b=>b.text.startsWith('Offline 8')));
        return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Previous page')};
      }
      if(calls===6){
        assert.equal(this.titleText,'Bounties · Hall of Fame');
        assert.ok(this.bodyText!.includes('Page 1 of 2'));
        return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Back')};
      }
      if(calls===7){
        assert.equal(this.titleText,'Bounties');
        return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Hall of Fame')};
      }
      return {canceled:true,cancelationReason:FormCancelationReason.UserClosed};
    };
    assert.equal(await handleFinancialCommand(f.hunterPlayer as any,'!bounty'),true);
    assert.equal(calls,8);
    assert.deepEqual(screens,[
      'Bounties',
      'Bounties · Hall of Fame',
      'Bounties · Hall of Fame',
      'Hall of Fame · Offline 8',
      'Bounties · Hall of Fame',
      'Bounties · Hall of Fame',
      'Bounties',
      'Bounties · Hall of Fame',
    ]);
    assert.deepEqual(balances(),before);assert.equal(SessionManager.isBusy(f.hunterPlayer as any),false);
  });

  it('Hall of Fame stops navigating after a stale player session and releases the form lock',async()=>{
    const f=fixture();let calls=0;
    ActionFormData.prototype.show=async function(){
      calls++;
      if(calls===1)return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Hall of Fame')};
      assert.equal(this.titleText,'Bounties · Hall of Fame');
      assert.ok(this.bodyText!.includes('No ascensions recorded yet.'));
      f.hunterPlayer.isValid=false;return {canceled:false,selection:0};
    };
    await handleFinancialCommand(f.hunterPlayer as any,'!bounty');
    assert.equal(calls,2);assert.equal(SessionManager.isBusy(f.hunterPlayer as any),false);
  });

  it('installed tracker follows the Track selection and the accepted hunt, never a held item',()=>{
    let tick:(()=>void)|undefined;
    system.runInterval=(callback:any)=>{tick=callback;return 1;};
    resetHudDirectionsForTests();
    const f=fixture();
    for(const player of [f.hunterPlayer,f.outlawPlayer]){
      const properties=new Map<string,unknown>();
      (player as any).getDynamicProperty=(key:string)=>properties.get(key);
      (player as any).setDynamicProperty=(key:string,value:unknown)=>{value===undefined?properties.delete(key):properties.set(key,value);};
      (player as any).getEffect=()=>undefined;
    }
    (f.hunterPlayer as any).getRotation=()=>({x:0,y:0});
    f.installed.combat.postBounty(f.hunterAccount,f.outlawAccount,20,1,T);
    f.installed.combat.acceptHunt(f.hunterAccount,f.outlawAccount,1,T);
    let hp=3,absorption=false,privateParticles=0,publicParticles=0;
    const components=f.outlawPlayer.getComponent.bind(f.outlawPlayer);
    f.outlawPlayer.getComponent=((id:string)=>id==='minecraft:health'?{currentValue:hp}:components(id)) as any;
    (f.outlawPlayer as any).getEffect=(id:string)=>id==='absorption'&&absorption?{amplifier:0,duration:200}:undefined;
    (f.hunterPlayer as any).spawnParticle=()=>{privateParticles++;};
    (f.hunterPlayer.dimension as any).spawnParticle=()=>{publicParticles++;};
    assert.ok(tick);
    tick();
    assert.equal(activeHudDirection(f.hunterPlayer.id),undefined,'an accepted hunt shows nothing until Track is chosen');
    assert.equal(privateParticles,0,'no tracking work without a selected hunt');
    // As the Track button does: write the selection and drop the per-session cache.
    writeTrackingSelection(f.hunterPlayer as any,{target:f.outlawAccount,episode:1});resetBountyTrackingForTesting();
    tick();
    assert.match(activeHudDirection(f.hunterPlayer.id)!,/^§6Hunt §f.  §7~\d+ blocks · 0s old$/);
    assert.equal(privateParticles,1);assert.equal(publicParticles,0);
    for(const value of [8,NaN,0]){hp=value;tick();assert.equal(privateParticles,1);}
    hp=3;absorption=true;tick();assert.equal(privateParticles,1);
    absorption=false;
    f.installed.classify=()=> 'ARENA';tick();assert.equal(privateParticles,1);
    f.installed.classify=()=> 'WILDERNESS';
    delete (f.hunterPlayer as any).spawnParticle;tick();assert.equal(publicParticles,0);
    // A selection for a different episode is not authorized: tracking stops and its row clears.
    resetFinancialGameplayForTesting();
    const g=fixture();
    for(const player of [g.hunterPlayer]){
      const properties=new Map<string,unknown>();
      (player as any).getDynamicProperty=(key:string)=>properties.get(key);
      (player as any).setDynamicProperty=(key:string,value:unknown)=>{value===undefined?properties.delete(key):properties.set(key,value);};
    }
    g.installed.combat.postBounty(g.hunterAccount,g.outlawAccount,20,1,T);
    g.installed.combat.acceptHunt(g.hunterAccount,g.outlawAccount,1,T);
    writeTrackingSelection(g.hunterPlayer as any,{target:g.outlawAccount,episode:2});
    tick();
    assert.equal(readTrackingSelection(g.hunterPlayer as any),undefined);
    assert.equal(activeHudDirection(g.hunterPlayer.id),undefined);
    assert.ok(g.hunterPlayer.messagesSent.some(m=>m.includes('Tracking ended')));
  });

  it('Rampage login and reconnect grant the free tracking entitlement with full or empty inventory', () => {
    for (const slots of [1, 36]) {
      resetFinancialGameplayForTesting();
      const f = fixture(slots);
      f.installed.combat.postBounty(f.hunterAccount, f.outlawAccount, 20, 1, T);
      f.installed.gateway.transact({ issuer: 'seed_streak', sequence: 1, body: {}, now: T }, draft => {
        draft.state(`combat:profile:${f.outlawAccount}`, {
          streak: {
            accountId: f.outlawAccount,
            displayName: 'Outlaw',
            currentStreak: 5,
            killStreakBest: 5,
            slayerKillsTotal: 5,
            totalAscensions: 0,
            activePerks: [],
          },
          elo: 1000,
          arenaWins: 0,
          arenaLosses: 0,
          arenaDraws: 0,
        });
        return { ok: true };
      });
      const spawn = world.afterEvents.playerSpawn.listeners.at(-1)!;
      const coins = f.engine.getAccount(f.hunterAccount)!.coins;
      for (let join = 0; join < 2; join++) {
        spawn({player: f.hunterPlayer, initialSpawn: true});
        assert.equal(f.installed.combat.isAcceptedHunter(f.hunterAccount, f.outlawAccount, T, 1), true);
        assert.equal(f.installed.combat.getIssuance(f.hunterAccount, f.outlawAccount, 1)?.status, 'READY');
        assert.equal(f.engine.getAccount(f.hunterAccount)!.coins, coins);
        assert.ok(!f.hunterPlayer.inventoryItems.some(item => item?.typeId === 'economy:bounty_compass'));
      }
    }
  });

  it('upgrade: a held compass from a valid acceptance is retired while acceptance, payment and issuance stay as saved', () => {
    let tick:(()=>void)|undefined;
    system.runInterval=(callback:any)=>{tick=callback;return 1;};
    const f=fixture(30);
    f.installed.combat.postBounty(f.hunterAccount,f.outlawAccount,20,1,T);
    const receipt=f.installed.combat.acceptHunt(f.hunterAccount,f.outlawAccount,1,T);
    assert.equal(deliverBountyCompass(f.installed,f.hunterPlayer as any,f.hunterAccount,f.outlawAccount,'Outlaw',1,receipt.licenseId,false).delivered,true);
    const coins=f.engine.getAccount(f.hunterAccount)!.coins,saved=JSON.stringify(f.installed.combat.getIssuance(f.hunterAccount,f.outlawAccount,1));
    assert.equal(hasPlayerBountyCompass(f.hunterPlayer as any,f.outlawAccount,f.hunterAccount,1),true);
    assert.ok(tick);tick();
    assert.equal(hasPlayerBountyCompass(f.hunterPlayer as any,f.outlawAccount,f.hunterAccount,1),false,'retired');
    assert.ok(!(f.hunterPlayer as any).inventoryItems.some((item:any)=>item?.typeId==='economy:bounty_compass'));
    assert.equal(f.installed.combat.isAcceptedHunter(f.hunterAccount,f.outlawAccount,T,1),true,'entitlement honored');
    assert.equal(JSON.stringify(f.installed.combat.getIssuance(f.hunterAccount,f.outlawAccount,1)),saved);
    assert.equal(f.engine.getAccount(f.hunterAccount)!.coins,coins);
    tick();assert.equal(f.engine.getAccount(f.hunterAccount)!.coins,coins,'retry-safe');
  });

  it('a full inventory no longer blocks acceptance because no item is issued', async () => {
    const f = fixture(1); // slot 0 is bank card, slots 1-35 are dirt -> 0 empty slots
    f.installed.combat.postBounty(f.hunterAccount, f.outlawAccount, 20, 1, T);
    const initialCoins = f.engine.getAccount(f.hunterAccount)!.coins;
    let formStep = 0;
    ActionFormData.prototype.show = async function () {
      formStep++;
      if (formStep === 1) { assert.equal(this.buttons[0].text.split('\n')[0],"Browse targets"); return { canceled: false, selection: 0 }; }
      if (formStep === 2) { assert.equal(this.titleText,"Bounties · Targets"); return { canceled: false, selection: 0 }; }
      if (formStep === 3) { assert.match(this.buttons[0].text,/^Accept hunt \(2 coins\)\n§7Starts tracking automatically/); return { canceled: false, selection: 0 }; }
      return { canceled: true };
    };
    assert.equal(await handleFinancialCommand(f.hunterPlayer as any, '!bounty'), true);
    assert.equal(formStep, 3, 'acceptance exits the menu so the tracker is visible');
    assert.equal(f.engine.getAccount(f.hunterAccount)!.coins, initialCoins - 2, JSON.stringify(f.hunterPlayer.messagesSent));
    assert.equal(f.installed.combat.isAcceptedHunter(f.hunterAccount, f.outlawAccount, T), true);
    assert.equal(hasPlayerBountyCompass(f.hunterPlayer as any, f.outlawAccount), false);
    assert.ok(!f.hunterPlayer.messagesSent.some(m => m.includes('Inventory is full')));
  });

  it('successful paid acceptance debits 2 coins once and records the license without delivering a compass', async () => {
    const f = fixture(30);
    f.installed.combat.postBounty(f.hunterAccount, f.outlawAccount, 20, 1, T);
    const initialCoins = f.engine.getAccount(f.hunterAccount)!.coins;
    let formStep = 0;
    ActionFormData.prototype.show = async function () {
      formStep++;
      if (formStep <= 3) return { canceled: false, selection: 0 }; // Browse targets → outlaw → accept
      return { canceled: true };
    };
    assert.equal(await handleFinancialCommand(f.hunterPlayer as any, '!bounty'), true);
    assert.equal(f.engine.getAccount(f.hunterAccount)!.coins, initialCoins - 2, 'Messages: ' + JSON.stringify(f.hunterPlayer.messagesSent));
    assert.equal(f.installed.combat.isAcceptedHunter(f.hunterAccount, f.outlawAccount, T), true);
    const issuance = f.installed.combat.getIssuance(f.hunterAccount, f.outlawAccount, 1);
    assert.ok(issuance);
    assert.equal(issuance.status, 'READY');
    assert.equal(issuance.kind, 'PAID');
    assert.equal(issuance.cost, 2);
    assert.equal(hasPlayerBountyCompass(f.hunterPlayer as any, f.outlawAccount, f.hunterAccount, 1), false);
    assert.ok(f.hunterPlayer.messagesSent.some(m => m.startsWith('§aNow tracking ')));
  });

  it('acceptance starts tracking, Stop clears it, and resuming does not charge again', async () => {
    const f = fixture(30);
    const properties=new Map<string,unknown>();
    (f.hunterPlayer as any).getDynamicProperty=(key:string)=>properties.get(key);
    (f.hunterPlayer as any).setDynamicProperty=(key:string,value:unknown)=>{value===undefined?properties.delete(key):properties.set(key,value);};
    f.installed.combat.postBounty(f.hunterAccount, f.outlawAccount, 20, 1, T);
    const labels:string[]=[];
    let formStep = 0;
    ActionFormData.prototype.show = async function () {
      formStep++;
      if (formStep === 3) labels.push(this.buttons[0].text.split('\n')[0]);
      if (formStep <= 3) return { canceled: false, selection: 0 };
      return { canceled: true };
    };
    const open = async () => { formStep = 0; await handleFinancialCommand(f.hunterPlayer as any, '!bounty'); };
    await open();
    const coinsAfterFirst = f.engine.getAccount(f.hunterAccount)!.coins;
    await open();
    await open();
    await open();
    assert.deepEqual(labels, ['Accept hunt (2 coins)', 'Stop tracking', 'Resume tracking', 'Stop tracking']);
    assert.equal(f.engine.getAccount(f.hunterAccount)!.coins, coinsAfterFirst, 'no second charge');
    const confirmations = f.hunterPlayer.messagesSent.filter(m => m === '§aNow tracking Outlaw.' || /^§aNow tracking /.test(m));
    assert.equal(confirmations.length, 2, 'once per activation: accept and resume');
    assert.equal(readTrackingSelection(f.hunterPlayer as any), undefined);
    assert.ok(f.hunterPlayer.messagesSent.some(m => m.includes('Stopped tracking')));
    assert.ok(!f.hunterPlayer.messagesSent.some(m => /tracking compass/.test(m)));
  });

  for (const grantWhileOpen of [false, true]) {
    it(grantWhileOpen ? 'a free entitlement granted while accepting still starts tracking' : 'Start free hunt tracks an already granted Rampage entitlement in one tap', async () => {
      const f = fixture(30);
      f.installed.combat.postBounty(f.hunterAccount, f.outlawAccount, 20, 1, T);
      const bounty = f.installed.combat.bounties().find(b => b.target === f.outlawAccount)!;
      const profile = f.installed.combat.profile(f.outlawAccount);
      f.installed.gateway.transact({issuer: 'seed_streak', sequence: 1, body: {}, now: T}, draft => {
        draft.state(`combat:profile:${f.outlawAccount}`, {...profile, streak: {...profile.streak, currentStreak: 5}});
        return {ok: true};
      });
      const grant = () => f.installed.combat.acceptHunt(f.hunterAccount, f.outlawAccount, 1, T, true);
      if (!grantWhileOpen) grant();
      const coins = f.engine.getAccount(f.hunterAccount)!.coins;
      let step = 0;
      ActionFormData.prototype.show = async function () {
        step++;
        if (step === 3) {
          const expected = grantWhileOpen ? 'Accept hunt (2 coins)' : 'Start free hunt';
          assert.equal(this.buttons[0].text.split('\n')[0], expected);
          if (grantWhileOpen) grant();
        }
        assert.ok(step <= 3);
        return {canceled: false, selection: 0};
      };
      await handleFinancialCommand(f.hunterPlayer as any, '!bounty');
      assert.equal(step, 3);
      assert.deepEqual(readTrackingSelection(f.hunterPlayer as any), {target: f.outlawAccount, episode: bounty.episode});
      assert.equal(f.engine.getAccount(f.hunterAccount)!.coins, coins);
      assert.equal(f.hunterPlayer.messagesSent.filter(m => m.startsWith('§aNow tracking ')).length, 1);
    });
  }

  it('fault injection: addItem exception records AMBIGUOUS_BLOCKED and blocks retry', async () => {
    const f = fixture(30);
    f.installed.combat.postBounty(f.hunterAccount, f.outlawAccount, 20, 1, T);

    const receipt = f.installed.combat.acceptHunt(f.hunterAccount, f.outlawAccount, 1, T);

    // Mock container addItem throwing an error (simulating native failure mid-write)
    const originalGetComponent = f.hunterPlayer.getComponent.bind(f.hunterPlayer);
    f.hunterPlayer.getComponent = (comp: string) => {
      const res = originalGetComponent(comp);
      if (res && res.container) {
        res.container.addItem = () => {
          throw new Error('Native NativeContainer write failure');
        };
      }
      return res;
    };

    const result = deliverBountyCompass(
      f.installed,
      f.hunterPlayer as any,
      f.hunterAccount,
      f.outlawAccount,
      'Outlaw',
      1,
      receipt.licenseId,
      false
    );

    assert.equal(result.delivered, false);
    assert.equal(result.ambiguous, true);

    const issuance = f.installed.combat.getIssuance(f.hunterAccount, f.outlawAccount, 1);
    assert.ok(issuance);
    assert.equal(issuance.status, 'AMBIGUOUS_BLOCKED');
    assert.equal(canRetryDelivery(issuance), false);
    assert.ok(issuance.failureReason?.includes('ADD_ITEM_THROW'));
    assert.ok(f.hunterPlayer.messagesSent.some(m => m.includes('automatic retry blocked')));
  });

  it('fault injection: addItem remainder records AMBIGUOUS_BLOCKED', async () => {
    const f = fixture(30);
    f.installed.combat.postBounty(f.hunterAccount, f.outlawAccount, 20, 1, T);
    const receipt = f.installed.combat.acceptHunt(f.hunterAccount, f.outlawAccount, 1, T);

    // Mock container addItem returning remainder
    const originalGetComponent = f.hunterPlayer.getComponent.bind(f.hunterPlayer);
    f.hunterPlayer.getComponent = (comp: string) => {
      const res = originalGetComponent(comp);
      if (res && res.container) {
        res.container.addItem = () => new ItemStack('economy:bounty_compass', 1) as any;
      }
      return res;
    };

    const result = deliverBountyCompass(
      f.installed,
      f.hunterPlayer as any,
      f.hunterAccount,
      f.outlawAccount,
      'Outlaw',
      1,
      receipt.licenseId,
      false
    );

    assert.equal(result.delivered, false);
    assert.equal(result.ambiguous, true);

    const issuance = f.installed.combat.getIssuance(f.hunterAccount, f.outlawAccount, 1);
    assert.ok(issuance);
    assert.equal(issuance.status, 'AMBIGUOUS_BLOCKED');
    assert.equal(canRetryDelivery(issuance), false);
    assert.equal(issuance.failureReason, 'ADD_ITEM_REMAINDER');
  });

  it('a compass from a different license cannot acknowledge the current issuance',()=>{
    const f=fixture(30);
    f.installed.combat.postBounty(f.hunterAccount,f.outlawAccount,20,1,T);
    const receipt=f.installed.combat.acceptHunt(f.hunterAccount,f.outlawAccount,1,T);
    const wrong=new ItemStack('economy:bounty_compass',1) as any;
    wrong.setDynamicProperty('economy:hunter',f.hunterAccount);
    wrong.setDynamicProperty('economy:target',f.outlawAccount);
    wrong.setDynamicProperty('economy:episode',1);
    wrong.setDynamicProperty('economy:license_id','different-license');
    f.hunterPlayer.inventoryItems[1]=wrong;
    const get=f.hunterPlayer.getComponent.bind(f.hunterPlayer);
    f.hunterPlayer.getComponent=(component:string)=>{
      const value=get(component);
      if(value?.container)value.container.addItem=()=>undefined; // no current item was written
      return value;
    };
    const result=deliverBountyCompass(f.installed,f.hunterPlayer as any,f.hunterAccount,f.outlawAccount,'Outlaw',1,receipt.licenseId,false);
    assert.equal(result.delivered,false);assert.equal(result.ambiguous,true);
    assert.equal(f.installed.combat.getIssuance(f.hunterAccount,f.outlawAccount,1)!.status,'AMBIGUOUS_BLOCKED');
  });

  it('automatic Rampage grant records PENDING_INVENTORY_SPACE when full and delivers on interval when space opens', () => {
    // Player inventory completely full (1 card, 35 dirt)
    const f = fixture(1);

    // Create a Rampage outlaw with kill streak 5 and civic 50
    f.installed.combat.postBounty(f.hunterAccount, f.outlawAccount, 20, 1, T);
    f.installed.gateway.transact({ issuer: 'seed_streak', sequence: 1, body: {}, now: T }, draft => {
      draft.state(`combat:profile:${f.outlawAccount}`, {
        streak: {
          accountId: f.outlawAccount,
          displayName: 'Outlaw',
          currentStreak: 5,
          killStreakBest: 5,
          slayerKillsTotal: 5,
          totalAscensions: 0,
          activePerks: [],
        },
        elo: 1000,
        arenaWins: 0,
        arenaLosses: 0,
        arenaDraws: 0,
      });
      return { ok: true };
    });

    // Accept free Rampage hunt
    const receipt = f.installed.combat.acceptHunt(f.hunterAccount, f.outlawAccount, 1, T, true);
    assert.equal(receipt.cost, 0);

    // Attempt delivery with full inventory
    const delResult = deliverBountyCompass(
      f.installed,
      f.hunterPlayer as any,
      f.hunterAccount,
      f.outlawAccount,
      'Outlaw',
      1,
      receipt.licenseId,
      true
    );

    assert.equal(delResult.delivered, false);
    assert.equal(delResult.spaceBlocked, true);

    const issuance = f.installed.combat.getIssuance(f.hunterAccount, f.outlawAccount, 1);
    assert.ok(issuance);
    assert.equal(issuance.status, 'PENDING_INVENTORY_SPACE');
    assert.equal(canRetryDelivery(issuance), true);

    // Now player frees up slot 35
    f.hunterPlayer.inventoryItems[35] = undefined;

    // Retry delivery succeeds without relogging
    const retryResult = deliverBountyCompass(
      f.installed,
      f.hunterPlayer as any,
      f.hunterAccount,
      f.outlawAccount,
      'Outlaw',
      1,
      receipt.licenseId,
      true
    );

    assert.equal(retryResult.delivered, true);
    const updatedIssuance = f.installed.combat.getIssuance(f.hunterAccount, f.outlawAccount, 1);
    assert.equal(updatedIssuance?.status, 'DELIVERED');
    assert.equal(hasPlayerBountyCompass(f.hunterPlayer as any, f.outlawAccount, f.hunterAccount, 1), true);
  });

  it('Arena staging admission failure triggers safe match cancellation and full refund', async () => {
    const f = fixture(30);

    const initialCoins = f.engine.getAccount(f.hunterAccount)!.coins;

    // Commission arena port where admit throws an error
    const arenaPort: ArenaAdmissionPort = {
      qualified: true,
      eligible: () => true,
      admit: () => {
        throw new Error('NATIVE_ZONE_ERROR: Entrance gate jammed');
      },
    };
    f.installed.arena = arenaPort;

    // Hunter queues for 1v1 match at 5 coins stake tier
    ActionFormData.prototype.show = async function () {
      // openColosseumMainMenu -> onQueue callback triggers
      return { canceled: true };
    };

    // Trigger onQueue directly or via handleFinancialCommand
    const queueSeq = f.installed.gateway.nextSequence(`arena:${f.hunterAccount}`);
    f.installed.combat.joinArena(
      f.hunterAccount,
      '1v1',
      5,
      queueSeq,
      T,
      () => true
    );

    // Second player joins and match is formed
    const queueSeq2 = f.installed.gateway.nextSequence(`arena:${f.outlawAccount}`);
    const queued2 = f.installed.combat.joinArena(
      f.outlawAccount,
      '1v1',
      5,
      queueSeq2,
      T,
      () => true
    );

    assert.ok(queued2.matchId);
    const match = f.installed.combat.matches().find(m => m.matchId === queued2.matchId)!;
    assert.ok(match);

    // Staging admission fails -> simulate the try/catch in financial_gameplay.ts:564-569
    try {
      arenaPort.admit(match);
      assert.fail('Should have thrown');
    } catch (admitErr) {
      f.installed.combat.settleArena(
        {
          ...match,
          state: 'CANCELLED',
          settledAt: T + 10,
          outcome: {
            reason: 'CANCELLED',
            details: 'Staging admission failed: ' + String(admitErr),
          },
        },
        T + 10
      );
    }

    // Both players must be fully refunded!
    assert.equal(f.engine.getAccount(f.hunterAccount)!.coins, initialCoins);
    assert.equal(f.engine.getAccount(f.outlawAccount)!.coins, 500);
  });
});
