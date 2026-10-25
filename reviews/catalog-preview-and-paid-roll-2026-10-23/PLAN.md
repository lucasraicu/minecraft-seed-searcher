# Final Implementation Plan: Owner Preview, Public Catalog Paid/Roll Features, Map Parity & Detail Fix

**Date**: October 23, 2026  
**Status**: Critiqued & Ready for User Approval  
**Architecture Review**: Succeeded (Gemini High Reasoning Subagent `5fb9c6d1-79e5-47ca-9ee1-534d332d4767`)  

---

## 1. Executive Summary & Objective

The user requested:
1. **Owner Full-Access Preview**: Clarify the role of the preview UI (`http://127.0.0.1:5175/#catalog`) and grant the owner unconstrained access to see all seeds, results, and full details without rolling or payment restrictions.
2. **Public Customer Catalog**: Implement the "Roll a Seed" feature and Free vs. Plus/Paid tier system (from `PUBLIC_CATALOG_IMPLEMENTATION_PLAN.md` Section 7).
3. **Fix Seed Detail Bug**: Resolve `Failed to load seed details: Layout not in pinned snapshot`.
4. **Clean Presentation**: Simplify customer wording, remove raw layout JSON dumps, and remove the operator harvesting banner (`PublicHarvestStatus`).
5. **Interactive Map Parity**: Elevate `SvgMap.tsx` to match the interactivity of personal search (`MapCanvas.tsx`) without importing forbidden dependencies.

---

## 2. Architecture & File Ownership

### Backend (`src/seed_search/catalog/`)
- [`src/seed_search/catalog/automation_query.py`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/src/seed_search/catalog/automation_query.py):
  - In `detail()`: If `lid` does not match any summary layout (or `lid == wid`), gracefully fall back to the world's primary recommended 2048-border summary instead of raising 404.
  - Keep `product_results()` stateless (O(1) pagination without reading CAS bundles).

### Frontend (`web-ui/src/`)
- [`web-ui/src/catalog/useCatalogState.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/web-ui/src/catalog/useCatalogState.ts):
  - In `inspectCandidate()`: Update line 101 identity check to accept `data.layout?.layout_id` when `layoutId === worldId`, and update URL hash to the canonical `layout_id`.
- [`web-ui/src/catalog/LaunchProductList.tsx`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/web-ui/src/catalog/LaunchProductList.tsx):
  - Pass proper candidate identity to inspector.
- [`web-ui/src/App.tsx`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/web-ui/src/App.tsx):
  - Remove `<PublicHarvestStatus />` from the `#catalog` tab view so operator harvesting controls do not appear in the catalog interface.
- [`web-ui/src/catalog/DetailModal.tsx`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/web-ui/src/catalog/DetailModal.tsx):
  - Remove the `<pre>{JSON.stringify(detail, null, 2)}</pre>` block.
  - Replace with structured **"Technical Provenance & Hashes"** cards with 1-click **"Copy Verification Receipt (JSON)"**.
  - Preserve all exact evidence strings (`"28 predicted"`, `"27 BDS exact-location matches"`, etc.) required by regression suites.
  - Fix share URL to use `detail?.layout?.layout_id || layoutId`.
- [`web-ui/src/catalog/SvgMap.tsx`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/web-ui/src/catalog/SvgMap.tsx):
  - Native implementation of personal search parity (no imports from forbidden `MapCanvas.tsx`):
    1. Real-time cursor coordinate HUD box ($X, Z$, live distance to center and spawn) using direct DOM ref updates for 60fps performance.
    2. Surface vs. Underground structure layer toggle filter.
    3. Interactive 2-point distance measurement ruler tool.
- [`web-ui/src/catalog/CatalogWorkspace.tsx`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/web-ui/src/catalog/CatalogWorkspace.tsx):
  - Persistent UI Tier Switcher:
    - **Owner (Full Access)**: All 36 products, 12 criteria rows, 50 results, unlimited rolls, 5-seed compare, all exports.
    - **Customer (Free Tier)**: 3 filter rows, top 5 results, 5 rolls/day limit, 2-seed compare, upgrade prompt on exports.
    - **Customer (Plus Tier)**: 12 criteria rows, 50 results, unlimited rolls, 5-seed compare, unlocked exports.
  - Default to **Owner (Full Access)** on the preview, with full ability to toggle and experience Customer Free and Plus modes.
  - Add prominent **"Roll a Seed"** button.
- New Component: `web-ui/src/catalog/SeedRollModal.tsx`:
  - Gamified animated seed roll matching active criteria or category presets.
  - Structure badges, biome highlights, tier rating, and 1-click `/tp` copy.
  - Enforces 5 rolls/day limit when in Free mode, with instant upgrade action.

---

## 3. Implementation Steps & Dependencies

1. **Step 1: Fix Detail Inspection (Backend & Frontend)**
   - Update `automation_query.py:detail()` with primary summary fallback.
   - Update `useCatalogState.ts:inspectCandidate()` identity assertion and URL replacement.
   - Update `DetailModal.tsx` share URL.
   - Test: `pytest tests/catalog/test_service.py`.

2. **Step 2: Clean Public Catalog (Operator UI & Raw JSON Removal)**
   - Remove `<PublicHarvestStatus />` from `App.tsx`.
   - Replace raw `<pre>` JSON dump in `DetailModal.tsx` with formatted provenance cards + copy button.
   - Test: `node tests/test_catalog_public_ui.cjs` and `node tests/test_catalog_evidence_integration.cjs`.

3. **Step 3: Interactive SvgMap Parity**
   - Implement real-time cursor HUD, underground structure toggle, and measurement ruler inside `SvgMap.tsx`.
   - Test: `node tests/test_catalog_pillar_interactions.cjs` and `npm run verify:chunks`.

4. **Step 4: Roll a Seed & Tier Entitlement System**
   - Create `web-ui/src/catalog/SeedRollModal.tsx`.
   - Add Tier Switcher & Free-tier restrictions to `CatalogWorkspace.tsx`.
   - Test: `node tests/test_catalog_v2_filters.cjs` and `node tests/test_catalog_v2_products.cjs`.

5. **Step 5: Bundle Builds & Full Test Verification**
   - Run `npm run build:public` (`dist-public`).
   - Run `npm run build:local` (`dist-local`).
   - Run `npm run verify:chunks`.
   - Run all 14 Node suites and Python test suite.
   - Verify both ports: `5175` (Owner Preview) and `5173` (Workspace Catalog).

---

## 4. Verification & Acceptance Criteria

- Clicking **Inspect** on any seed across all 4 pillars opens `DetailModal` immediately with 0 errors.
- No operator harvesting text (`PublicHarvestStatus`) appears in the catalog view.
- Detail modal has 0 raw JSON `<pre>` dumps, displaying structured specs and a copy JSON button.
- Map displays live $[X, Z]$ coordinates under cursor, distance ruler, and underground toggle.
- "Roll a Seed" delivers an animated randomized match matching active criteria.
- Tier switcher allows instant switching between Owner (Full Access), Customer (Free), and Customer (Plus).
- Free tier restricts to 3 filter rows and 5 results; Owner and Plus allow full 12 rows and 50 results.
- `npm run verify:chunks` passes with 0 leaks.
- All 14 Node regression suites and Python boundary tests pass.
