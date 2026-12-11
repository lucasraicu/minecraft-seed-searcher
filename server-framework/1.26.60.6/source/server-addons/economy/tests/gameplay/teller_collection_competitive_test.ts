import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import {
  EnchantmentTypes,
  EquipmentSlot,
  ItemStack,
  MockBankRuntime,
  MockEscrowPort,
  MockInventoryPort,
  MockPlayer,
  MockStoragePort,
  Potions,
  system,
  world,
  type MockItemStack,
} from './mock_minecraft.js';
import { CROWN_LOTS } from '../../src/core/auction_calendar.js';
import { CombatTrophies } from '../../src/core/combat_trophies.js';
import { queueTrophy } from '../../src/core/combat_trophies.js';
import { EconomyEngine } from '../../src/core/engine.js';
import type { InventoryPort } from '../../src/core/ports.js';
import { DEFAULT_ECONOMY_CONFIG } from '../../src/core/types.js';
import { queueHuntingCache, WeeklyHuntingCaches } from '../../src/core/weekly_cache.js';
import { BANK_CARD_OWNER_PROPERTY } from '../../src/gameplay/bank_access.js';
import { crownFinancePort } from '../../src/gameplay/crown_finance_adapter.js';
import {
  getInstalledForTesting,
  installFinancialGameplay,
  resetFinancialGameplayForTesting,
} from '../../src/gameplay/financial_gameplay.js';
import { listCompetitiveCollectionTargets } from '../../src/gameplay/teller_collection_competitive.js';
import type { EconomyPlatform } from '../../src/gameplay/types.js';

type CompetitiveContext = Parameters<typeof listCompetitiveCollectionTargets>[0];

// Monday 2026-01-05 18:00 UTC (noon Chicago, outside Saturday roster lock).
const FIXED_NOW = Date.UTC(2026, 0, 5, 18, 0, 0);

const itemLore = new WeakMap<ItemStack, string[]>();
const itemDynProps = new WeakMap<ItemStack, Map<string, unknown>>();
const itemEnchants = new WeakMap<ItemStack, Array<{ type: { id: string }; level: number }>>();
const itemPotion = new WeakMap<ItemStack, { potionEffectType: { id: string; durationTicks: number }; potionDeliveryType: { id: string } }>();
const itemBundleSlots = new WeakMap<ItemStack, Array<ItemStack | undefined>>();

const origGetLore = (ItemStack.prototype as any).getLore;
const origSetLore = (ItemStack.prototype as any).setLore;
const origGetDP = (ItemStack.prototype as any).getDynamicProperty;
const origSetDP = (ItemStack.prototype as any).setDynamicProperty;
const origGetDPIds = (ItemStack.prototype as any).getDynamicPropertyIds;
const origGetCanDestroy = (ItemStack.prototype as any).getCanDestroy;
const origGetCanPlaceOn = (ItemStack.prototype as any).getCanPlaceOn;
const origGetTags = (ItemStack.prototype as any).getTags;
const origClone = (ItemStack.prototype as any).clone;
const origGetComponent = ItemStack.prototype.getComponent;
const origEnchantGet = EnchantmentTypes.get;
const origPotionResolve = Potions.resolve;
const origPotionEffect = Potions.getEffectType;
const origGetAllPlayers = world.getAllPlayers;
const origScoreboard = (world as any).scoreboard;

function installNativeItemSupport(): void {
  const proto = ItemStack.prototype as any;
  proto.getLore = function () {
    return [...(itemLore.get(this) ?? [])];
  };
  proto.setLore = function (lines: string[]) {
    itemLore.set(this, [...lines]);
  };
  proto.getDynamicProperty = function (key: string) {
    return itemDynProps.get(this)?.get(key);
  };
  proto.setDynamicProperty = function (key: string, value: unknown) {
    let map = itemDynProps.get(this);
    if (!map) {
      map = new Map();
      itemDynProps.set(this, map);
    }
    if (value === undefined) map.delete(key);
    else map.set(key, value);
    if (this.typeId === 'economy:hunting_cache') this.maxAmount = 1;
  };
  proto.getDynamicPropertyIds = function () {
    return [...(itemDynProps.get(this)?.keys() ?? [])];
  };
  proto.getCanDestroy = () => [];
  proto.getCanPlaceOn = () => [];
  proto.getTags = () => [];
  proto.clone = function () {
    const copy = new ItemStack(this.typeId, this.amount);
    copy.nameTag = this.nameTag;
    copy.lockMode = this.lockMode;
    copy.keepOnDeath = this.keepOnDeath;
    copy.maxAmount = this.typeId === 'economy:hunting_cache' ? 1 : this.maxAmount;
    const lore = itemLore.get(this);
    if (lore) itemLore.set(copy, [...lore]);
    const dps = itemDynProps.get(this);
    if (dps) itemDynProps.set(copy, new Map(dps));
    const ench = itemEnchants.get(this);
    if (ench) itemEnchants.set(copy, ench.map(e => ({ type: { id: e.type.id }, level: e.level })));
    const pot = itemPotion.get(this);
    if (pot) itemPotion.set(copy, { potionEffectType: { ...pot.potionEffectType }, potionDeliveryType: { ...pot.potionDeliveryType } });
    const bundle = itemBundleSlots.get(this);
    if (bundle) itemBundleSlots.set(copy, bundle.map(s => (s ? (s as any).clone() : undefined)));
    return copy;
  };
  proto.getComponent = function (id: string) {
    if (id === 'durability' || id === 'minecraft:durability') {
      if (/^minecraft:(shield|diamond_pickaxe|fishing_rod|bow|diamond_boots|trident|wolf_armor|diamond_helmet|diamond_sword)$/.test(this.typeId)) {
        return { damage: 0 };
      }
      return undefined;
    }
    if (id === 'enchantable' || id === 'minecraft:enchantable') {
      let list = itemEnchants.get(this);
      if (!list) {
        list = [];
        itemEnchants.set(this, list);
      }
      return {
        getEnchantments: () => [...list!],
        addEnchantment: (entry: { type: { id: string }; level: number }) => {
          list!.push({ type: { id: entry.type.id }, level: entry.level });
        },
      };
    }
    if (id === 'potion' || id === 'minecraft:potion') {
      return itemPotion.get(this);
    }
    if (id === 'minecraft:inventory' && this.typeId === 'minecraft:bundle') {
      let slots = itemBundleSlots.get(this);
      if (!slots) {
        slots = new Array(64).fill(undefined);
        itemBundleSlots.set(this, slots);
      }
      return {
        container: {
          size: 64,
          getItem: (slot: number) => slots![slot],
          addItem: (stack: ItemStack) => {
            for (let i = 0; i < slots!.length; i++) {
              if (!slots![i]) {
                slots![i] = stack;
                return undefined;
              }
            }
            return stack;
          },
        },
      };
    }
    return undefined;
  };

  EnchantmentTypes.get = (id: string) => ({ id: id.startsWith('minecraft:') ? id : `minecraft:${id}` }) as any;
  Potions.getEffectType = ((id: string) => ({
    id: id.startsWith('minecraft:') ? id : `minecraft:${id}`,
    durationTicks: id.includes('weakness') ? 1800 : 3600,
  })) as any;
  Potions.resolve = ((effect: any, delivery: any) => {
    const isSplash = String(delivery).toLowerCase().includes('splash');
    const eff = typeof effect === 'string' ? (Potions as any).getEffectType(effect) : effect;
    const stack = new ItemStack(isSplash ? 'minecraft:splash_potion' : 'minecraft:potion', 1);
    itemPotion.set(stack, {
      potionEffectType: eff,
      potionDeliveryType: { id: isSplash ? 'minecraft:thrown_splash' : 'minecraft:consume' },
    });
    return stack;
  }) as any;
  (world as any).scoreboard = {
    getObjective: () => ({ setScore: () => {}, getScore: () => 1, getScores: () => [] }),
    addObjective: () => ({ setScore: () => {}, getScore: () => 1, getScores: () => [] }),
  };
}

function restoreNativeItemSupport(): void {
  const proto = ItemStack.prototype as any;
  proto.getLore = origGetLore;
  proto.setLore = origSetLore;
  proto.getDynamicProperty = origGetDP;
  proto.setDynamicProperty = origSetDP;
  proto.getDynamicPropertyIds = origGetDPIds;
  proto.getCanDestroy = origGetCanDestroy;
  proto.getCanPlaceOn = origGetCanPlaceOn;
  proto.getTags = origGetTags;
  proto.clone = origClone;
  proto.getComponent = origGetComponent;
  EnchantmentTypes.get = origEnchantGet;
  Potions.resolve = origPotionResolve;
  Potions.getEffectType = origPotionEffect;
  world.getAllPlayers = origGetAllPlayers;
  (world as any).scoreboard = origScoreboard;
}

class TestPlayer extends MockPlayer {
  public offhandItem: any = undefined;
  public customContainer: any = undefined;

  public hasTag(_tag: string): boolean {
    return false;
  }

  public getComponent(comp: string): any {
    if (comp === 'minecraft:equippable') {
      return {
        getEquipment: (slot: EquipmentSlot) => (slot === EquipmentSlot.Offhand ? this.offhandItem : undefined),
        setEquipment: (slot: EquipmentSlot, item: any) => {
          if (slot === EquipmentSlot.Offhand) this.offhandItem = item;
        },
      };
    }
    if (comp === 'minecraft:inventory' && this.customContainer) {
      return { container: this.customContainer };
    }
    return super.getComponent(comp);
  }
}

function makeBankCard(accountId: string): ItemStack {
  const card = new ItemStack('economy:bank_card', 1);
  (card as any).setDynamicProperty(BANK_CARD_OWNER_PROPERTY, accountId);
  return card;
}

function fillInventoryExcept(player: TestPlayer, emptySlots: number): void {
  const total = player.inventoryItems.length;
  const keepEmpty = Math.max(0, Math.min(total, emptySlots));
  for (let i = 0; i < total; i++) {
    player.inventoryItems[i] = i < total - keepEmpty ? ({ typeId: 'minecraft:stone', amount: 64 } as MockItemStack) : undefined;
  }
}

function createHarness(options: {
  auctionQualified?: boolean;
  cacheQualified?: boolean;
  installGameplay?: boolean;
  deathProducer?: boolean;
} = {}) {
  installNativeItemSupport();
  const storage = new MockStoragePort();
  const escrow = new MockEscrowPort();
  const inventory = new MockInventoryPort();
  const engine = new EconomyEngine<MockItemStack>(
    storage,
    escrow,
    inventory as unknown as InventoryPort<MockItemStack>,
    { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' }
  );
  assert.equal(engine.initialize().ok, true);
  assert.equal(
    engine.commissionBank('op', { x: 0, y: 64, z: 0 }, { min: { x: -16, y: 64, z: -18 }, max: { x: 16, y: 95, z: 18 } }, 'hash', 'minecraft:overworld').ok,
    true
  );

  const bank = new MockBankRuntime();
  let auctionQualified = options.auctionQualified ?? true;
  let cacheQualified = options.cacheQualified ?? true;

  const players: TestPlayer[] = [];
  world.getAllPlayers = () => players as any[];

  const platform: EconomyPlatform = {
    engine: engine as any,
    inventory: inventory as any,
    account: (player) => `acc_${player.id}`,
    bank,
    status: () => 'Active',
    isNativeAuctionDeliveryQualified: () => auctionQualified,
    isNativeHuntingCacheQualified: () => cacheQualified,
  };

  if (options.installGameplay !== false) {
    installFinancialGameplay(platform);
    const installed = getInstalledForTesting()!;
    installed.deathProducer = options.deathProducer ?? true;
  }

  const addPlayer = (id: string, name: string, activateCard = true, carryCard = true) => {
    const p = new TestPlayer(id, name);
    const acc = platform.account(p);
    engine.getOrCreateAccount(acc, name);
    if (activateCard) assert.equal(engine.activateBankCard(acc).ok, true);
    if (carryCard) p.offhandItem = makeBankCard(acc);
    players.push(p);
    return { player: p, account: acc };
  };

  return {
    engine,
    bank,
    platform,
    players,
    addPlayer,
    setAuctionQualified: (v: boolean) => {
      auctionQualified = v;
    },
    setCacheQualified: (v: boolean) => {
      cacheQualified = v;
    },
  };
}

function addCrownClaim(engine: EconomyEngine<any>, id: string, winnerAccountId: string, day: number, winningBidAmount = 50): void {
  const auctionId = `auction_${id}`;
  engine.getLedger().auctions.set(auctionId, {
    id: auctionId,
    recordType: 'AUCTION',
    calendarId: 'cal_1',
    day,
    startEpochMs: FIXED_NOW - 100_000,
    scheduledEndEpochMs: FIXED_NOW - 10_000,
    endEpochMs: FIXED_NOW - 10_000,
    extensionsCount: 0,
    revision: 2,
    currentBid: winningBidAmount,
    highBidderAccountId: winnerAccountId,
    status: 'SETTLED',
    settledAt: FIXED_NOW,
  });
  engine.getLedger().auctionClaims.set(id, {
    id,
    recordType: 'AUCTION_CLAIM',
    auctionId,
    winnerAccountId,
    day,
    winningBidAmount,
    settledAt: FIXED_NOW,
    status: 'PENDING',
    catalogVersion: 1,
    rewardSpec: JSON.stringify(CROWN_LOTS[day - 1]),
  });
}

afterEach(() => {
  resetFinancialGameplayForTesting();
  restoreNativeItemSupport();
});

test('listCompetitiveCollectionTargets validates context, card/access fencing, and installed platform isolation', async () => {
  const h = createHarness();
  const { player, account } = h.addPlayer('p1', 'Alice');
  const other = h.addPlayer('p2', 'Bob');
  addCrownClaim(h.engine, 'claim_alice', account, 7);
  addCrownClaim(h.engine, 'claim_bob', other.account, 7);

  const state = getInstalledForTesting()!;
  const teamId = state.teams.create(account, 'Wolves', 'WLV', 1, FIXED_NOW).teamId;
  state.gateway.transact(
    { issuer: 'test:init', sequence: 1, body: { k: 1 }, now: FIXED_NOW },
    draft => {
      queueHuntingCache(draft, {
        weekKey: '2026-01-05',
        teamId,
        teamName: 'Wolves',
        leader: account,
        members: [account],
        createdAt: FIXED_NOW,
        format: 'TEAM_CHEST',
      });
      queueTrophy(draft, {
        key: 'trophy:1',
        poster: account,
        target: other.account,
        hunter: account,
        streak: 3,
        timestamp: FIXED_NOW,
      });
      return true;
    }
  );

  // Invalid context or mismatched account yields no targets.
  assert.deepEqual(listCompetitiveCollectionTargets({ player, platform: h.platform, account, valid: () => false }), []);
  assert.deepEqual(listCompetitiveCollectionTargets({ player, platform: h.platform, account: other.account, valid: () => true }), []);

  // Different platform instance must not expose installed caches/trophies from another platform.
  const otherPlatform: EconomyPlatform = { ...h.platform };
  const crossTargets = listCompetitiveCollectionTargets({ player, platform: otherPlatform, account, valid: () => true });
  assert.deepEqual(crossTargets.map(t => t.kind), ['auction']);

  // Valid installed platform lists all three groups for Alice only.
  let valid = true;
  const ctx: CompetitiveContext = { player, platform: h.platform, account, valid: () => valid };
  const targets = listCompetitiveCollectionTargets(ctx);
  assert.deepEqual(targets.map(t => t.kind), ['auction', 'cache', 'trophy']);
  assert.equal(targets[0].quantity, 1);
  assert.equal(targets[1].quantity, 1);
  assert.equal(targets[2].quantity, 1);

  // Losing context.valid() before collect() stops all writes with access-lost.
  valid = false;
  assert.deepEqual(await targets[0].collect(), { status: 'access-lost', delivered: 0 });
  assert.deepEqual(await targets[1].collect(), { status: 'access-lost', delivered: 0 });
  assert.deepEqual(await targets[2].collect(), { status: 'access-lost', delivered: 0 });
  assert.equal(h.engine.getLedger().auctionClaims.get('claim_alice')?.status, 'PENDING');
  assert.equal(new WeeklyHuntingCaches(state.gateway).record(`competition:cache:2026-01-05:${teamId}`).status, 'PENDING');
  assert.equal(new CombatTrophies(state.gateway).records(account)[0].status, 'PENDING');

  // Losing Server Card before collect() also returns access-lost.
  valid = true;
  player.offhandItem = undefined;
  assert.deepEqual(await targets[0].collect(), { status: 'access-lost', delivered: 0 });
  assert.deepEqual(await targets[1].collect(), { status: 'access-lost', delivered: 0 });
  assert.deepEqual(await targets[2].collect(), { status: 'access-lost', delivered: 0 });
});

test('Crown winnings: card activation, qualification wait, partial nonfitting group, stale, and held/replay safety', async () => {
  const h = createHarness({ auctionQualified: false });
  const { player, account } = h.addPlayer('p1', 'Alice', false, false);
  addCrownClaim(h.engine, 'c_day3', account, 3); // ITEMS: 2 slots (horse armor + saddle)
  addCrownClaim(h.engine, 'c_day6', account, 6); // BUNDLE: 1 slot (Enchanting Bundle)

  const ctx: CompetitiveContext = { player, platform: h.platform, account, valid: () => true };

  // Unactivated / missing card -> access-lost, claim stays PENDING.
  let auction = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'auction')!;
  assert.equal(auction.quantity, 2);
  assert.deepEqual(await auction.collect(), { status: 'access-lost', delivered: 0 });

  // Activate + carry card, but native auction qualification is false -> waiting & no intent written.
  assert.equal(h.engine.activateBankCard(account).ok, true);
  player.offhandItem = makeBankCard(account);
  assert.deepEqual(await auction.collect(), { status: 'waiting', delivered: 0 });
  assert.equal(h.engine.getLedger().auctionClaims.get('c_day3')?.operationId, undefined);

  // Qualify native delivery, leave only 1 empty inventory slot -> Day 3 (2 slots) waits, Day 6 bundle (1 slot) delivers -> partial!
  h.setAuctionQualified(true);
  fillInventoryExcept(player, 1);
  assert.deepEqual(await auction.collect(), { status: 'partial', delivered: 1 });
  assert.equal(h.engine.getLedger().auctionClaims.get('c_day3')?.status, 'PENDING');
  assert.equal(h.engine.getLedger().auctionClaims.get('c_day3')?.operationId, undefined);
  assert.equal(h.engine.getLedger().auctionClaims.get('c_day6')?.status, 'CLAIMED');
  assert.equal(player.inventoryItems[35]?.typeId, 'minecraft:bundle');

  // Replaying the old target quote must return stale and never duplicate Day 6.
  assert.deepEqual(await auction.collect(), { status: 'stale', delivered: 0 });

  // Re-list quotes only Day 3; concurrent claim via crownFinancePort makes the quote stale.
  auction = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'auction')!;
  assert.equal(auction.quantity, 1);
  fillInventoryExcept(player, 3);
  const directPort = crownFinancePort(player, h.platform, () => true);
  assert.equal(directPort.claim({ accountId: account, claimId: 'c_day3', expectedRevision: 1 }).ok, true);
  assert.deepEqual(await auction.collect(), { status: 'stale', delivered: 0 });

  // Ambiguous native write on Day 1 -> BLOCKED -> held, stops further writes, and replay never retries.
  addCrownClaim(h.engine, 'c_day1', account, 1);
  addCrownClaim(h.engine, 'c_day7', account, 7);
  auction = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'auction')!;
  assert.equal(auction.quantity, 2);

  const realContainer = player.getComponent('minecraft:inventory')!.container;
  let setCalls = 0;
  player.customContainer = {
    size: realContainer.size,
    getItem: (slot: number) => realContainer.getItem(slot),
    setItem: (slot: number, item: any) => {
      setCalls++;
      if (setCalls === 1) throw new Error('Simulated ambiguous write');
      realContainer.setItem(slot, item);
    },
  };
  assert.deepEqual(await auction.collect(), { status: 'held', delivered: 0 });
  assert.equal(h.engine.getLedger().auctionClaims.get('c_day1')?.status, 'BLOCKED');
  // c_day7 must remain untouched because writes stopped on uncertain result.
  assert.equal(h.engine.getLedger().auctionClaims.get('c_day7')?.status, 'PENDING');
  assert.equal(setCalls, 1);

  // Re-listing omits BLOCKED c_day1 and only offers PENDING c_day7; account remains fenced until operator review, so collecting returns access-lost.
  assert.deepEqual(await auction.collect(), { status: 'held', delivered: 0 });
  assert.equal(setCalls, 1);
  player.customContainer = undefined;
  const freshAuction = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'auction')!;
  assert.equal(freshAuction.quantity, 1);
  assert.deepEqual(await freshAuction.collect(), { status: 'access-lost', delivered: 0 });
  assert.equal(h.engine.getLedger().auctionClaims.get('c_day7')?.status, 'PENDING');
});

test('Hunting Caches: team roles, operator reassignment, 1-slot vs 19-slot partial/waiting, and held safety', async () => {
  const h = createHarness({ cacheQualified: false });
  const leader = h.addPlayer('p1', 'Leader');
  const officer = h.addPlayer('p2', 'Officer');
  const member = h.addPlayer('p3', 'Member');
  const state = getInstalledForTesting()!;

  const teamId = state.teams.create(leader.account, 'Hunters', 'HNT', 1, FIXED_NOW).teamId;
  state.teams.invite(leader.account, officer.account, 2, FIXED_NOW);
  state.teams.join(officer.account, teamId, 1, FIXED_NOW);
  state.teams.setRole(leader.account, officer.account, 'OFFICER', 2, 3, FIXED_NOW);
  state.teams.invite(leader.account, member.account, 4, FIXED_NOW);
  state.teams.join(member.account, teamId, 1, FIXED_NOW);

  state.gateway.transact(
    { issuer: 'test:caches', sequence: 1, body: { setup: true }, now: FIXED_NOW },
    draft => {
      // Legacy 19-slot cache initially owned by leader.
      queueHuntingCache(draft, {
        weekKey: '2026-01-05',
        teamId,
        teamName: 'Hunters',
        leader: leader.account,
        members: [leader.account, officer.account, member.account],
        createdAt: FIXED_NOW,
      });
      // Team chest 1-slot cache (collectible by any officer/owner).
      queueHuntingCache(draft, {
        weekKey: '2026-01-12',
        teamId,
        teamName: 'Hunters',
        leader: leader.account,
        members: [leader.account, officer.account, member.account],
        createdAt: FIXED_NOW + 1000,
        format: 'TEAM_CHEST',
      });
      return true;
    }
  );

  // Plain member sees neither cache.
  assert.deepEqual(
    listCompetitiveCollectionTargets({ player: member.player, platform: h.platform, account: member.account, valid: () => true }),
    []
  );

  // Officer sees only the TEAM_CHEST cache; if demoted to MEMBER before collect(), quote is stale.
  const officerCtx: CompetitiveContext = { player: officer.player, platform: h.platform, account: officer.account, valid: () => true };
  const officerTarget = listCompetitiveCollectionTargets(officerCtx).find(t => t.kind === 'cache')!;
  assert.equal(officerTarget.quantity, 1);
  const currentTeam = state.teams.team(teamId)!;
  state.teams.setRole(leader.account, officer.account, 'MEMBER', currentTeam.revision, 5, FIXED_NOW);
  assert.deepEqual(await officerTarget.collect(), { status: 'stale', delivered: 0 });

  // Leader sees both legacy (19-slot) and TEAM_CHEST (1-slot). Unqualified -> unavailable (distinct from no space).
  const leaderCtx: CompetitiveContext = { player: leader.player, platform: h.platform, account: leader.account, valid: () => true };
  let leaderTarget = listCompetitiveCollectionTargets(leaderCtx).find(t => t.kind === 'cache')!;
  assert.equal(leaderTarget.quantity, 2);
  assert.deepEqual(await leaderTarget.collect(), { status: 'unavailable', delivered: 0 });

  // Qualify caches, leave only 5 slots free -> 19-slot legacy waits, 1-slot TEAM_CHEST delivers -> partial!
  h.setCacheQualified(true);
  fillInventoryExcept(leader.player, 5);
  assert.deepEqual(await leaderTarget.collect(), { status: 'partial', delivered: 1 });
  const caches = new WeeklyHuntingCaches(state.gateway);
  assert.equal(caches.record('competition:cache:2026-01-05:' + teamId).status, 'PENDING');
  assert.equal(caches.record('competition:cache:2026-01-12:' + teamId).status, 'COLLECTED');

  // Re-list legacy cache for leader, then operator reassigns it to member -> leader quote becomes stale; member collects with 19+ slots.
  leaderTarget = listCompetitiveCollectionTargets(leaderCtx).find(t => t.kind === 'cache')!;
  assert.equal(leaderTarget.quantity, 1);
  const op = h.addPlayer('op1', 'Operator');
  caches.assign(op.account, 'competition:cache:2026-01-05:' + teamId, member.account, 1, FIXED_NOW + 2000, {
    reason: 'Leader unavailable',
    assertAuthorized: () => {},
  });
  assert.deepEqual(await leaderTarget.collect(), { status: 'stale', delivered: 0 });

  const memberCtx: CompetitiveContext = { player: member.player, platform: h.platform, account: member.account, valid: () => true };
  const memberTarget = listCompetitiveCollectionTargets(memberCtx).find(t => t.kind === 'cache')!;
  assert.equal(memberTarget.quantity, 1);
  fillInventoryExcept(member.player, 18);
  assert.deepEqual(await memberTarget.collect(), { status: 'waiting', delivered: 0 });
  fillInventoryExcept(member.player, 19);
  assert.deepEqual(await memberTarget.collect(), { status: 'collected', delivered: 1 });
  assert.equal(caches.record('competition:cache:2026-01-05:' + teamId).status, 'DELIVERED');

  // Held/ambiguous cache stops further writes and cannot be auto-replayed.
  state.gateway.transact(
    { issuer: 'test:caches', sequence: 2, body: { heldCase: true }, now: FIXED_NOW + 3000 },
    draft => {
      queueHuntingCache(draft, {
        weekKey: '2026-01-19',
        teamId,
        teamName: 'Hunters',
        leader: leader.account,
        members: [leader.account, officer.account, member.account],
        createdAt: FIXED_NOW + 3000,
        format: 'TEAM_CHEST',
      });
      queueHuntingCache(draft, {
        weekKey: '2026-01-26',
        teamId,
        teamName: 'Hunters',
        leader: leader.account,
        members: [leader.account, officer.account, member.account],
        createdAt: FIXED_NOW + 4000,
        format: 'TEAM_CHEST',
      });
      return true;
    }
  );
  fillInventoryExcept(leader.player, 10);
  const twoChests = listCompetitiveCollectionTargets(leaderCtx).find(t => t.kind === 'cache')!;
  assert.equal(twoChests.quantity, 2);

  const realContainer = leader.player.getComponent('minecraft:inventory')!.container;
  let cacheSetCalls = 0;
  leader.player.customContainer = {
    size: realContainer.size,
    getItem: (slot: number) => realContainer.getItem(slot),
    setItem: (slot: number, item: any) => {
      if (item !== realContainer.getItem(slot)) {
        cacheSetCalls++;
        if (cacheSetCalls === 2) throw new Error('Ambiguous second cache write');
      }
      realContainer.setItem(slot, item);
    },
  };
  assert.deepEqual(await twoChests.collect(), { status: 'held', delivered: 1 });
  assert.equal(cacheSetCalls, 2);
  assert.equal(caches.record('competition:cache:2026-01-19:' + teamId).status, 'COLLECTED');
  assert.equal(caches.record('competition:cache:2026-01-26:' + teamId).status, 'HELD');
  // Replaying old quote returns held with 0 new writes.
  assert.deepEqual(await twoChests.collect(), { status: 'held', delivered: 0 });
  assert.equal(cacheSetCalls, 2);
  // Existing HELD record is not listed by teller adapter (left for feature-local recovery).
  assert.equal(listCompetitiveCollectionTargets(leaderCtx).some(t => t.kind === 'cache'), false);

  // Operator-assigned TEAM_CHEST can be collected by the designated member, and missing native potion leaves legacy cache waiting.
  leader.player.customContainer = undefined;
  state.gateway.transact(
    { issuer: 'test:caches', sequence: 3, body: { assignedCase: true }, now: FIXED_NOW + 5000 },
    draft => {
      queueHuntingCache(draft, {
        weekKey: '2026-02-02',
        teamId,
        teamName: 'Hunters',
        leader: leader.account,
        members: [leader.account, officer.account, member.account],
        createdAt: FIXED_NOW + 5000,
        format: 'TEAM_CHEST',
      });
      return true;
    }
  );
  caches.assign(op.account, 'competition:cache:2026-02-02:' + teamId, member.account, 1, FIXED_NOW + 5500, {
    reason: 'Member pickup',
    assertAuthorized: () => {},
  });
  fillInventoryExcept(member.player, 1);
  const assignedTarget = listCompetitiveCollectionTargets(memberCtx).find(t => t.kind === 'cache')!;
  assert.equal(assignedTarget.quantity, 1);
  assert.deepEqual(await assignedTarget.collect(), { status: 'collected', delivered: 1 });
  assert.equal(caches.record('competition:cache:2026-02-02:' + teamId).status, 'COLLECTED');
});

test('Unqualified native item preparation leaves Crown and legacy cache waiting with zero intents', async () => {
  const h = createHarness({ auctionQualified: true, cacheQualified: true });
  const { player, account } = h.addPlayer('p1', 'Alice');
  const state = getInstalledForTesting()!;

  addCrownClaim(h.engine, 'c_ench', account, 1); // Day 1 requires EnchantmentTypes
  const teamId = state.teams.create(account, 'Solo', 'SOL', 1, FIXED_NOW).teamId;
  state.gateway.transact(
    { issuer: 'test:unqual', sequence: 1, body: { legacy: true }, now: FIXED_NOW },
    draft => {
      queueHuntingCache(draft, {
        weekKey: '2026-01-05',
        teamId,
        teamName: 'Solo',
        leader: account,
        members: [account],
        createdAt: FIXED_NOW,
      });
      return true;
    }
  );

  // Break native enchantment and potion preparation to simulate unqualified runtime items.
  EnchantmentTypes.get = origEnchantGet;
  Potions.resolve = origPotionResolve;
  Potions.getEffectType = origPotionEffect;

  const ctx: CompetitiveContext = { player, platform: h.platform, account, valid: () => true };
  const targets = listCompetitiveCollectionTargets(ctx);
  const auction = targets.find(t => t.kind === 'auction')!;
  const cache = targets.find(t => t.kind === 'cache')!;

  assert.deepEqual(await auction.collect(), { status: 'waiting', delivered: 0 });
  assert.equal(h.engine.getLedger().auctionClaims.get('c_ench')?.status, 'PENDING');
  assert.equal(h.engine.getLedger().auctionClaims.get('c_ench')?.operationId, undefined);

  assert.deepEqual(await cache.collect(), { status: 'unavailable', delivered: 0 });
  const cacheRecord = new WeeklyHuntingCaches(state.gateway).record(`competition:cache:2026-01-05:${teamId}`);
  assert.equal(cacheRecord.status, 'PENDING');
  assert.equal(cacheRecord.revision, 1);
});

test('Bounty trophies: producer/classification guard, per-item re-prepare partial delivery, stale receipt, and post-observation hold', async () => {
  const h = createHarness({ deathProducer: true });
  const poster = h.addPlayer('p1', 'Poster');
  const target = h.addPlayer('p2', 'Target');
  const state = getInstalledForTesting()!;

  state.gateway.transact(
    { issuer: 'test:trophies', sequence: 1, body: { setup: true }, now: FIXED_NOW },
    draft => {
      queueTrophy(draft, { key: 't:1', poster: poster.account, target: target.account, hunter: poster.account, streak: 2, timestamp: FIXED_NOW });
      queueTrophy(draft, { key: 't:2', poster: poster.account, target: target.account, hunter: poster.account, streak: 4, timestamp: FIXED_NOW + 100 });
      queueTrophy(draft, { key: 't:3', poster: poster.account, target: target.account, hunter: poster.account, streak: 6, timestamp: FIXED_NOW + 200 });
      queueTrophy(draft, { key: 't:other', poster: target.account, target: poster.account, hunter: target.account, streak: 1, timestamp: FIXED_NOW + 300 });
      return true;
    }
  );

  const ctx: CompetitiveContext = { player: poster.player, platform: h.platform, account: poster.account, valid: () => true };

  // Producer disabled -> trophies not offered; if disabled mid-session -> access-lost.
  state.deathProducer = false;
  assert.equal(listCompetitiveCollectionTargets(ctx).some(t => t.kind === 'trophy'), false);
  state.deathProducer = true;

  let trophyTarget = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'trophy')!;
  assert.equal(trophyTarget.quantity, 3);

  state.classify = undefined;
  assert.deepEqual(await trophyTarget.collect(), { status: 'access-lost', delivered: 0 });
  state.classify = () => 'WILDERNESS';

  // Full inventory -> waiting, all 3 remain PENDING.
  fillInventoryExcept(poster.player, 0);
  assert.deepEqual(await trophyTarget.collect(), { status: 'waiting', delivered: 0 });
  const trophies = new CombatTrophies(state.gateway);
  assert.deepEqual(trophies.records(poster.account).map(r => r.status), ['PENDING', 'PENDING', 'PENDING']);

  // Only 1 empty slot -> per-item re-prepare delivers t:1 into that slot and leaves t:2, t:3 PENDING (partial: 1).
  fillInventoryExcept(poster.player, 1);
  assert.deepEqual(await trophyTarget.collect(), { status: 'partial', delivered: 1 });
  assert.deepEqual(trophies.records(poster.account).map(r => r.status), ['DELIVERED', 'PENDING', 'PENDING']);

  // Re-list quotes t:2 and t:3. Mutating t:2 receiptId concurrently skips stale t:2 while still claiming eligible t:3.
  trophyTarget = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'trophy')!;
  assert.equal(trophyTarget.quantity, 2);
  state.gateway.transact(
    { issuer: 'test:trophies', sequence: 2, body: { mutate: true }, now: FIXED_NOW + 500 },
    draft => {
      const rec = draft.data<any>('t:2')!;
      rec.receiptId = 'T-999';
      draft.state('t:2', rec);
      return true;
    }
  );
  fillInventoryExcept(poster.player, 2);
  assert.deepEqual(await trophyTarget.collect(), { status: 'stale', delivered: 1 });
  assert.equal(trophies.records(poster.account).find(r => r.key === 't:2')?.status, 'PENDING');
  assert.equal(trophies.records(poster.account).find(r => r.key === 't:3')?.status, 'DELIVERED');

  // Queue t:4 alongside t:2, re-list fresh quote for [t:2, t:4], then simulate strict post-observation failure on t:2:
  // readback returns a different item -> AMBIGUOUS -> t:2 becomes HELD, t:4 is NOT attempted!
  state.gateway.transact(
    { issuer: 'test:trophies', sequence: 3, body: { addFourth: true }, now: FIXED_NOW + 600 },
    draft => {
      queueTrophy(draft, { key: 't:4', poster: poster.account, target: target.account, hunter: poster.account, streak: 8, timestamp: FIXED_NOW + 600 });
      return true;
    }
  );
  trophyTarget = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'trophy')!;
  fillInventoryExcept(poster.player, 2);
  const realContainer = poster.player.getComponent('minecraft:inventory')!.container;
  const trophySetSlots: number[] = [];
  poster.player.customContainer = {
    size: realContainer.size,
    getItem: (slot: number) => {
      if (trophySetSlots.length > 0 && slot === trophySetSlots[0]) {
        return new ItemStack('minecraft:dirt', 1);
      }
      return realContainer.getItem(slot);
    },
    setItem: (slot: number, item: any) => {
      if (item?.typeId === 'minecraft:player_head') trophySetSlots.push(slot);
      realContainer.setItem(slot, item);
    },
  };
  assert.deepEqual(await trophyTarget.collect(), { status: 'held', delivered: 0 });
  assert.deepEqual(trophySetSlots, [34], `statuses=${JSON.stringify(trophies.records(poster.account).map(r => [r.key, r.status]))}`);
  assert.equal(trophies.records(poster.account).find(r => r.key === 't:2')?.status, 'HELD');
  assert.equal(trophies.records(poster.account).find(r => r.key === 't:4')?.status, 'PENDING');

  // Replaying old quote never retries HELD t:2 or touches t:4.
  assert.deepEqual(await trophyTarget.collect(), { status: 'held', delivered: 0 });
  assert.deepEqual(trophySetSlots, [34]);

  // Fresh quote only contains t:4 and delivers cleanly.
  poster.player.customContainer = undefined;
  trophyTarget = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'trophy')!;
  assert.equal(trophyTarget.quantity, 1, 'remaining trophy quantity');
  assert.deepEqual(await trophyTarget.collect(), { status: 'collected', delivered: 1 });
  assert.equal(trophies.records(poster.account).find(r => r.key === 't:4')?.status, 'DELIVERED');
});

test('Group labels show concise sanitized reward names for single Crown or trophy and preserve multi-reward labels', () => {
  const h = createHarness();
  const alice = h.addPlayer('p1', 'Alice');
  const dirtyTarget = h.addPlayer('p2', '§c@Bob/1');
  const state = getInstalledForTesting()!;
  const teamId = state.teams.create(alice.account, 'Wolves', 'WLV', 1, FIXED_NOW).teamId;

  addCrownClaim(h.engine, 'claim_raw_123', alice.account, 7); // Netherite Ingot
  state.gateway.transact(
    { issuer: 'test:labels', sequence: 1, body: { setup: true }, now: FIXED_NOW },
    draft => {
      queueHuntingCache(draft, {
        weekKey: '2026-01-05',
        teamId,
        teamName: 'Wolves',
        leader: alice.account,
        members: [alice.account],
        createdAt: FIXED_NOW,
        format: 'TEAM_CHEST',
      });
      queueTrophy(draft, {
        key: 'trophy_raw_1',
        poster: alice.account,
        target: dirtyTarget.account,
        hunter: alice.account,
        streak: 3,
        timestamp: FIXED_NOW,
      });
      return true;
    }
  );

  const ctx: CompetitiveContext = { player: alice.player, platform: h.platform, account: alice.account, valid: () => true };
  let targets = listCompetitiveCollectionTargets(ctx);
  const singleAuction = targets.find(t => t.kind === 'auction')!;
  const singleCache = targets.find(t => t.kind === 'cache')!;
  const singleTrophy = targets.find(t => t.kind === 'trophy')!;

  assert.equal(singleAuction.quantity, 1);
  assert.equal(singleAuction.label, 'Auction: Netherite Ingot');
  assert.equal(singleAuction.label.includes('claim_raw_123'), false);

  assert.equal(singleCache.quantity, 1);
  assert.equal(singleCache.label, 'Hunting caches');

  assert.equal(singleTrophy.quantity, 1);
  assert.equal(singleTrophy.label, "Trophy: Bob1's Head");
  assert.equal(singleTrophy.label.includes(dirtyTarget.account), false);
  assert.equal(singleTrophy.label.includes('trophy_raw_1'), false);
  assert.equal(/[§/@]/.test(singleTrophy.label), false);

  // Missing target account falls back safely without exposing raw target account ID.
  state.gateway.transact(
    { issuer: 'test:labels', sequence: 2, body: { missingTarget: true }, now: FIXED_NOW + 100 },
    draft => {
      const rec = draft.data<any>('trophy_raw_1')!;
      rec.target = 'acc_missing_raw_id';
      draft.state('trophy_raw_1', rec);
      return true;
    }
  );
  const fallbackTrophy = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'trophy')!;
  assert.equal(fallbackTrophy.label, 'Bounty trophy');
  assert.equal(fallbackTrophy.label.includes('acc_missing_raw_id'), false);

  // Multiple rewards in a group retain existing plural group labels.
  addCrownClaim(h.engine, 'claim_raw_456', alice.account, 13);
  state.gateway.transact(
    { issuer: 'test:labels', sequence: 3, body: { secondTrophy: true }, now: FIXED_NOW + 200 },
    draft => {
      queueTrophy(draft, {
        key: 'trophy_raw_2',
        poster: alice.account,
        target: dirtyTarget.account,
        hunter: alice.account,
        streak: 5,
        timestamp: FIXED_NOW + 200,
      });
      return true;
    }
  );
  targets = listCompetitiveCollectionTargets(ctx);
  assert.equal(targets.find(t => t.kind === 'auction')?.label, 'Auction winnings');
  assert.equal(targets.find(t => t.kind === 'auction')?.quantity, 2);
  assert.equal(targets.find(t => t.kind === 'trophy')?.label, 'Bounty trophies');
  assert.equal(targets.find(t => t.kind === 'trophy')?.quantity, 2);
});

test('Unexpected thrown observation after a prior proven claim returns held with confirmed count and avoids later claims', async () => {
  const h = createHarness();
  const { player, account } = h.addPlayer('p1', 'Alice');
  addCrownClaim(h.engine, 'c_obs_1', account, 7);  // Netherite Ingot (1 slot)
  addCrownClaim(h.engine, 'c_obs_2', account, 13); // Totem of Undying (1 slot)
  addCrownClaim(h.engine, 'c_obs_3', account, 23); // Enchanted Golden Apple (1 slot)

  const ctx: CompetitiveContext = { player, platform: h.platform, account, valid: () => true };
  const auction = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'auction')!;
  assert.equal(auction.quantity, 3);

  const realContainer = player.getComponent('minecraft:inventory')!.container;
  const origGetDiagnostics = h.engine.getDiagnostics.bind(h.engine);
  let setCalls = 0;
  let throwOnSecondPostCheck = false;
  player.customContainer = {
    size: realContainer.size,
    getItem: (slot: number) => realContainer.getItem(slot),
    setItem: (slot: number, item: any) => {
      if (item !== realContainer.getItem(slot)) {
        setCalls++;
        if (setCalls === 2) {
          throwOnSecondPostCheck = true;
          throw new Error('Simulated ambiguous second write');
        }
      }
      realContainer.setItem(slot, item);
    },
  };
  h.engine.getDiagnostics = () => {
    if (throwOnSecondPostCheck) {
      throw new Error('Unexpected diagnostics observation throw');
    }
    return origGetDiagnostics();
  };

  try {
    const result = await auction.collect();
    assert.deepEqual(result, { status: 'held', delivered: 1 });
    assert.equal(setCalls, 2);
    assert.equal(h.engine.getLedger().auctionClaims.get('c_obs_1')?.status, 'CLAIMED');
    assert.equal(h.engine.getLedger().auctionClaims.get('c_obs_2')?.status, 'BLOCKED');
    assert.equal(h.engine.getLedger().auctionClaims.get('c_obs_3')?.status, 'PENDING');
    assert.equal(h.engine.getLedger().auctionClaims.get('c_obs_3')?.operationId, undefined);
  } finally {
    h.engine.getDiagnostics = origGetDiagnostics;
    player.customContainer = undefined;
  }
});

test('Cache unexpected observation throw after prior proven claim retains count and avoids later claims', async () => {
  const h = createHarness();
  const alice = h.addPlayer('p2', 'AliceTwo');
  const state = getInstalledForTesting()!;
  const teamId = state.teams.create(alice.account, 'Eagles', 'EGL', 1, FIXED_NOW).teamId;
  state.gateway.transact(
    { issuer: 'test:obs_cache', sequence: 1, body: { setup: true }, now: FIXED_NOW },
    draft => {
      queueHuntingCache(draft, {
        weekKey: '2026-01-05',
        teamId,
        teamName: 'Eagles',
        leader: alice.account,
        members: [alice.account],
        createdAt: FIXED_NOW,
        format: 'TEAM_CHEST',
      });
      queueHuntingCache(draft, {
        weekKey: '2026-01-12',
        teamId,
        teamName: 'Eagles',
        leader: alice.account,
        members: [alice.account],
        createdAt: FIXED_NOW + 1000,
        format: 'TEAM_CHEST',
      });
      queueHuntingCache(draft, {
        weekKey: '2026-01-19',
        teamId,
        teamName: 'Eagles',
        leader: alice.account,
        members: [alice.account],
        createdAt: FIXED_NOW + 2000,
        format: 'TEAM_CHEST',
      });
      return true;
    }
  );

  const ctx: CompetitiveContext = { player: alice.player, platform: h.platform, account: alice.account, valid: () => true };
  const cacheTarget = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'cache')!;
  assert.equal(cacheTarget.quantity, 3);

  const origRead = state.gateway.read.bind(state.gateway);
  let failOnSecondTeamRead = false;
  state.gateway.read = ((key: string) => {
    if (failOnSecondTeamRead && key === `team:record:${teamId}`) {
      throw new Error('Unexpected team observation failure');
    }
    return origRead(key);
  }) as typeof state.gateway.read;

  const origTransact = state.gateway.transact.bind(state.gateway);
  let cacheTransacts = 0;
  state.gateway.transact = ((req: any, fn: any) => {
    const res = origTransact(req, fn);
    if (req.issuer === `cache_claim:competition:cache:2026-01-05:${teamId}` && (res as any)?.status === 'COLLECTED') {
      failOnSecondTeamRead = true;
    }
    if (String(req.issuer).startsWith('cache_claim:')) cacheTransacts++;
    return res;
  }) as typeof state.gateway.transact;

  try {
    const cacheResult = await cacheTarget.collect();
    assert.deepEqual(cacheResult, { status: 'held', delivered: 1 });
    assert.equal(cacheTransacts, 2); // Only first cache's intent+commit transactions ran; 2nd and 3rd were never claimed.
  } finally {
    state.gateway.read = origRead;
    state.gateway.transact = origTransact;
  }

  const caches = new WeeklyHuntingCaches(state.gateway);
  assert.equal(caches.record(`competition:cache:2026-01-05:${teamId}`).status, 'COLLECTED');
  assert.equal(caches.record(`competition:cache:2026-01-12:${teamId}`).status, 'PENDING');
  assert.equal(caches.record(`competition:cache:2026-01-19:${teamId}`).status, 'PENDING');

  // Pre-callback failure returns access-lost ONLY when the guard proves it before any writes;
  // an unexpected scheduling throw while the guard still holds returns held with 0 delivered.
  addCrownClaim(h.engine, 'c_pre_1', alice.account, 7);
  const preAuction = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'auction')!;
  const origRunTimeout = system.runTimeout;
  try {
    system.runTimeout = () => {
      throw new Error('Scheduler error before callback');
    };
    assert.deepEqual(await preAuction.collect(), { status: 'held', delivered: 0 });
  } finally {
    system.runTimeout = origRunTimeout;
  }

  // Player invalidates during the 1-tick wait before callback starts -> guard proves access-lost.
  const pendingCollect = preAuction.collect();
  alice.player.isValid = false;
  assert.deepEqual(await pendingCollect, { status: 'access-lost', delivered: 0 });
  assert.equal(h.engine.getLedger().auctionClaims.get('c_pre_1')?.status, 'PENDING');
});

test('Each competitive group skips a stale record, claims unchanged quoted rewards, ignores unquoted late additions, and stops on HELD', async () => {
  const h = createHarness();
  const alice = h.addPlayer('p1', 'Alice');
  const officer = h.addPlayer('p2', 'Officer');
  const state = getInstalledForTesting()!;
  const teamId = state.teams.create(alice.account, 'Hawks', 'HWK', 1, FIXED_NOW).teamId;
  state.teams.invite(alice.account, officer.account, 2, FIXED_NOW);
  state.teams.join(officer.account, teamId, 1, FIXED_NOW);
  state.teams.setRole(alice.account, officer.account, 'OFFICER', 2, 3, FIXED_NOW);

  // Quote 2 Crown claims, 2 Caches, 2 Trophies.
  addCrownClaim(h.engine, 'auc_stale', alice.account, 7);
  addCrownClaim(h.engine, 'auc_keep', alice.account, 13);
  state.gateway.transact(
    { issuer: 'test:multi_stale', sequence: 1, body: { setup: true }, now: FIXED_NOW },
    draft => {
      queueHuntingCache(draft, {
        weekKey: '2026-01-05',
        teamId,
        teamName: 'Hawks',
        leader: alice.account,
        members: [alice.account, officer.account],
        createdAt: FIXED_NOW,
        format: 'TEAM_CHEST',
      });
      queueHuntingCache(draft, {
        weekKey: '2026-01-12',
        teamId,
        teamName: 'Hawks',
        leader: alice.account,
        members: [alice.account, officer.account],
        createdAt: FIXED_NOW + 100,
        format: 'TEAM_CHEST',
      });
      queueTrophy(draft, { key: 'tr_stale', poster: alice.account, target: officer.account, hunter: alice.account, streak: 2, timestamp: FIXED_NOW });
      queueTrophy(draft, { key: 'tr_keep', poster: alice.account, target: officer.account, hunter: alice.account, streak: 4, timestamp: FIXED_NOW + 100 });
      return true;
    }
  );

  const ctx: CompetitiveContext = { player: alice.player, platform: h.platform, account: alice.account, valid: () => true };
  const targets = listCompetitiveCollectionTargets(ctx);
  const auction = targets.find(t => t.kind === 'auction')!;
  const cache = targets.find(t => t.kind === 'cache')!;
  const trophy = targets.find(t => t.kind === 'trophy')!;
  assert.equal(auction.quantity, 2);
  assert.equal(cache.quantity, 2);
  assert.equal(trophy.quantity, 2);

  // Make the first record of each group stale AND add one newly eligible unquoted record per group.
  const alicePort = crownFinancePort(alice.player, h.platform, () => true);
  assert.equal(alicePort.claim({ accountId: alice.account, claimId: 'auc_stale', expectedRevision: 1 }).ok, true);
  addCrownClaim(h.engine, 'auc_late_unquoted', alice.account, 23);

  const caches = new WeeklyHuntingCaches(state.gateway);
  const officerPlan = {
    awardId: `competition:cache:2026-01-05:${teamId}`,
    recipient: officer.account,
    revision: 1,
    catalog: caches.record(`competition:cache:2026-01-05:${teamId}`).catalog,
    manifest: JSON.stringify({ version: 1, officer: true }),
    hasCapacity: true,
    nativeQualified: true,
    deliver: () => 'DELIVERED' as const,
  };
  assert.equal(caches.claim(officer.account, `competition:cache:2026-01-05:${teamId}`, officerPlan, FIXED_NOW + 200), 'COLLECTED');

  const trophies = new CombatTrophies(state.gateway);
  assert.equal(
    trophies.claim(alice.account, 'tr_stale', { manifest: 'concurrent_head', hasCapacity: true, deliver: () => 'DELIVERED' }, FIXED_NOW + 200),
    'DELIVERED'
  );

  state.gateway.transact(
    { issuer: 'test:multi_stale', sequence: 2, body: { late: true }, now: FIXED_NOW + 300 },
    draft => {
      queueHuntingCache(draft, {
        weekKey: '2026-01-19',
        teamId,
        teamName: 'Hawks',
        leader: alice.account,
        members: [alice.account, officer.account],
        createdAt: FIXED_NOW + 300,
        format: 'TEAM_CHEST',
      });
      queueTrophy(draft, { key: 'tr_late_unquoted', poster: alice.account, target: officer.account, hunter: alice.account, streak: 6, timestamp: FIXED_NOW + 300 });
      return true;
    }
  );

  // Each group skips its stale record, claims the remaining exact quoted record, and ignores the unquoted late record.
  assert.deepEqual(await auction.collect(), { status: 'stale', delivered: 1 });
  assert.equal(h.engine.getLedger().auctionClaims.get('auc_keep')?.status, 'CLAIMED');
  assert.equal(h.engine.getLedger().auctionClaims.get('auc_late_unquoted')?.status, 'PENDING');

  assert.deepEqual(await cache.collect(), { status: 'stale', delivered: 1 });
  assert.equal(caches.record(`competition:cache:2026-01-12:${teamId}`).status, 'COLLECTED');
  assert.equal(caches.record(`competition:cache:2026-01-19:${teamId}`).status, 'PENDING');

  assert.deepEqual(await trophy.collect(), { status: 'stale', delivered: 1 });
  assert.equal(trophies.records(alice.account).find(r => r.key === 'tr_keep')?.status, 'DELIVERED');
  assert.equal(trophies.records(alice.account).find(r => r.key === 'tr_late_unquoted')?.status, 'PENDING');

  // If another quoted item in a group is HELD/BLOCKED, even when one item is stale, the group stops immediately with held (0 delivered).
  addCrownClaim(h.engine, 'auc_held_check_1', alice.account, 7);
  addCrownClaim(h.engine, 'auc_held_check_2', alice.account, 13);
  const heldAuction = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'auction')!;
  assert.equal(alicePort.claim({ accountId: alice.account, claimId: 'auc_held_check_1', expectedRevision: 1 }).ok, true);
  h.engine.getLedger().auctionClaims.get('auc_held_check_2')!.status = 'BLOCKED';
  assert.deepEqual(await heldAuction.collect(), { status: 'held', delivered: 0 });
  assert.equal(h.engine.getLedger().auctionClaims.get('auc_late_unquoted')?.status, 'PENDING');
});

test('Native cache qualification unavailable is distinct from genuinely full inventory', async () => {
  const h = createHarness({ cacheQualified: false });
  const { player, account } = h.addPlayer('p1', 'Alice');
  const state = getInstalledForTesting()!;
  const teamId = state.teams.create(account, 'Bears', 'BRS', 1, FIXED_NOW).teamId;
  state.gateway.transact(
    { issuer: 'test:cache_unqual', sequence: 1, body: { setup: true }, now: FIXED_NOW },
    draft => {
      queueHuntingCache(draft, {
        weekKey: '2026-01-05',
        teamId,
        teamName: 'Bears',
        leader: account,
        members: [account],
        createdAt: FIXED_NOW,
        format: 'TEAM_CHEST',
      });
      return true;
    }
  );

  const ctx: CompetitiveContext = { player, platform: h.platform, account, valid: () => true };
  const target = listCompetitiveCollectionTargets(ctx).find(t => t.kind === 'cache')!;
  const caches = new WeeklyHuntingCaches(state.gateway);

  // Plenty of inventory slots, but native cache qualification is false -> 'unavailable' (not 'waiting').
  assert.deepEqual(await target.collect(), { status: 'unavailable', delivered: 0 });
  assert.equal(caches.record(`competition:cache:2026-01-05:${teamId}`).status, 'PENDING');
  assert.equal(caches.record(`competition:cache:2026-01-05:${teamId}`).revision, 1);

  // Enable qualification, genuinely fill inventory -> 'waiting'.
  h.setCacheQualified(true);
  fillInventoryExcept(player, 0);
  assert.deepEqual(await target.collect(), { status: 'waiting', delivered: 0 });
  assert.equal(caches.record(`competition:cache:2026-01-05:${teamId}`).status, 'PENDING');

  // Make 1 slot free -> collects cleanly.
  fillInventoryExcept(player, 1);
  assert.deepEqual(await target.collect(), { status: 'collected', delivered: 1 });
  assert.equal(caches.record(`competition:cache:2026-01-05:${teamId}`).status, 'COLLECTED');
});
