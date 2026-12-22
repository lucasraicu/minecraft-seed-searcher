# Central Town 1.26.71.1: fixes and checks before the phone and iPad session

**Proposed December 22, 2026 · Awaiting owner approval · Local build and offline testing only**

`F` means `server-framework/1.26.71.1`. `R` means the local `work71` folder used by [RELEASE.md](../../server-framework/1.26.71.1/deployment/RELEASE.md). Line numbers refer to the current files.

## 1. Objective

Close four defects found in the December 22 audit, prove each fix on the real server, add checks for add-on failures that would currently go unnoticed, and prepare new device builds with a working launch procedure.

| # | Defect in the current build | Effect |
|---|---|---|
| 1 | Claims protect only players from damage. `combat-policy.js:16` returns early for every other victim. | An outsider can kill animals and villagers, and possibly break armor stands, chest boats and carts, in a private base. |
| 2 | Claims check only the clicked block for buckets and fire (`protection-manager.js:41`). | An outsider standing outside can pour lava or water into the first row of a base. |
| 3 | The bank guard acts up to two blocks outside the walls (`bank.ts:1055`). If the landing spot is blocked or not loaded, it turns on maintenance with no message (`bank.ts:1068`). | People walking past the back or sides are pulled into the lobby. The whole economy can close silently until an operator notices. |
| 4 | Every block broken in a claim rewrites the entire claim database (`protection-manager.js:159`). Every block placed anywhere is stored forever (`:98`). | Measured with mocked storage: 169 KB per broken block at 60 claims, 336 KB at 120. About 69 MB of saved data per million placed blocks. |

### Already tested, and still unknown

The reference code in [pre-device-fixes/](pre-device-fixes/) ran on scratch copies on December 22:

- The seven new claim tests and three of the four new bank tests **fail on the current code and pass on the fix**. The fourth bank test guards against loosening the walls and passes on both.
- With every patch applied, typecheck and the core, gameplay, runtime, bank and compatibility suites passed.
- Both Economy bundles built. Each differs from its current bundle only by the intended lines.
- A cell-by-cell simulation of the bank structure found no interior position that lost protection. The narrowed guard never fires outside the walls between the ground floor and layer 23.

### Expected effect on TPS

Script time per event in [guard_bench.mjs](pre-device-fixes/guard_bench.mjs), in microseconds. A 20 TPS tick has 50,000.

| Claims | Break a claimed block: now | After the fix | New check when a player hits an animal | New check on other damage | New check on a normal click |
|---:|---:|---:|---:|---:|---:|
| 10 | 165 | 2.4 | 2.7 | 0.2 | 0.1 |
| 60 | 1,090 | 2.2 | 2.8 | 0.2 | 0.1 |
| 120 | 1,912 | 2.6 | 3.1 | 0.2 | 0.1 |
| 300 | 4,837 | 3.4 | 4.0 | 0.2 | 0.1 |

The added checks are small next to the save they accompany. The narrower bank guard also does less work. These figures come from Node with mocked game calls, so they exclude native call and disk cost. Step 7 measures real TPS.

### Limits of these results

**None of this ran inside Bedrock.** The tests use mocks. These questions need the real server, and step 2 answers them first:

- Does `beforeEvents.entityHurt` fire, and does canceling it work, for armor stands, boats and minecarts?
- Does `playerInteractWithBlock` fire for buckets, including scooping up liquid?
- Why did a simulated outsider shear a claimed sheep in [drTrace_capture.json](../../server-framework/1.26.71.1/verification/drTrace_capture.json)?

## 2. Rules for this work

- Follow [AGENTS.md](../../AGENTS.md). Read `CODEX_HANDOFF.md` first and reconcile it with the actual state. The owner chooses direct Codex work or Antigravity when handing this over.
- Do not edit `F/source/server-addons/compatibility/vendor/`, `bank.ts` or `bank_access_policy.ts` in place. The stored native results behind all nine competitive features hash these files, so an in-place edit switches those features off. Apply reviewed patches at build time, as `rc_grave.py` and the trophy port already do.
- Never modify `F/packages/candidate` or existing evidence. Never copy an old receipt forward for new archives.
- Offline runs keep Docker `--network none`. Step 8 is the only networked run and needs the owner present.
- No commit, push, router or firewall change, live world, real player data or production deployment.
- Stop and report on lost or duplicated items, a ledger discrepancy, or a test that passes only after being weakened.

### What counts as proof

Every new check must meet all four rules. This is how the plan avoids tests that pass for the wrong reason.

1. **It fails on the current build.** Run it there first and keep the failing result.
2. **It has a control.** The same action must work in the wilderness and for the owner. A blocked action without a working control proves nothing.
3. **It reads the world afterward.** Check health, blocks, items or balances, not only `event.cancel` or a "PASS" line.
4. **It uses the shipped bytes.** Record the package inventory hash with the result.

Simulated players can skip events that real clients trigger. If the listener did not fire, record **unverified**, never pass.

## 3. How each add-on can fail

"Silent" counts are `catch` blocks with no code inside, found by pattern search in the shipped plain build. They are not all bugs. They show where an error would leave no trace.

| Add-on | Worst realistic failure | Would anyone notice today? | Check added here |
|---|---|---|---|
| **Land Claim** · 16 of 43 silent | The script fails to load and every base is unprotected. Its entry file imports everything else, so one mistake there disables all claims. | Only as an error line in the log. It prints no "loaded" line. | `[CLAIMS_RUNTIME]` at startup and on demand, plus a real denied action at the start of every session. |
| **Gravestones** · 44 of 73 silent | Items lost or duplicated around death, especially in a crash. | No startup line. Players would report it. | Counted-item deaths, a hard stop just after death, and a Keep Inventory check. |
| **Economy** · 173 of 755 silent | Money or items lost or duplicated, or the bank closed. | It reports health only at startup. Closing was silent. | Before-and-after ledger comparison, hard stops, and an operator message when the guard closes the bank. |
| **World Border** · 18 of 42 silent | One protection handler fails to register and that rule disappears. Several registrations sit in silent `try` blocks (`WorldBorderManager.js:280–346`). | No. It still prints "Loaded successfully". | One real denied action per rule at the border. |
| **Advancements** · 25 of 152 silent | Progress lost or granted twice after a reconnect. | Only by players. | Compare progress before and after a rejoin, restart and hard stop. |
| **VCMC voice** · 18 of 49 silent | The outside relay is down or slow. | Yes. It logs the failure streak. | Two-way voice test, and confirm the game continues without the relay. |
| **Brewing Guide, Clear Glass** (visual only) | Missing or wrong textures. | Players see it. | Existing device checklist row. |

Two gaps cover all add-ons:

- **Hard stops.** I found no test in the framework that ends without a clean shutdown. A power cut or Docker crash is untested.
- **Running time.** The longest steady measurement I found is 75 seconds, in the [50-bot runs](../../server-framework/1.26.71.1/verification/NETHERNET-50.md).

## 4. Work, in order

| Step | Work | Depends on | Size |
|---|---|---|---|
| 1 | Backup off this Mac | Owner picks the destination | Small |
| 2 | Native probes on the **current** build | 1 | Medium |
| 3 | Claim guards | 2 | Small |
| 4 | Bank guard | 1 | Small |
| 5 | Claim saves and block history | 1 | Small |
| 6 | Rebuild and requalify | 3, 4, 5 | Large |
| 7 | TPS comparison, hard-stop and soak tests | 6 | Medium |
| 8 | Launch rehearsal, then device session | 6, 7, owner present | Medium |

Steps 3, 4 and 5 touch different files and can run independently. Step 6 has one owner. Last round's equivalent native runs recorded about 21 minutes of container time. The new probes, hard stops and one-hour soak come on top.

### Step 1. Back up off this Mac

Nothing in `F` is in Git, and I found no record of a copy elsewhere.

1. Ask the owner for an external APFS drive. APFS matters because the large folders share data through clones that expand on other formats.
2. Copy `F` and the private upgrade directory containing `work71`. Most of `work71/tests` (reported as 70 GB) can be left out. Keep `local-stock`, `local-endstone`, `fresh-*`, `converted-*` and `acceptArena*`, because evidence checkers and builders read them.
3. Save the Docker image. Rebuilding it can change its ID, which would invalidate the evidence.

   ```bash
   docker save central-town-qualification:1.26.71.1-r1 | gzip > "$BACKUP/ct-image.tar.gz"
   ```
4. Write a SHA-256 list of the originals and verify it against the copy.

**Accept when** every hash matches on the drive and the image archive passes `gzip -t`. Leave the originals where they are, because evidence uses their absolute paths.

### Step 2. Probe the current build first

Add `F/runtime/rc_entity_guard.py` and `rc_entity_guard.js`, based on `rc_claims.py` and `rc_entity_trial.js`. Use the claim at x 160–223 and test at x 159 (wilderness) and x 161 (inside). Run on stock and Endstone.

Put an independent listener for each event in the driver pack. For every action record: listener fired, `cancel`, and the world state before and after.

| Action by the outsider | Targets | World evidence |
|---|---|---|
| Hit with `attackEntity` | cow, villager, armor stand, chest boat, chest minecart, hopper minecart, zombie | Health, or whether the entity still exists |
| Arrow with the outsider as owner | cow, armor stand | Same |
| TNT just outside the claim | cow inside | Health |
| Splash potion of harming | cow inside | Health |
| Lava, water, empty bucket, flint and steel on a wilderness block facing the claim | the cell at x 160 | Block type and bucket contents |
| Shears | sheep | Sheared state, and whether the listener fired |

Repeat each as the owner inside the claim. Also record `typeId`, `isAir`, `isLiquid` and `isSolid` for the current and proposed bank landing cells on a converted copy.

**Decide from the results:**

- **The listener fires and the action succeeds:** the defect is confirmed. Continue to step 3.
- **The event does not fire for a target type:** script cannot stop it this way. Mark that type as a known gap, tell the owner, and do not add a "put it back afterward" workaround without approval.
- **The shears listener fires but the sheep is still sheared:** the existing guard is broken. Fix that before anything else.
- **The shears listener does not fire:** the simulator is the limit. Keep entity interaction as a required device check.

### Step 3. Claim guards

**Change:** replace `F/runtime/ct_claim_entry.js` with [the reference version](pre-device-fixes/ct_claim_entry.js). It keeps the current interaction rules and adds:

| Situation inside a private claim | Result |
|---|---|
| Outsider or banned member damages a vanilla non-player entity, by hand or projectile | Blocked |
| Explosion, or magic with no known attacker, hurts one | Blocked for everyone, including creeper blasts. Claims already block all explosion damage to blocks. |
| Owner, permitted member, team member, admin or operator | Allowed |
| Unnamed monsters | Allowed, so visitors can defend themselves |
| Mob attacks, falls, lava, drowning | Unchanged |
| Graves and other add-on entities | Unchanged. Each add-on keeps its own rules. |
| Bank and civic areas | Unchanged. Economy guards them. |
| Bucket (except milk), flint and steel or fire charge, with the clicked **or** adjacent cell in the claim | Blocked for outsiders |
| Claim storage unavailable, or an error in the check | Blocked, with one warning per minute |

It also prints `[CLAIMS_RUNTIME]` two seconds after startup and answers `scriptevent landclaim:runtime_audit` from the console.

**Tests:** copy [claim_guard_test.mjs](pre-device-fixes/claim_guard_test.mjs) into the regression run with `ENTRY` pointing at the runtime file. Extend `rc_policy.js` with matching direct calls. Rerun the step 2 probe.

**Accept when** all six tests pass, every step 2 action whose event fires is blocked inside the claim, and every wilderness and owner control still works on both engines.

**Not covered, so do not claim it:** liquid flowing in from outside, pistons pushing across the edge, fishing rods, trading, breeding, milking, dyeing and riding away on an animal.

### Step 4. Bank guard

**Change:** apply the `economy` group in [patches.json](pre-device-fixes/patches.json) while bundling.

1. Act only inside the outer walls: local x 2 to 33, z 1 to 28, or z 1 to 35 from layer 17 up. Leave `classifyBankZone` alone, because tellers and labels use it too.
2. Move the landing to local (16.5, 1, 18.5), on full quartz in the open lobby. The current spot sits on a stair block.
3. If the landing is not loaded, retry on the next tick.
4. If it is really blocked, still close the bank, but log an error once and message online operators.

People on the roof or in a cave directly under the bank are still moved, as today.

**Build route:** the [reference bundler](pre-device-fixes/rc_bundle.mjs) adds a `plain` mode and keeps the check that the original source reproduces the current bundle. Install `patches.json` as `F/runtime/pre_device_patches.json`.

**Tests:** the `tests` patch group adds four cases and updates old landing coordinates. Add a native run on a converted copy with a non-operator. Hold each position for 20 ticks.

| Local position | Expected |
|---|---|
| (16, 1, 0.5), (16, 1, −1), (0.5, 1, 8), (33.3, 1, 8), (34.5, 1, 8), (34.5, −1, 25) | Not moved, no message |
| (3.3, 1, 8), (31.7, 1, 8), (16, 1, 2.3), (16, 1, 13.9), (16, 13, 26.5) | Moved to the landing |
| Landing blocked by stone | Not moved into the stone, maintenance on, one log line |
| Landing cleared and maintenance turned off by an operator | Bank reopens and the guard works |

**Accept when** all rows pass on both engines and maintenance stays off throughout the first two rows.

### Step 5. Claim saves and block history

**Change:** apply the `landclaim` group in `patches.json` to the packaged copy of `protection-manager.js`.

1. Remove the save after each broken block. The existing 60-second and player-leave saves store the claim's activity log. Creating or editing a claim still saves immediately.
2. Keep block history in memory, limited to the latest 20,000 placements.
3. The new entry file removes old `log:` records at startup, 200 per tick. It matches only the exact old key format.

**Cost:** a crash can lose up to 60 seconds of a claim's activity log. The admin block inspector will show only recent placements since the last restart. Old block history is deleted from any world opened with this build.

**Tests:** [claim_save_test.mjs](pre-device-fixes/claim_save_test.mjs). All 440 existing compatibility tests pass with or without this fix, so they cannot detect a regression here. Add a native check that breaks 100 claimed blocks, confirms the claim storage head is unchanged, waits for the periodic save, restarts, and finds the 25 newest log entries.

**Accept when** 80 block events cause zero immediate writes, the log survives a restart, unrelated saved keys are untouched, and a second start reports zero old records to remove.

### Step 6. Rebuild and requalify

1. Rename the current outputs so they stay available: `packages/rc-plain`, `rc-heads`, `device-rc` and `device-instances` move into `packages/archive-rc1/`. Move their receipts into `verification/archive-rc1/` and fix links to them. Approving this plan approves these renames.
2. Update `F/runtime/rc_assemble.py`: apply the `landclaim` patches with [apply_patches.py](pre-device-fixes/apply_patches.py), run the bundler for **both** variants, and change the JavaScript count from `3+int(heads)` to `5`. The five files are `grave.js`, `events.js`, `ct_claim_entry.js`, `protection-manager.js` and the Economy `main.js`.
3. Set versions so clients do not reuse cached packs:

   | Pack pair | Plain | Heads |
   |---|---|---|
   | Land Claim | 4.0.3 | 4.0.3 |
   | Economy behavior / resource | 1.3.8 / 1.3.17 | 1.3.9 / 1.3.18 |
4. Update `rc_regression.sh` to apply all three patch groups to its copy and run the two new claim test files. Run independent suites in parallel on separate copies.
5. Build twice with `rc_rebuild.sh`. Both results must match byte for byte.
6. Regenerate native evidence under a new prefix such as `accept2`: archive matrix, claims, graves, heads, perimeter and practice. Run practice in a private clone, because it rewrites entry files beside older evidence. Create a new dated Build 58 ledger reference first, following RELEASE.md, because auctions expire over time.
7. Update `rc_check.py` for the new prefix, session counts and probe results. Every receipt must match the new ZIP and inventory hashes.
8. Prepare new stopped device copies with `rc_device.py`.

**Known limit to record:** the competitive feature receipts describe the unpatched `bank.ts` and claim scripts. The new runs cover the changed behavior in the shipped files. Full requalification from patched source is required before production.

**Accept when** all suites pass, two builds match, 18 or more archive boots are clean, converted ledgers match the reference, and `rc_check.py` passes with only new evidence.

### Step 7. TPS, hard stops and running time

**TPS before and after.** Compare the archived build with the new one on this Mac. Use Endstone, identical world copies and settings, and alternate the order: old, new, new, old. Run nothing else heavy at the same time.

| Workload | Measure | Accept when |
|---|---|---|
| Existing 50-bot run with 75 steady seconds. The bots mostly test movement. | Steady TPS and tick CPU | New average TPS is no more than 0.1 lower, and tick CPU no more than 1 ms higher |
| 60 claims, 10 simulated players. Each breaks and places 2 claimed blocks and hits 2 claimed animals per second for 60 seconds. | Average and 95th percentile tick time | New is no slower on either |
| Start a copy holding 100,000 old block-history records | Longest tick, and time until the cleanup line | Cleanup finishes before players are admitted, with no script watchdog warning |

The limits in the first row come from the earlier plain Endstone pair: 19.926 and 19.808 TPS, 33.49 and 33.23 ms. If the old build's two runs differ by more than the limit, repeat the set instead of loosening it. Those runs already used about two thirds of each 50 ms tick, so a real slowdown would matter.

If a row fails, capture a script profile and report the cause. **Do not add unrelated optimizations in this round.** Mixing them in would hide which change helped or hurt. Profile the Economy timers next, as separate work. Its bundle sets up 33 repeating timers, and none has been shown to be a problem yet.


**Hard stops.** On disposable copies, stop the container with `docker kill --signal KILL`, restart it, and inspect. Run each case on Endstone, then open the result once on stock.

| Kill moment | Must hold after restart |
|---|---|
| 1 second after a grave is created | The counted items exist once, or the world has returned to a consistent earlier state |
| 1 second after a deposit or shop purchase | Ledger discrepancy 0 and quarantine 0. Money and goods agree. |
| 1 second after a claim is created | The claim is complete or absent. Claim storage is ready. |
| During the old block-history cleanup | The server starts, cleanup finishes, and claims are intact |

Simulated players get a new identity after a restart, so offline runs can check graves, ledger and claims but not player inventories. Step 8 covers those with real accounts. If any item or coin is lost or duplicated, stop and report it. Do not adjust the acceptance rule.

**Soak.** Run the plain Endstone build for one hour with `DELAY=3600`. Record `docker stats` every minute. Accept when there are no errors or script watchdog warnings and average memory in the last 15 minutes is within 5% of the previous 15. This is an idle check, not proof of capacity under load.

### Step 8. Launch rehearsal and device session

Write these steps into a new `F/deployment/DEVICE-SESSION.md` and link it from the checklist. Get the owner's go-ahead immediately before starting, because this run accepts network connections and VCMC will send test coordinates to its outside relay.

1. Copy a prepared instance. Never start the original.

   ```bash
   export SESSION="$R/sessions/plain-$(date +%Y%m%d-%H%M)"
   mkdir -p "$R/sessions" && cp -cR packages/device-instances/plain "$SESSION"
   export CT_IP="$(ipconfig getifaddr en1)"   # Wi-Fi. Use the active Ethernet interface if wired.
   test -n "$CT_IP"
   ```
2. In the copy only, add the testers to `allowlist.json` and set the address clients must use:

   ```text
   server-udp-ports=<CT_IP>:19132:19132
   ```
3. Start in a Terminal window that stays open. Type console commands there. End with `stop`.

   ```bash
   docker run --rm -i --pull never --platform linux/amd64 --name ct-device \
     --cpus 4 --memory 4g -p "$CT_IP:19132:19132/tcp" -p "$CT_IP:19132:19132/udp" \
     --mount "type=bind,src=$SESSION,dst=/srv/bds" -w /srv/bds -e LD_LIBRARY_PATH=/srv/bds \
     central-town-qualification:1.26.71.1-r1 endstone -s /srv/bds --no-interactive \
     2>&1 | tee "$SESSION.log"
   ```
4. **Do not let anyone join until all of these are true:**
   - No ` ERROR` or `FATAL` lines. Six behavior packs on plain, seven on heads.
   - `[ECONOMY_RUNTIME]` shows `healthy` true, `maintenance` false, `discrepancyCoins` 0 and `quarantineCount` 0.
   - `[CLAIMS_RUNTIME]` shows `storageReady` true and all three guards.
   - World Border and Advancements report that they loaded.
   - `scriptevent landclaim:runtime_audit` and `scriptevent economy:bank_runtime_audit` answer from the console. This is unconfirmed with cheats off. If they do not, use the startup lines.
5. Join with the phone, wait at least 10 seconds, then join with the iPad. Docker may show both as one address, and Endstone limits repeated joins from one address.
6. As the guest, try to break one block in a claim. **If it breaks, stop the session.**

NetherNet through Docker Desktop has not been proven. If the phone cannot join, save the log, confirm both ports with `docker port ct-device`, and report it. Do not turn off sign-in, change the router or expose the server publicly to work around it.

**Add these rows to [DEVICE-CHECKLIST.md](../../server-framework/1.26.71.1/deployment/DEVICE-CHECKLIST.md).** Use non-operator accounts, because operators bypass protection.

| Test | Pass condition |
|---|---|
| Hit entities | Guest cannot hurt a cow, villager, armor stand, chest boat or cart in the claim, by hand or bow. The same hits work in the wilderness and for the owner. |
| Shear and equip | Guest cannot shear a claimed sheep or change a stand. This settles the unexplained earlier result. |
| Buckets and fire | Guest cannot place lava, water or fire in the claim from outside, or scoop liquid from it. |
| Flow, pistons, riding | Record what happens. These are not protected. |
| Walk around the bank | Guest circles the outside walls twice without being moved. Going behind the counter returns them to the lobby. The bank stays open. |
| Break blocks in a claim | Owner breaks 100 blocks quickly with no visible stutter. The claim log shows them after a rejoin. |
| Each border rule | Break, place, use a bucket, hit and interact across the border. Each is denied. |
| Counted death | Die with a written list of items. Recover exactly that list once. |
| Hard stop | With both players online and a grave waiting, run `docker kill --signal KILL ct-device`. Restart, then compare inventories, balances, grave and advancements with the written list. |
| Voice relay lost | Block or leave the voice room. The game keeps running. |

## 5. Risks

| Risk | Response |
|---|---|
| A mistake in the claim entry file disables all claim protection | Startup line, required guest test, and a boot test that fails without `[CLAIMS_RUNTIME]` |
| The damage guard blocks something legitimate, such as an arena or a tamed pet's owner | Owner, team, arena and wilderness controls. Practice suite rerun. |
| Entity events do not fire for some types | Found in step 2, before coding. Reported as a gap. |
| New landing blocked by later decoration | The bank still closes, now with a message naming the spot |
| The new checks lower TPS | Small measured script cost, and a before-and-after comparison in step 7 that must pass |
| Cleanup removes the wrong saved data | Exact key pattern, a test with look-alike keys, and disposable copies first |
| Patched files differ from the qualified source | Recorded limit. Fresh native runs now and full requalification before production. |

**Rollback:** use the untouched `packages/archive-rc1/` with a save made before the new build. Do not open a world from the new build with the old packs and expect its block history to return.

## 6. Done when

- [ ] The backup is verified on another drive.
- [ ] Each fix has a stored failing result from the old build and a passing native result from the new one.
- [ ] Both builds reproduce exactly, and `rc_check.py` passes on new evidence only.
- [ ] The new build passes the TPS comparison against the archived build.
- [ ] Hard-stop and soak results are recorded, including any failures.
- [ ] The launch rehearsal passed every line in step 8.4.
- [ ] Remaining gaps are listed as **unverified** in `RELEASE-CANDIDATE.md` and `CODEX_HANDOFF.md`.

Passing means these behaviors worked in these tests on these exact files. It does not prove that no other fault exists. Production still needs the device session, a stopped copy of the real played world, and the owner's separate approval.

## 7. Owner decisions

| Decision | Default if approved as written |
|---|---|
| Where does the backup go? | None. Codex must ask. |
| May block history become temporary, and old history be deleted? | Yes |
| Should animals in claims be immune to all explosions, including creepers? | Yes, matching blocks |
| Should outsiders be stopped from riding away on horses and other mounts? | Not in this round. Record it on devices. |

Out of scope: virtual machines, host benchmarks beyond the step 7 comparison, other optimizations, production settings, router setup and Git publication.
