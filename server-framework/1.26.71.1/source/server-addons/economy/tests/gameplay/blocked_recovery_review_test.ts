import {isRecoveryReady as sharedRecoveryReady} from '../../src/gameplay/recovery_readiness.js';
import {BANK_SETUP_BAYS} from '../../src/runtime/bank_setup_layout.js';
import {writeNativeRegistry} from '../../src/runtime/native_registry_store.js';
import {computeChecksum} from '../../src/core/storage.js';
import test, { describe, it } from "node:test";
import assert from "node:assert/strict";
import { world, PlayerPermissionLevel } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import { reviewBlockedRecovery, isRecoveryReady } from "../../src/gameplay/blocked_recovery_review.js";

const dynamicProperties = new Map<string, string>();
Object.assign(world, {
  getDynamicProperty(key: string) {
    return dynamicProperties.get(key);
  },
  setDynamicProperty(key: string, value: string) {
    dynamicProperties.set(key, value);
  },
});

let nextModalResponse: any = null;
ModalFormData.prototype.show = async function (player: any) {
  if (typeof nextModalResponse === "function") {
    return nextModalResponse(player);
  }
  return nextModalResponse;
};

function createFixture() {
  dynamicProperties.clear();
  const recoveries = new Map<string, any>();
  let maintenance = true;
  let invariantHolds = true;
  let isFrozen = false;
  let corrupted = false;
  let fencedOpIds: string[] = [];

  const engine = {
    reviewCalls: [] as { adminId: string; id: string; action: string }[],
    getDiagnostics: () => ({ invariantHolds }),
    isFrozen: () => isFrozen,
    getLedger: () => ({ corrupted, recoveries }),
    getFencedOpIds: () => fencedOpIds,
    reviewRecoveryIncident(adminId: string, id: string, action: "APPROVE" | "REJECT") {
      engine.reviewCalls.push({ adminId, id, action });
      const rec = recoveries.get(id);
      if (!rec) return { ok: false, error: { message: "Incident not found" } };
      if (action === "APPROVE") {
        if (!rec.escrowSlotKey) return { ok: false, error: { message: "core checks escrowPort.has failed: missing key" } };
        rec.status = "RESOLVED";
        return { ok: true };
      } else {
        rec.status = "WRITTEN_OFF";
        return { ok: true };
      }
    },
  };

  const bank = {
    isMaintenance: () => maintenance,
    getEscrowContainer: (index: number) => {
      if (index >= 0 && index < 80) return { size: 27, index };
      return null;
    },
  };

  const platform = { engine, bank };
  const player = {
    name: "AdminSteve",
    id: "steve-uuid-1",
    isValid: true,
    playerPermissionLevel: PlayerPermissionLevel.Operator,
    messages: [] as string[],
    sendMessage(msg: string) { this.messages.push(msg); },
  };

  recoveries.set("REC-001", {
    recoveryId: "REC-001",
    opId: "OP-42",
    ownerAccountId: "player-bob",
    count: 64,
    escrowSlotKey: "vault_0_slot_5",
    reason: "Network timeout during escrow transfer",
    status: "BLOCKED",
    itemPreview: { typeId: "minecraft:diamond" },
    createdAt: Date.now() - 3600000,
  });

  return {
    platform,
    engine,
    bank,
    player,
    recoveries,
    setMaintenance: (v: boolean) => { maintenance = v; },
    setInvariantHolds: (v: boolean) => { invariantHolds = v; },
    setFrozen: (v: boolean) => { isFrozen = v; },
    setCorrupted: (v: boolean) => { corrupted = v; },
    setFencedOpIds: (v: string[]) => { fencedOpIds = v; },
  };
}

describe("blocked recovery review flow", () => {
  it("aborts when player is not an operator before review", async () => {
    const f = createFixture();
    f.player.playerPermissionLevel = 0;
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
  });

  it("aborts when operator permission is lost after await", async () => {
    const f = createFixture();
    nextModalResponse = (p: any) => {
      p.playerPermissionLevel = 0;
      return { canceled: false, formValues: [1, "Valid external investigation reason over 16 chars", true, true, false] };
    };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
  });

  it("cancels cleanly with zero engine calls when modal is canceled", async () => {
    const f = createFixture();
    nextModalResponse = { canceled: true };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
  });

  it("refuses review when action is not explicitly chosen", async () => {
    const f = createFixture();
    nextModalResponse = { canceled: false, formValues: [0, "Valid external investigation reason over 16 chars", true, true, false] };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
    assert(f.player.messages.some(m => m.includes("explicitly select APPROVE or REJECT")));
  });

  it("refuses review when reason is shorter than 16 characters", async () => {
    const f = createFixture();
    nextModalResponse = { canceled: false, formValues: [1, "too short", true, true, false] };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
    assert(f.player.messages.some(m => m.includes("between 16 and 512")));
  });

  it("refuses review when physical untouched escrow checkbox is false", async () => {
    const f = createFixture();
    nextModalResponse = { canceled: false, formValues: [1, "Valid external investigation reason over 16 chars", false, true, false] };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
    assert(f.player.messages.some(m => m.includes("physical untouched escrow")));
  });

  it("refuses review when duplicate delivery confirmation checkbox is false", async () => {
    const f = createFixture();
    nextModalResponse = { canceled: false, formValues: [1, "Valid external investigation reason over 16 chars", true, false, false] };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
    assert(f.player.messages.some(m => m.includes("no duplicate delivery confirmation")));
  });

  it("refuses REJECT writeoff when irreversible entitlement loss is not confirmed", async () => {
    const f = createFixture();
    nextModalResponse = { canceled: false, formValues: [2, "Valid external investigation reason over 16 chars", true, true, false] };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
    assert(f.player.messages.some(m => m.includes("irreversible entitlement loss")));
  });

  it("refuses APPROVE when escrowSlotKey is empty before any effects", async () => {
    const f = createFixture();
    f.recoveries.get("REC-001").escrowSlotKey = "";
    nextModalResponse = { canceled: false, formValues: [1, "Valid external investigation reason over 16 chars", true, true, false] };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
    assert(f.player.messages.some(m => m.includes("missing or empty escrow slot key")));
    assert.equal(dynamicProperties.get("bank:op_audit_records"), undefined);
  });

  it("refuses review when bank maintenance is off", async () => {
    const f = createFixture();
    f.setMaintenance(false);
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
    assert(f.player.messages.some(m => m.includes("Recovery not ready")));
  });

  it("refuses review when any vault container is unloaded or size !== 27", async () => {
    const f = createFixture();
    f.bank.getEscrowContainer = (i: number) => i === 15 ? null : { size: 27, index: i };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
    assert(f.player.messages.some(m => m.includes("Recovery not ready")));
  });

  it("aborts when incident record changes during await", async () => {
    const f = createFixture();
    nextModalResponse = () => {
      f.recoveries.get("REC-001").count = 999;
      return { canceled: false, formValues: [1, "Valid external investigation reason over 16 chars", true, true, false] };
    };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
    assert(f.player.messages.some(m => m.includes("record was modified or removed")));
  });

  it("refuses action before engine call when audit record write fails", async () => {
    const f = createFixture();
    const origSet = (world as any).setDynamicProperty;
    (world as any).setDynamicProperty = () => { throw new Error("Disk full"); };
    nextModalResponse = { canceled: false, formValues: [1, "Valid external investigation reason over 16 chars", true, true, false] };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 0);
    assert(f.player.messages.some(m => m.includes("Audit write failure")));
    (world as any).setDynamicProperty = origSet;
  });

  it("executes valid APPROVE with actual actor ID and COMMITTED audit", async () => {
    const f = createFixture();
    const reason = "Verified physical vault 0 slot 5 untouched with admin ticket #54321";
    nextModalResponse = { canceled: false, formValues: [1, reason, true, true, false] };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 1);
    assert.deepEqual(f.engine.reviewCalls[0], { adminId: "steve-uuid-1", id: "REC-001", action: "APPROVE" });
    const audits = JSON.parse(dynamicProperties.get("bank:op_audit_records")!);
    assert.equal(audits.length, 2);
    assert.equal(audits[0].status, "ATTEMPTED");
    assert.equal(audits[0].operatorId, "steve-uuid-1");
    assert.equal(audits[0].action, "RECOVERY_APPROVE");
    assert.equal(audits[0].targetId, "REC-001");
    assert.equal(audits[0].reason, reason);
    assert.equal(audits[1].status, "COMMITTED");
    assert.equal(audits[1].action, "RECOVERY_APPROVE");
    assert(f.player.messages.some(m => m.includes("approved")));
  });

  it("executes REJECT without false physical attestations and retains COMMITTED audit", async () => {
    const f = createFixture();
    const reason = "Writeoff confirmed unrecoverable by operator external investigation ticket #8888";
    nextModalResponse = { canceled: false, formValues: [2, reason, false, false, true] };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 1);
    assert.deepEqual(f.engine.reviewCalls[0], { adminId: "steve-uuid-1", id: "REC-001", action: "REJECT" });
    const audits = JSON.parse(dynamicProperties.get("bank:op_audit_records")!);
    assert.equal(audits.length, 2);
    assert.equal(audits[0].action, "RECOVERY_REJECT");
    assert.equal(audits[1].status, "COMMITTED");
    assert(f.player.messages.some(m => m.includes("rejected and written off")));
  });

  it("reports core engine error truthfully without claiming delivered", async () => {
    const f = createFixture();
    f.engine.reviewRecoveryIncident = (adminId: string, id: string, action: string) => {
      f.engine.reviewCalls.push({ adminId, id, action });
      return { ok: false, error: { message: "core checks escrowPort.has failed: slot missing" } };
    };
    const reason = "Attempting recovery approve but escrow slot corrupted upstream";
    nextModalResponse = { canceled: false, formValues: [1, reason, true, true, false] };
    await reviewBlockedRecovery(f.player, f.platform, "REC-001");
    assert.equal(f.engine.reviewCalls.length, 1);
    const audits = JSON.parse(dynamicProperties.get("bank:op_audit_records")!);
    assert.equal(audits.length, 2);
    assert.equal(audits[1].status, "FAILED");
    assert(audits[1].error.includes("escrowPort.has failed"));
    assert(f.player.messages.some(m => m.includes("escrowPort.has failed")));
    assert(!f.player.messages.some(m => m.includes("approved")));
  });
});

test('review readiness validates the actual20or40bay market registry and54slot native pairs instead of requiring obsolete27slot barrels',()=>{
 for(const capacity of [20,40] as const){
  const f=createFixture(),state={origin:{x:0,y:70,z:0},dimension:'minecraft:overworld'},bankId=`bank_${computeChecksum(JSON.stringify({dimension:state.dimension,origin:state.origin}))}`;
  const absolute=(p:{x:number;y:number;z:number})=>({x:p.x,y:p.y+70,z:p.z});
  const registry={version:1,capacity,bankId,dimension:state.dimension,revision:160,phase:'READY',columns:BANK_SETUP_BAYS.slice(0,capacity).map(bay=>({columnId:`column_${bay.bayNumber}`,stallId:bay.stallId,units:bay.units.map(unit=>({...unit,a:absolute(unit.a),b:absolute(unit.b)}))}))};
  writeNativeRegistry('economy:column_setup',registry);
  const units=registry.columns.flatMap(column=>column.units.filter(unit=>unit.role!=='job').map(unit=>{const front=unit.facing===2?{x:0,z:-1}:unit.facing===3?{x:0,z:1}:unit.facing===4?{x:-1,z:0}:{x:1,z:0};const relative=(p:{x:number;y:number;z:number})=>({...p,y:p.y-70}),a=relative(unit.a),b=relative(unit.b);return {unitId:unit.unitId,stallId:column.stallId,a,b,facing:unit.facing,approach:{x:a.x+front.x,y:a.y,z:a.z+front.z},phase:'READY'};}));
  const market:any={version:1,capacity,bankId,dimension:state.dimension,origin:state.origin,layoutHash:computeChecksum(JSON.stringify(units)),phase:'READY',units,columnRegistryHash:computeChecksum(JSON.stringify(registry))};market.checksum=computeChecksum(JSON.stringify(market));writeNativeRegistry('bedrock_econ:bank_storage_registry',market);
  Object.assign(f.engine,{getConfig:()=>({storageBackend:'cow'})});Object.assign(f.bank,{getState:()=>state});let missing=-1;
  f.bank.getEscrowContainer=(index:number)=>index===missing?null:{size:54,index};assert.equal(isRecoveryReady(f.platform),true);f.setFencedOpIds(['native_recovery_intent']);assert.equal(isRecoveryReady(f.platform),false);assert.equal(sharedRecoveryReady(f.platform,true),true,'The operator must be able to inspect and reconcile an actual fence');missing=capacity*3-1;assert.equal(sharedRecoveryReady(f.platform,true),false);f.setFencedOpIds([]);assert.equal(isRecoveryReady(f.platform),false);
  missing=-1;f.bank.getEscrowContainer=(index:number)=>({size:27,index});assert.equal(isRecoveryReady(f.platform),false);
 }
});

test('composite review passes the captured full recovery snapshot and investigation reason through to the authoritative core',async()=>{
 const f=createFixture(),rec=f.recoveries.get('REC-001');rec.escrowSlotKey='';rec.cargo={version:1,name:'Original Pack',components:[{identity:'original',quantity:1,nativeMaxStack:1,preview:{typeId:'minecraft:shield',amount:1}}],pieces:[{component:0,copyId:'copy',escrowSlotKey:'esc_original',count:1,delivered:0,phase:'BLOCKED'}]};
 const captured=JSON.stringify(rec),reason='Verified original shield remains untouched in its exact owned slot';let received:any[]=[];
 (f.engine as any).reviewRecoveryIncident=(...args:any[])=>{received=args;return {ok:true};};nextModalResponse={canceled:false,formValues:[1,reason,true,true,false]};await reviewBlockedRecovery(f.player,f.platform,'REC-001');assert.equal(received[1],'REC-001');assert.equal(received[2],'APPROVE');assert.equal(received[3],reason);assert.equal(received[4],captured);
});
