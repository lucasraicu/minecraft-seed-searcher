# Phone and iPad acceptance · Central Town 1.26.71.1

**Start with [plain](../packages/rc-plain/), then repeat on [heads](../packages/rc-heads/).** On the test host, the private device instances are stopped copies of the same sanitized, commissioned Build 58 fixture with different server overlays. They contain Linux BDS. Neither is a client add-on. Keep each save paired with its packs.

## Before joining

1. Use two signed-in Bedrock 26.71 clients and a private test network. Record each exact client build. Use the two member accounts for ordinary actions, with the owner on the phone and an unrelated guest on the iPad. Swap roles where useful. An operator can bypass protection.
2. Verify the [plain ZIP](../packages/device-rc/Central-Town-1.26.71.1-plain.zip) and [heads ZIP](../packages/device-rc/Central-Town-1.26.71.1-heads.zip) on the Mac. The ZIPs contain packs, configuration grants and activation files. The stopped instances add BDS, the sanitized world and [Endstone configuration](endstone.toml).

```bash
cd "$HOME/Downloads/minecraft-seed-searcher/server-framework/1.26.71.1/packages/device-rc"
shasum -a 256 -c SHA256SUMS
```

3. At the supervised device session, allowlist only the testers on a disposable copy. The prepared allowlists and operator lists are empty. Keep authentication, required resource packs and packet limits enabled. Use Endstone 0.11.18 with its pinned 1.26.71.1 server. Run one instance at a time. The offline test runner disables networking. Its test worlds must stay offline.
4. Use **Add Server**, the test host’s private LAN address and port **19132**. LAN discovery is disabled in the prepared settings. Only try the Friends tab in a separate discovery test if enabled. Leave public routing and cellular testing out. Confirm 6 behavior and 8 resource packs on plain, 7 and 9 on heads, no script errors and a commissioned healthy bank. If voice is being tested, configure the private test room separately. Keep credentials out of logs and screenshots.

## Record one sheet per round

Record variant, ZIP hash, engine, client builds, test time, role, first download size and seconds to playable. Mark pass, fail or blocked for each device. For a failure, save the last action, expected and actual result, a timestamp and redacted logs or screenshots.

| Test | Phone | iPad | Pass condition |
|---|---|---|---|
| First join | ☐ | ☐ | Join phone first, iPad at least 10 seconds later. Record resource prompt, timeout, join latency and missing textures. Rejoin without a redundant full download. On heads, look for the changed Economy and portrait packs. |
| Shared address | ☐ | ☐ | Retry both within 2 seconds. Record any rejection and successful staggered retry. If available, repeat with a third signed-in client sharing the same source address. Separate LAN IPs do not test a shared NAT. |
| Resume | ☐ | ☐ | Background for 60 seconds, return, force-close and rejoin. Confirm account, inventory and HUD. |
| Touch and rendering | ☐ | ☐ | Check Economy, voice and advancement overlays, menus, scrolling, brewing guide, connected glass, custom mining times, advancement toasts and lectern. Change inventory while disconnecting and check the console. |
| Money | ☐ | ☐ | Compare balances, deposits, withdrawal, transfer, shop sale, auction bid and cancellation, escrow and team access. Interrupt one disposable transaction with airplane mode. On reconnect it must settle at most once with no missing funds or items. |
| Claims | ☐ | ☐ | Check a 64 × 64 claim and reject a 65-block side. Try break, place, chest access, banned guest and team access. Verify an existing large claim if available. A rejected action must leave items and terrain intact. |
| **Entity protection** | ☐ | ☐ | Show a working interaction outside the claim. Repeat just inside as guest, then owner. Try sheep shearing, a lead, a name tag, stand equipment, chest boat, hopper and chest minecarts. Guest changes must be denied inside. Owner and wilderness controls must work. Test across the boundary with the target inside. |
| Death | ☐ | ☐ | Die in the open, inside the bank and near border magma. Force-close once immediately after death. Record floor and coordinates. Check that a guest cannot loot it. Verify the owner can recover once, including enchanted items and a full-inventory retry. If the key says waiting, allow a safe spot to reopen and check the new coordinates. |
| Border and portals | ☐ | ☐ | Walk into the border, verify a safe return away from magma, cross an End portal and open a double chest. |
| Practice and Surveyor | ☐ | ☐ | Check death, arena return and inventory after reconnect. Keep the Surveyor out of normal rankings, events and voice counts. |
| Voice | ☐ | ☐ | Grant microphone access. In the private VCMC room check both directions, attenuation, mute and resume. Missing credentials mean blocked. |
| Bounty | ☐ | ☐ | An unlisted target earns the hunter one named vanilla head. Check target, receipt and lore before placement. Rejoin and cold restart without a second delivery. |
| Heads only | ☐ | ☐ | Check both samples below in inventory and third person. Inspect helmet alignment, four placement directions, lighting below, mining, pickup and persistence through a restart. |
| Resilience | ☐ | ☐ | After 20 minutes record heat, battery and chunk loading. On the supervised test server, stop cleanly, preserve a backup, restart and verify rejoin. Try the same 1.26.71.1 save on stock with identical packs. |

### Inspect the two synthetic portraits

Use the authorized test console with one intended recipient nearby, or replace `@p` with the exact tester. These samples test rendering. They do not simulate a bounty payment.

```text
give @p ct:outlaw_head 1
give @p ct:ranger_head 1
```

**Keep a trophy unplaced if its original name, receipt or lore matters.** Mining a placed portrait returns the portrait type without those details. Neither real account has a portrait by default. Never remove a portrait pack from a save containing its items.

Stop on missing or duplicated items, lost money, a bypassed claim, a pack failure or a script error. Preserve the affected copy. Follow the [recovery tiers](RELEASE.md#recovery) and record which checks remain blocked. No live cutover follows automatically.
