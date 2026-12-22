import assert from "node:assert/strict";
import { test } from "node:test";
import { system, PlayerPermissionLevel, world } from "@minecraft/server";
import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";
import { openAdminMenu,issueAdminReopenTool } from "../../src/gameplay/admin_ui.js";
import { SessionManager } from "../../src/gameplay/validation.js";
import { createMockPlatform, MockPlayer } from "./mock_minecraft.js";

async function scenario(mode: string) {
  const { platform } = createMockPlatform();
  const player = new MockPlayer(`admin-${mode}`, "Operator", true);
  const originalShow = ActionFormData.prototype.show;
  const originalModal = ModalFormData.prototype.show;
  const originalTimeout = system.runTimeout;
  let calls = 0;
  let waits = 0;
  let mutationForms = 0;
  ActionFormData.prototype.show = async () => {
    calls++;
    if (mode === "throw") throw new Error("Form transport unavailable");
    if (mode === "closed") return { canceled: true, cancelationReason: "UserClosed" } as any;
    if (mode === "response-deop") {
      player.playerPermissionLevel = PlayerPermissionLevel.Member;
      return { canceled: false, selection: 3 } as any;
    }
    if (mode !== "recover" || calls === 1) {
      return { canceled: true, cancelationReason: "UserBusy" } as any;
    }
    return { canceled: false, selection: 12 } as any; // Close
  };
  ModalFormData.prototype.show = async () => {
    mutationForms++;
    return { canceled: true } as any;
  };
  system.runTimeout = (fn: Function) => {
    waits++;
    if (mode === "deop") player.playerPermissionLevel = PlayerPermissionLevel.Member;
    if (mode === "disconnect") player.isValid = false;
    fn();
    return 0;
  };
  try {
    await openAdminMenu(player as any, platform);
    assert.equal(SessionManager.isBusy(player as any), false, "session must always be released");
    return { calls, waits, mutationForms, messages: player.messagesSent };
  } finally {
    ActionFormData.prototype.show = originalShow;
    ModalFormData.prototype.show = originalModal;
    system.runTimeout = originalTimeout;
    SessionManager.release(player as any);
  }
}

test("admin entry retries a busy client and then opens the menu", async () => {
  const r = await scenario("recover");
  assert.equal(r.calls, 2);
  assert.equal(r.waits, 1);
});

test("admin entry respects an intentional close without retrying", async () => {
  const r = await scenario("closed");
  assert.equal(r.calls, 1);
  assert.equal(r.waits, 0);
});

test("admin entry bounds busy retries and reports timeout", async () => {
  const r = await scenario("timeout");
  assert.equal(r.calls, 10);
  assert.equal(r.waits, 9);
  assert.ok(r.messages.some(m => m.includes("UI busy")));
});

test("admin entry stops if operator permission is removed during retry", async () => {
  const r = await scenario("deop");
  assert.equal(r.calls, 1);
  assert.ok(r.messages.some(m => m.includes("Access denied")));
});

test("admin entry releases its session if the player disconnects", async () => {
  const r = await scenario("disconnect");
  assert.equal(r.calls, 1);
});

test("admin entry reports transport errors and releases its session", async () => {
  const r = await scenario("throw");
  assert.ok(r.messages.some(m => m.includes("Could not open")));
});

test("admin entry rechecks permission after the client responds", async () => {
  const r = await scenario("response-deop");
  assert.equal(r.mutationForms, 0);
  assert.ok(r.messages.some(m => m.includes("Access denied")));
});

test("placement survey rejection reports the obstruction and cannot reach placement confirmation", async () => {
  const { platform } = createMockPlatform();
  const player = new MockPlayer("blocked-vault", "Operator", true);
  const show = ActionFormData.prototype.show, modal = ModalFormData.prototype.show;
  let forms = 0, placed = 0;
  ActionFormData.prototype.show = async () => {
    forms++;
    return { canceled: false, selection: forms === 1 ? 1 : forms===2?0:8 } as any;
  };
  ModalFormData.prototype.show = async () => ({ canceled: false, formValues: ["168", "43"] } as any);
  (platform.bank as any).previewPlacement = () => {
    throw new Error("Footprint survey rejected: Vault volume obstructed by minecraft:sand at (168, 61, 43). Manual vault preparation required.");
  };
  (platform.bank as any).place = () => { placed++; };
  try {
    await openAdminMenu(player as any, platform);
    assert.equal(placed, 0);
    assert.equal(forms, 3);
    assert.ok(player.messagesSent.some(m => m.includes("Placement blocked") && m.includes("minecraft:sand") && m.includes("(168, 61, 43)")));
    assert.ok(player.messagesSent.some(m => m.includes("No blocks were changed") && m.includes("aboveground clearance")));
    assert.equal(player.messagesSent.some(m => m.includes("underground vault")), false);
    assert.equal(player.messagesSent.some(m => m.includes("Close chat")), false);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = show; ModalFormData.prototype.show = modal;
  }
});

test("unexpected submenu failure reports the action error instead of telling the operator to close chat", async () => {
  const { platform } = createMockPlatform();
  const player = new MockPlayer("diagnostic-failure", "Operator", true);
  const show = ActionFormData.prototype.show;
  ActionFormData.prototype.show = async () => ({ canceled: false, selection: 0 } as any);
  (platform.engine as any).getDiagnostics = () => { throw new Error("Diagnostics unavailable"); };
  try {
    await openAdminMenu(player as any, platform);
    assert.ok(player.messagesSent.some(m => m.includes("Action failed: Diagnostics unavailable")));
    assert.equal(player.messagesSent.some(m => m.includes("Close chat")), false);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally { ActionFormData.prototype.show = show; }
});

for (const values of [["-100", "-4", "-200"], ["12.5", "4", "200"]]) {
  test(`bank manual registration validates coordinate fields: ${values.join(',')}`, async () => {
    const {platform}=createMockPlatform(),player=new MockPlayer(`bank-${values[0]}`,"Operator",true);
    const show=ActionFormData.prototype.show,modal=ModalFormData.prototype.show;
    let calls=0;const registered:unknown[][]=[];
    ActionFormData.prototype.show=async()=>({canceled:false,selection:++calls<=2?1:8} as any);
    ModalFormData.prototype.show=async()=>({canceled:false,formValues:values} as any);
    (platform.bank as any).register=(_player:unknown,...coords:unknown[])=>registered.push(coords);
    try {
      await openAdminMenu(player as any,platform);
      if(values[0]==='-100') assert.deepEqual(registered,[[-84,-4,-182]]);
      else {assert.equal(registered.length,0);assert.ok(player.messagesSent.some(m=>m.includes('Origin X')&&m.includes('whole number')));}
    } finally {ActionFormData.prototype.show=show;ModalFormData.prototype.show=modal;}
  });
}

test('diagnostics Back returns through a fresh admin session without recursive acquire',async()=>{
 const {platform}=createMockPlatform(),player=new MockPlayer('admin-back','Operator',true);
 const action=ActionFormData.prototype.show;
 const {MessageFormData}=await import('@minecraft/server-ui');
 const message=MessageFormData.prototype.show;
 let shown=0;
 ActionFormData.prototype.show=async function(){return {canceled:false,selection:shown++===0?0:(this as any).buttons.findIndex((b:any)=>b.text==="Close")} as any;};
 MessageFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
 try{await openAdminMenu(player as any,platform);assert.equal(shown,2);assert.equal(SessionManager.isBusy(player as any),false);assert(!player.messagesSent.some(m=>m.includes('already have')));}
 finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=message;}
});
test('setup returns to its category after one saved action and tool resume remembers only the page',async()=>{
 const {platform}=createMockPlatform(),player=new MockPlayer('admin-setup-repeat','Operator',true);
 const action=ActionFormData.prototype.show,modal=ModalFormData.prototype.show;
 let calls=0,registered=0;const titles:string[]=[];
 ActionFormData.prototype.show=async function(){titles.push((this as any).titleText);return {canceled:false,selection:[1,1,8][calls++]??8} as any;};
 ModalFormData.prototype.show=async()=>({canceled:false,formValues:['1','4','2']} as any);
 (platform.bank as any).register=()=>registered++;
 try{
  await openAdminMenu(player as any,platform);assert.equal(registered,1);assert.equal(titles.filter(t=>t.includes('Setup & Commissioning')).length,2);
  calls=2;await openAdminMenu(player as any,platform,true);assert(titles.at(-1)!.includes('Setup & Commissioning'));assert.equal(registered,1,'resume never repeats the confirmed write');
 }finally{ActionFormData.prototype.show=action;ModalFormData.prototype.show=modal;}
});

test('expired admin confirmation cannot mutate or release a replacement session',async()=>{
 const {platform}=createMockPlatform(),player=new MockPlayer('admin-stale','Operator',true);
 const action=ActionFormData.prototype.show,modal=ModalFormData.prototype.show;let updated=0;
 ActionFormData.prototype.show=async()=>({canceled:false,selection:2} as any);
 ModalFormData.prototype.show=async()=>{SessionManager.release(player as any);assert(SessionManager.acquire(player as any,'replacement'));return {canceled:false,formValues:[true]} as any;};
 platform.bank.setMaintenance=()=>{updated++;};
 try{await openAdminMenu(player as any,platform);assert.equal(updated,0);assert.equal(SessionManager.isBusy(player as any),true);}
 finally{SessionManager.release(player as any);ActionFormData.prototype.show=action;ModalFormData.prototype.show=modal;}
});
test('admin tool issues into empty inventory only and refuses members',()=>{
 const player=new MockPlayer('admin-tool','Operator',true);
 issueAdminReopenTool(player as any);assert.equal(player.inventoryItems.filter(item=>item?.typeId==='economy:admin_tool').length,1);
 issueAdminReopenTool(player as any);assert.equal(player.inventoryItems.filter(item=>item?.typeId==='economy:admin_tool').length,1);
 player.playerPermissionLevel=PlayerPermissionLevel.Member;assert.throws(()=>issueAdminReopenTool(player as any),/Operator/);
});

import {handleAdminCliCommand} from '../../src/gameplay/chat_and_commands.js';
test('maintenance rejects misspellings without writing and accepts both explicit settings',()=>{
 const changes:boolean[]=[],platform={bank:{setMaintenance:(_:unknown,enabled:boolean)=>changes.push(enabled)}};
 const run=(arg:string)=>handleAdminCliCommand('admin','maintenance',arg,undefined,undefined,platform as any,{sendMessage:()=>{}} as any);
 run('ENABLE');assert.match(run('enabled').message!,/Usage/);assert.deepEqual(changes,[true]);
 run('disable');assert.deepEqual(changes,[true,false]);
});

test('operator Crown start confirms the Chicago date and rechecks role before saving', async () => {
  for (const revoked of [false,true]) {
    const {platform}=createMockPlatform(), player=new MockPlayer('crown-start','Operator',true);
    const originals=[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show];
    const saved:string[]=[];
    platform.engine.configureCrownCalendar=(_owner,_id,date)=>{saved.push(date);return {ok:true,value:undefined};};
    let seen=0;
    ActionFormData.prototype.show=async function(){
      const text=['Start Crown Auction','Choose first day','Close'][seen++];
      const selection=(this as any).buttons.findIndex((b:any)=>b.text===text);
      return {canceled:selection<0,selection} as any;
    };
    ModalFormData.prototype.show=async()=>({canceled:false,formValues:['2099-02-14']} as any);
    MessageFormData.prototype.show=async function(){
      assert.match((this as any).bodyText,/2099-02-14/);
      if(revoked)player.playerPermissionLevel=PlayerPermissionLevel.Member;
      return {canceled:false,selection:0} as any;
    };
    try {await openAdminMenu(player as any,platform);assert.deepEqual(saved,revoked?[]:['2099-02-14']);}
    finally {[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show]=originals;}
  }
});

test('operator home shows the Grave repair command only while inventory retention is off', async () => {
  const {platform}=createMockPlatform();
  const player=new MockPlayer('retention-op','Operator',true);
  const show=ActionFormData.prototype.show;
  const prior=world.gameRules.keepInventory;
  try {
    for (const enabled of [false,true]) {
      world.gameRules.keepInventory=enabled;
      let shown=false;
      ActionFormData.prototype.show=async function(){
        shown=true;
        assert.equal((this as any).bodyText.includes('/gamerule keepinventory true'), !enabled);
        return {canceled:true} as any;
      };
      await openAdminMenu(player as any,platform);
      assert.equal(shown,true);
    }
  } finally {
    world.gameRules.keepInventory=prior;
    ActionFormData.prototype.show=show;
  }
});
