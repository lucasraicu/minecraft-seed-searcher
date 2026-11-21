# Frozen coordination contract
Approved full economy plan, not new scope. Core correction11ab121b8bed still running. Core candidate under reviews/economy-implementation-2026-10-24/staging-core-repaired/src/core is READ ONLY contract; do NOT copy or modify it in primary src/core. Coordinator will integrate final corrected core before whole-build. Runtime tests may stage temporary source under owned tests/runtime/.generated. Dependency node_modules provided at job parent by coordinator.

Platform worker owns src/runtime/**, config/bank-layout.json, config/server.example.json, tools/runtime_check.mjs, tests/runtime/**, docs/BANK.md only. UI worker owns src/main.ts, src/gameplay/**, tools/gameplay_check.mjs, tests/gameplay/**, docs/{PLAYER_GUIDE,ADMIN_GUIDE,RECOVERY,INSTALL}.md only. Bank asset worker owns tools/bank_asset.py, tests/bank/**, derived bank candidate under tests/bank/** and docs/BANK_ASSET.md only. No overlaps or recursive delegation.

Frozen exports from src/runtime/platform.ts:
export interface EconomyPlatform {
 engine: EconomyEngine<ItemStack>;
 inventory: MinecraftInventory; // InventoryPort<ItemStack> plus selectStack(holderId:string,slot:number): ItemStack; call immediately before engine.listLot synchronously, never across await
 account(player: Player): string; // persistent pack-owned id; ambiguity refuses
 bank: BankRuntime;
 status(): string;
}
export function createPlatform(): EconomyPlatform; // call only during world-ready system.run, not early startup
BankRuntime from src/runtime/bank.ts has:
getState(): BankState | undefined;
isMaintenance(): boolean;
setMaintenance(player: Player, enabled:boolean): void; // real operator check, no name/tag bypass
canMutate(player:Player): boolean; // commissioned, within bank reach/dimension, loaded storage, no maintenance, healthy gateway
stallAt(block: Block): {id:string, location:{dimension:string,x:number,y:number,z:number}} | undefined;
isTerminal(block:Block): boolean;
isTeller(entity:Entity): boolean;
cardAllowed(player:Player): boolean; // 2048x2048 OW centered on saved CX/CZ
previewPlacement(player:Player,cx:number,cz:number): PlacementPreview;
place(player:Player,preview:PlacementPreview): void; // fresh survey + explicit UI confirmation before call; no automatic placement
register(player:Player,cx:number,groundY:number,cz:number): void; // validate actual blocks from verified layout, no overwriting
commission(player:Player,claimConfirmed:boolean): void; // documented manual external claim; require real layout+escrow+guard readiness
refreshDisplays():void;
BankState {cx:number,cz:number,origin:{x,y,z},dimension:string,bounds:{min:{x,y,z},max:{x,y,z}}}
PlacementPreview {cx:number,cz:number,groundY:number,origin:{x,y,z},summary:string,token:string}
Platform installs protection and interval display reconciliation. UI registers interactions, commands, forms; never uncancel external events. src/main.ts imports createPlatform and startGameplay(platform) from ./gameplay/index.js; UI worker owns main. No heavy per-tick sort, no automatic commissions or world writes on import.

Supplied core has getLedger() for read-only snapshots. UI never mutate ledger/maps, source inventories for currency, or authoritative stock except core gateway; issuing cosmetic card is independent. Authenticate admin via Player.playerPermissionLevel === PlayerPermissionLevel.Operator (inspect pinned declarations; don't invent API), require proximity again after every form. Console callbacks customcommands must distinguish origin. Keep permissions on every channel.

Both workers must inspect pinned2.10.0/server-ui2.2.0 typings. No invented custom commands or event members. BDS cheats=false remains. Versioned tests/static observations are not full runtime certification. No external pack source redistributed. Preserve user Server_Milestones.mcpack: reviewed separately, not installed unchanged.
