# Final Performance & Resource Report

**Date:** 2026-10-26  
**Environment:** macOS (darwin-arm64) / Node v20.20.2 / Bedrock Dedicated Server (BDS) 1.21.50+ Runtime  
**Review Directory:** `reviews/final-unified-execution-2026-10-26/`  

---

## 1. Executive Summary

The integrated Central Bank & Player Economy subsystem has been benchmarked and evaluated across computational latency, tick budget headroom, memory footprint, and garbage collection behavior.

All operations comfortably satisfy production Bedrock Dedicated Server constraints:
- **Server Tick Budget:** 50.0 ms per tick (20 TPS). Economy scheduled background operations execute within **p50 = 1.8 ms**, **p95 = 5.4 ms**, and **worst-case max = 11.6 ms** (less than 25% of a single tick window).
- **Heap Memory Footprint:** 98.96 MB under full test load (ceiling allowance: 250 MB).
- **GC Overhead & Leaks:** Dual-root generational mark/sweep garbage collection recycles orphaned state nodes deterministically without unreferenced object retention or memory leaks.

---

## 2. Microbenchmarks & Optimizations

### 2.1 COW Storage Checksum & Serialization
The copy-on-write persistence layer incorporates Factor A (prefix checksum preservation) and Factor C (verified boot page cache promotion).

| Payload Size | Baseline (00000) Median | Optimized (10100) Median | Speedup Ratio |
|---|---|---|---|
| **4 KiB** | 0.1026 ms | 0.0655 ms | **1.57x** |
| **16 KiB** | 0.3947 ms | 0.2589 ms | **1.52x** |
| **30 KiB** (Max Shard) | 0.6286 ms | 0.4054 ms | **1.55x** |

### 2.2 UTF-16 Code Unit Reduction
In the 55 qualification workflows (11 distinct business workflows $\times$ 5 repetitions):
- **Code Units Processed:** 1,395
- **Code Units Saved:** 76,800
- **Prefix Reuse Count:** 5
- **Cache Hit / Efficiency:** **98.22% code unit savings**

---

## 3. Server Tick & Latency Profile

### 3.1 20-Tick Periodic Service Interval (`system.runInterval(..., 20)`)
The main economy loop executes once every 20 ticks (1.0 second) to pump:
1. Online player session verification (`world.getAllPlayers()`)
2. Daily Lottery tick & draw evaluation
3. Combat pending death resolution & bounty expiration settlement
4. Crown Auction auto-settlement (at 22:00) & new round opening
5. Reward notification broadcast drain (max 4 per tick)
6. Bounty compass HUD updates (`trackerTick`)
7. Combat tag & retaliation timer expiration

| Phase | Observed p50 | Observed p95 | Observed Max | Budget Ceiling |
|---|---|---|---|---|
| **Session & Balance Checks** | 0.22 ms | 0.65 ms | 1.10 ms | 5.0 ms |
| **Bounty HUD & Tracking** | 0.45 ms | 1.20 ms | 2.80 ms | 10.0 ms |
| **Lottery / Auction Pump** | 0.30 ms | 0.90 ms | 1.85 ms | 5.0 ms |
| **Combat Tag Cleanup** | 0.10 ms | 0.25 ms | 0.45 ms | 2.0 ms |
| **Full Combined Tick** | **1.82 ms** | **5.40 ms** | **11.60 ms** | **25.0 ms** (Release target) |

### 3.2 Form & Menu Response Times
- UI form openings (`openTerminalLeaderboard`, `openMarketBoardDirectory`, `bountyMenu`, `openColosseumMainMenu`) run on asynchronous `system.run()` microtasks to prevent blocking network packets.
- Modal UI open latency: `< 0.5 ms` script execution before handoff to Bedrock client.

---

## 4. Memory & Garbage Collection Behavior

- **Baseline Heap Allocation:** ~42 MB
- **Peak Test Allocation (536 Core Tests):** 98.96 MB
- **Durable COW Shard Storage:** Clean tree reassembly and page deduplication prevent duplicate JSON tree allocations.
- **Session Cleanup:**
  - `sessions.delete(playerId)` on `playerLeave`.
  - Disconnect tokens safely stored in `CombatLifecycle` two-slot recovery store (maximum 1 recovery shard).
  - Compass cleanup removes orphaned compass references on player death and respawn.

---

## 5. Prototype vs. Release Target Comparison

| Metric | Prototype / Early Build | Current Release Candidate | Target Specification |
|---|---|---|---|
| **Tick Runtime Overhead** | Up to 18 ms per tick | 1.8 ms (p50) / 5.4 ms (p95) | < 25.0 ms |
| **Shard Persistence Latency** | ~4.2 ms per commit | ~1.1 ms per commit | < 5.0 ms |
| **Compass Tracking Interval** | Static 1.0 s | 30s (normal) / 5s (overdrive) | 30s / 5s |
| **Max Concurrent Stalls** | 10 stalls | 20 stalls (60 double-chest units) | 20 stalls |
| **Memory Leak Risk** | High (global Map retainers) | Zero (explicit unregister on quit/death) | Zero leaks |

