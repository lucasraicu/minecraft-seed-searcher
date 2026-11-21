import {system,ScriptEventSource} from '@minecraft/server';
import {computeChecksum} from '../core/storage.js';
import type {BankState, BankLayoutConfig} from './bank.js';
import {organizedBankSetupReady} from './bank_setup.js';
import {storefrontBindings,storefrontSlots} from './storefronts.js';

export interface NormalizedBankFixtures {
  stalls: Array<{ x: number; y: number; z: number; typeId: string }>;
  boards: Array<{ x: number; y: number; z: number; typeId: string }>;
}

export const ALLOWED_BANK_BOARD_IDS = [
  'economy:market_board',
  'economy:wealth_board',
  'economy:job_board',
  'economy:lottery_terminal',
  'minecraft:cartography_table',
  'minecraft:lectern',
  'minecraft:frame',
  'minecraft:glow_frame'
  ,'minecraft:birch_shelf'
] as const;

interface ZoneAcknowledgementRecord {
  landclaim?: number;
  landclaimFixtureHash?: string;
  grave?: number;
  expectedFixtureHash?: string;
  invalidLayout?: boolean;
}

const acknowledgements = new Map<string, ZoneAcknowledgementRecord>();
let installed = false;

export function bankZoneId(state: BankState): string {
  return computeChecksum(JSON.stringify([state.dimension, state.origin, state.bounds]));
}

export function normalizeBankFixtures(
  state: BankState,
  layout?: BankLayoutConfig
): { fixtures: NormalizedBankFixtures; fixtureHash: string } | undefined {
  if (!layout) return undefined;

  const stalls: Array<{ x: number; y: number; z: number; typeId: string }> = [];
  const seenStalls = new Set<string>();
  let placedCounters:Array<{x:number;y:number;z:number;blockType:string}>|undefined;
  let linkedShelves:Array<{x:number;y:number;z:number;typeId:string}>=[];
  try{
    if(organizedBankSetupReady(state)){
      const bindings=storefrontBindings(state),slots=storefrontSlots(state);
      const relative=(p:{x:number;y:number;z:number})=>({x:p.x-state.origin.x,y:p.y-state.origin.y,z:p.z-state.origin.z});
      placedCounters=bindings.map(b=>({...relative(slots.find(s=>s.slotId===b.slotId)!.counter),blockType:'economy:market_stall'}));
      linkedShelves=bindings.map(b=>({...relative(slots.find(s=>s.slotId===b.slotId)!.shelf),typeId:'minecraft:birch_shelf'}));
    }
  }catch{return undefined;}

  for (const s of placedCounters??layout.shulkers??[]) {
    if (!Number.isSafeInteger(s.x) || !Number.isSafeInteger(s.y) || !Number.isSafeInteger(s.z)) return undefined;
    const ax = state.origin.x + s.x;
    const ay = state.origin.y + s.y;
    const az = state.origin.z + s.z;
    if (
      ax < state.bounds.min.x || ax > state.bounds.max.x ||
      ay < state.bounds.min.y || ay > state.bounds.max.y ||
      az < state.bounds.min.z || az > state.bounds.max.z
    ) {
      return undefined;
    }
    const typeId = s.blockType ?? (layout.layoutVersion === 2 ? 'economy:market_stall' : 'minecraft:yellow_shulker_box');
    if (layout.layoutVersion === 2) {
      if (typeId !== 'economy:market_stall') return undefined;
    } else {
      if (typeof typeId !== 'string' || !typeId.includes('shulker_box')) return undefined;
    }
    const key = `${s.x},${s.y},${s.z}`;
    if (seenStalls.has(key)) return undefined;
    seenStalls.add(key);
    stalls.push({ x: s.x, y: s.y, z: s.z, typeId });
  }

  if (stalls.length > 20) return undefined;

  const boards: Array<{ x: number; y: number; z: number; typeId: string }> = [];
  const seenBoards = new Set<string>();

  for (const t of [...layout.terminals??[],...linkedShelves]) {
    if (!ALLOWED_BANK_BOARD_IDS.includes(t.typeId as any)) continue;
    if (!Number.isSafeInteger(t.x) || !Number.isSafeInteger(t.y) || !Number.isSafeInteger(t.z)) return undefined;
    const ax = state.origin.x + t.x;
    const ay = state.origin.y + t.y;
    const az = state.origin.z + t.z;
    if (
      ax < state.bounds.min.x || ax > state.bounds.max.x ||
      ay < state.bounds.min.y || ay > state.bounds.max.y ||
      az < state.bounds.min.z || az > state.bounds.max.z
    ) {
      return undefined;
    }
    const key = `${t.x},${t.y},${t.z}`;
    if (seenBoards.has(key)) return undefined;
    seenBoards.add(key);
    boards.push({ x: t.x, y: t.y, z: t.z, typeId: t.typeId });
  }

  if (boards.length > 160) return undefined;

  stalls.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);
  boards.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);

  const fixtures: NormalizedBankFixtures = { stalls, boards };
  const fixtureHash = computeChecksum(JSON.stringify(fixtures));
  return { fixtures, fixtureHash };
}

export function installBankProtectionBridge(): void {
  if (installed) return;
  installed = true;
  system.afterEvents.scriptEventReceive.subscribe(event => {
    if (event.id !== 'economy:bank_protection_ack' || event.sourceType !== ScriptEventSource.Server || event.sourceEntity || event.sourceBlock) return;
    try {
      const data = JSON.parse(event.message);
      if (data.version !== 1 || !['landclaim', 'grave'].includes(data.addon) || typeof data.zoneId !== 'string' || typeof data.ready !== 'boolean') return;
      const record = acknowledgements.get(data.zoneId);
      if (!record) return;

      if (!data.ready) {
        if (data.addon === 'landclaim') {
          delete record.landclaim;
          delete record.landclaimFixtureHash;
        } else {
          delete record.grave;
        }
        return;
      }

      if (data.addon === 'grave') {
        record.grave = Date.now();
        return;
      }

      if (data.addon === 'landclaim') {
        if (record.invalidLayout) return;
        if (record.expectedFixtureHash) {
          if (typeof data.fixtureHash !== 'string' || !data.fixtureHash || data.fixtureHash !== record.expectedFixtureHash) {
            return;
          }
          record.landclaimFixtureHash = data.fixtureHash;
          record.landclaim = Date.now();
          return;
        }

        if (typeof data.fixtureHash === 'string' && data.fixtureHash) {
          record.landclaimFixtureHash = data.fixtureHash;
        }
        record.landclaim = Date.now();
      }
    } catch (_) {}
  });
}

export function requestBankProtection(state: BankState, createClaim = false, layout?: BankLayoutConfig): void {
  installBankProtectionBridge();
  const zoneId = bankZoneId(state);
  let record = acknowledgements.get(zoneId);
  if (!record) {
    record = {};
    acknowledgements.set(zoneId, record);
  }

  const payload: any = {
    version: 1,
    zoneId,
    dimension: state.dimension,
    bounds: state.bounds,
    origin: state.origin,
    createClaim
  };

  if (layout) {
    const normalized = normalizeBankFixtures(state, layout);
    if (!normalized) {
      delete record.landclaim;
      delete record.landclaimFixtureHash;
      delete record.expectedFixtureHash;
      record.invalidLayout = true;
      return;
    }

    record.invalidLayout = false;
    if (record.expectedFixtureHash !== normalized.fixtureHash) {
      record.expectedFixtureHash = normalized.fixtureHash;
      delete record.landclaim;
      delete record.landclaimFixtureHash;
    }

    payload.fixtureHash = normalized.fixtureHash;
    payload.fixtures = normalized.fixtures;
  } else {
    delete record.invalidLayout;
  }

  system.sendScriptEvent('economy:bank_protection', JSON.stringify(payload));
}

export function bankProtectionReady(state: BankState, layout?: BankLayoutConfig): boolean {
  const zoneId = bankZoneId(state);
  const a = acknowledgements.get(zoneId);
  if (!a || a.invalidLayout) return false;

  const now = Date.now();
  const cutoff = now - 90000;

  if (a.grave === undefined || a.grave <= cutoff || a.grave > now) return false;
  if (a.landclaim === undefined || a.landclaim <= cutoff || a.landclaim > now) return false;

  if (layout) {
    const normalized = normalizeBankFixtures(state, layout);
    if (!normalized) return false;
    if (a.landclaimFixtureHash !== normalized.fixtureHash) {
      return false;
    }
  } else if (a.expectedFixtureHash) {
    if (a.landclaimFixtureHash !== a.expectedFixtureHash) return false;
  }

  return true;
}

export function invalidateBankProtection(state?: BankState): void {
  if (state) acknowledgements.delete(bankZoneId(state));
  else acknowledgements.clear();
}
