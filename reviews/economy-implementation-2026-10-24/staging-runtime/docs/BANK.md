# Central Bank & Economy Runtime Architecture

## 1. Overview
The Bedrock Central Bank runtime connects the decoupled, pure-domain `EconomyEngine` with the Minecraft Bedrock Script API 2.10.0 environment.

### Frozen Components
- `EconomyPlatform` (`src/runtime/platform.ts`): Orchestrates `EconomyEngine`, `MinecraftInventory`, `BankRuntime`, `BarrelEscrowPort`, and `WorldStoragePort`.
- `BankRuntime` (`src/runtime/bank.ts`): Manages physical footprint (33x37x32), operator protection boundaries, 69 stall shulker entry points, and lifecycle (preview -> register -> commission).
- `MinecraftInventory` (`src/runtime/inventory.ts`): Implements `InventoryPort<ItemStack>` with single-tick binding (`selectStack`) to ensure atomic selection across engine listing calls.
- `BarrelEscrowPort` (`src/runtime/escrow.ts`): Manages 80 vault barrels (2160 total slots) located at `origin.y - 3`, protected by barriers.
- `WorldStoragePort` (`src/runtime/storage.ts`): Namespaced world dynamic properties adhering to Bedrock's 30,000-byte shard limit.

## 2. Safety & Conservation Invariants
1. **Zero Ground Drops**: `addItem` and diamond dispensing will fail cleanly or return exact leftover structures; no entity items are spawned on the ground.
2. **Ordinary Diamonds Only**: Diamonds with custom names, lore, enchantments, or dynamic properties are excluded from reserve currency operations.
3. **Single-Tick Selection**: `selectStack` binds holder ID, slot, and tick. If an engine listing crosses ticks, removal is refused.
4. **No Phantom Escrow**: Escrow deposits write dynamic property metadata before container placement. Withdrawals clone and take the item before clearing metadata.
5. **Persistent Player Identity**: Account IDs are pack-owned UUIDs stored both on the player dynamic property and world player binding. Name changes preserve account continuity.

## 3. Commissioning & Hazard Boundaries
- **Clean Asset Requirement**: The shipped `config/bank-layout.json` has `verified: false`. Automated commissioning and structure placement are blocked until a validated asset layout is supplied by the asset worker.
- **Uncancellable Bedrock Hazards**: Script API `beforeEvents` protect against block breaking, explosion, and direct interaction. Hazards such as fire spread, cross-chunk piston pushes, and fluid flow require an external manual land claim acknowledgment.
