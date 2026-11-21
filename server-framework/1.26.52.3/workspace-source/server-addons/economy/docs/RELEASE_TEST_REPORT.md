# Central Bank Economy - Release Test Report

## Scope
This is the historical pre-redesign qualification record. Its test counts and BDS receipts do not qualify the new 20-stall/60-double-chest runtime or sanitized empty template. Current remaining gates are recorded in `qualification.json` and BANK_TEMPLATE_AND_TRANSFER.md.

## Overview
The Central Bank Economy package has completed static analysis, mocked unit test suites, pack packaging validation, and headless BDS runtime probes. Live authenticated multi-client full-stack testing remains PENDING.

## Test Summary Matrix

| Verification Layer | Test Suite | Result | Details |
|---|---|---|---|
| Core Logic | Unit tests (Node.js mock) | PASS (41/41) | Safe arithmetic, reserve balance peg, generation commits |
| Runtime Layer | Unit tests (Node.js mock) | PASS (16/16) | Storage and inventory adapters, including unchanged unstackable payload binding |
| Bank Runtime | Actual-bank mocked tests | PASS (16/16) | Placement, all-vault preflight, boundary placement protection |
| Gameplay Layer | Unit tests (Node.js mock) | PASS (86/86) | Forms, stall lifecycle, operator auth, bank card |
| Static Analysis | Strict TypeScript | PASS | Clean compile against server 2.11.0-beta.1.26.50-stable and server-ui 2.3.0-beta.1.26.50-stable |
| Pack Validation | Schema, UUIDs, Structure | PASS | Validated in `dist/build-metadata.json` & `SHA256SUMS` |
| Headless BDS Probe | BDS 1.26.52.3 / 26.52 runtime | PASS | `allow-cheats=false`, custom commands, forms, 33x32x37 bank load |
| Live Full-Stack | Authenticated Bedrock clients | PENDING | Client network, touch/controller, item payload verification |

Strict NBT/archive qualification: 21/21, including byte-identical clean rebuilds of all six deliverables. Foundation packaging checks: 21/21. Harness self-tests: 20/20 plus full-stack wrapper 7/7. Final archive-specific BDS receipts are retained in `reviews/economy-implementation-2026-10-24/` outside the archives, avoiding a self-referential archive hash.

## Bank Structure Audit
- **Malformed Archive Preserved**: Original structure `6b88...` was malformed and is preserved outside distribution archives.
- **Canonical Structure**: Reconstructed structure hash `e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe` verified in BDS.
- **Fidelity Comparison**: Matches source world on 39,064 of 39,072 blocks (8 explicit block/state differences documented; these include an iron trapdoor and fence/redstone states).
- **Stall Alignment Status**: 69 original colored storage containers and 70 original signs remain unchanged. The runtime installs **18 additional empty shop markers with directly-above signs** into validated air during commissioning. A conservative offline walking graph remains connected (221 original nodes, 203 after overlay); actual client reachability remains pending.

## Resource Consumption & Test Budgets
- Constraints: 4 vCPU, 4 GiB RAM, no open inbound ports.
- Budget: Aggregate automated BDS limit 1,800s, separate idle soak 900s; each run is at most 120s.
- Actual Usage: 241.14s consumed across automated BDS probes before final candidate qualification.

## Outstanding Qualifications & Limitations
1. **Client Ergonomics**: Touchscreen, gamepad navigation, and split-screen UI require live client validation.
2. **Payload Item Fidelity**: Written books, exploration maps, and custom potions require actual-client round-trip persistence tests. All shulker boxes and bundles, including empty ones, are refused before removal because their opaque payloads are unqualified. This material item-category exclusion remains an unresolved broad-item acceptance issue.
3. **Concurrency Soak**: 20 concurrent client load and network soak testing pending (synthetic tests are not concurrency proof).
4. **Third-Party Claims**: LandClaim 4.0 beta compatibility remains unverified in production.

## Combined addon evidence
The unmodified original stack fails startup because Land Claim 4.0.0 requests server 2.10.0-beta/server-ui 2.2.0-beta, which this BDS does not provide. An explicitly authorized disposable copy changed exactly those manifest dependencies to server 2.11.0-beta/server-ui 2.3.0-beta. The combined stack then passed startup with no content errors, economy invariants healthy, commands registered, and before-chat aliases available. This is a boot qualification, not a claim/public-interaction or multiplayer test. The original nine archives remain hash-identical and are not redistributed.

The original Server Milestones archive was reviewed before use and remains unchanged and inactive. Its seven milestone meanings are retained by the embedded corrected companion, plus first-listing milestone #8. Automated voice/owned-homestead/border-repulsion hooks remain unverified. Audited operator attestation is explicitly manual and is not evidence of automatic integration.
