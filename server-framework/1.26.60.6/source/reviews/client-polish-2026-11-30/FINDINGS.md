# Bedrock client audit · Phase A1

The highest-priority interaction finding is in **Land Claim**. Submitting the recipient picker can give away a personal claim. Selecting a member can also remove their access immediately. The highest-confidence asset finding is in **Stalkers**. Three skins selected by its renderer have no image in the stack. The bank walls and Bounty Board still need a real player's view from the entrance or approach.

**Evidence.** Audited the 19 pack directories identified by [the 1.26.60.6 release manifest](../competitive-survival-2026-10-28/RELEASE_STACK.json), including their shipped scripts and assets. The asset audit checked each manifest-listed file against its SHA-256. Economy is 1.3.2. The native release wrapper writes the world lists from the manifest sequence. Historical run 253 passed production startup and run 254 passed restore. Neither exercised the client. Phase A1 changed review material only. Phone/tablet evidence is deferred at the user's request. Windows mouse/keyboard and PS5 controller are open.

**Fresh content-log sweep.** The local Docker image store was empty. Built a disposable image using the repository’s Ubuntu recipe and the official server ZIP matching the recorded SHA-256. The existing native harness staged all 19 release packs plus one read-only probe on a fresh world with Beta APIs. Startup passed, the bank structure resolved and the harness reported zero errors. Three command alias warnings require fully qualified names: /ba:admin, /vcmc:menu and /vcmc:admin. The other console warnings are startup diagnostics, including the expected uncommissioned bank on a fresh world and the probe receipt. The ledger reported zero discrepancy. The [startup evidence](startup.json) records the image and release digests and diagnostic lines. The server run ended and its container was removed.

## Ranked work for approval

Estimates cover the proposed local repair and focused checks. Device access and broader qualification are additional.

| Priority / severity | Player consequence and evidence | Proposed repair | Effort |
|---|---|---|---|
| 1 · Confusing | Land Claim personal owner → Transfer Ownership. The first online recipient is preselected. Submit changes the owner after eligibility checks. Member removal similarly splices the selected row. Released Land Claim BP, scripts/ui-main.js lines 146–168 and 315–324. | Show claim, named recipient/member and consequence at confirmation. Recheck identity, membership and authority on accept. Exercise cancel, stale roster, pointer submit, controller back and touch. | 2–3 h |
| 2 · Broken asset references | Stalkers RP entity/stalk_hunt.entity.json references smiler, phase1_idle and phase1_door. Its pntmc_stalk_hunt render controller selects those textures for variant indices 2, 3 and 5. None is shipped. The appearance of an affected encounter remains unobserved. | Establish intended skins against publisher assets, correct the three mappings and preview all affected variants. | 1–2 h |
| 3 · Confusing | Stalkers util.js writes an empty actionbar 70 ticks after a scare, even if another notice has since appeared. A held grave key writes every 20 ticks. The wealth HUD yields to reservations, but a reservation does not serialize the other writers. | Make timed clears conditional on ownership and arbitrate repeated directions against event notices. Preserve encoded scare and voice payloads and the advancement toast's timing. | 3–6 h |
| 4 · Cluttered | Grave recovery renders every stack before the capacity explanation, uses raw type IDs for unnamed items, and offers a long discard label. grave-recovery-menu.js lines 5–36. | Put Collect and the leftovers rule first. Add a paged contents view with readable names. Keep a complete, unchanged inventory snapshot for the final discard decision. | 1–2 h |
| 5 · Confusing | Seven Economy icon paths are absent from the release and the pinned vanilla reference, including chest and page arrows. Affected source literals include teller_ui.ts, combat_ui.ts and admin_ui.ts. Labels still provide a way to operate the forms. | Verify replacement paths against shipped assets and inspect navigation and service icons at phone scale. | 1–2 h |
| 6 · Cluttered | Bank Teller has nine fixed choices and dark detail lines. Administration has twelve static button sites. Special Requests pages can contain 20 requests plus navigation, and the search picker allows 12 matches plus two actions. The operator map setup guide contains a single 897-character body. | Group infrequent tasks under named secondary screens, shorten list pages and split the map instructions by operator task. Retain direct access to frequent transfers. | 2–4 h |
| 7 · Confusing | Bounty Board's floating text includes up to three targets and ends with “Tap for targets, rewards, expiry & Rules / Fees.” This instruction names a touch gesture on PC and console too. The small label's actual readability is pending. | Use an input-neutral instruction and shorten the label after reviewing the approach screenshot. | 30–60 min |
| 8 · Cosmetic | Land Claim ui-main.js lines 79–82 appends the team permissions sentence after a green/red Published value without resetting the color. A neutral explanation therefore inherits a status color. | Reset before the appended line and check the true and false states. | 15–30 min |
| 9 · Cosmetic | Grave's Italian table lacks the admin key and creative item group translations. Traditional Chinese lacks the admin key translation. English has all three entries. | Supply the missing locale entries and verify native names in inventory. | 30–60 min |
| 10 · Confusing | BDS emitted three short-alias collisions at startup. Typing the bare admin or menu alias can reach the wrong service. | Check examples and help text for fully qualified commands, especially in operator instructions. Keep VCMC intact. | 15–30 min |

### Physical surfaces awaiting evidence

| Surface | Entry and expected destination | Evidence to capture on touch |
|---|---|---|
| Bank left entrance wall | Market Directory, 10×5 → market listings | From the entrance and after using a panel. Check text faces the player and labels match the listings. |
| Bank right entrance wall | Wealth Rankings, 10×5 → standings | Entrance view and opened menu. Check names and amounts at normal approach distance. |
| Former ATM/tickets wall | Special Requests, 6×2 → requests | Entrance view and opened menu. Check the smaller lettering, trim, lighting and reach. |
| Bounty Board outside bank | Approach label and lectern → bounty menu, also accessible by !bounty | Approach view and opened menu. Check overlap with the monument and the next action for an empty board. |
| Teller, shelf and stall; arena, gazebo, portal hub, map monument | Entity, shelf, entrance or registered fixture; portals and map frames also have world interactions | Historical structure receipts cover placement. Check actual approach, line of sight, displayed price, standing hitbox and nearby label overlap when doing device verification. |
| Player-placed grave and claim | Grave block/key → recovery; claim boundary/tool → selection or permission feedback | A stocked grave on phone is particularly useful. Check item wrapping, discoverability and where permission feedback appears during movement. |

Record device, GUI scale and UI profile with captures. Step 4 is pending. Geometry and fixture registration do not establish pixel readability. The [bank wall review](../bank-wall-screens-2026-10-28/README.md) verified 112 tiles and three text primitives.

## Player surface inventory

Each row groups the matching behavior and resource packs into one add-on. The appendix identifies every individual pack, registered object and detected form builder. A form site can serve many lists, states or recipients.

| Add-on | Ordinary player entry and chain | Role-specific paths | Feedback and world content |
|---|---|---|---|
| Economy · bank and market | Use teller → deposit, withdraw, transfer, recover, collect, card services, auction or template. Use card, stall, shelf or board → browse → choose listing/request → quantity or detail → confirm → receipt. | Stall owner lists, prices and restocks. Request poster collects or cancels. Operator opens setup, diagnostics, recovery, commissioning and placement. | Chat receipts, sounds, balance actionbar, teller and host entities, wall text, item displays, card, board blocks, paired chests and bank. |
| Economy · teams, competition and town | !teams → create, browse or apply; standings, hunts, compass, auction and arena menus through chat or fixtures. Gazebo host → lottery or auction; Bounty Board → targets, posting, tracking and fees. | Member sees roster, bases and leave. Officer/owner can invite or review applications. Owner manages roles and leadership. Operator registers structures, starts and services. | Chat for invitations, awards and transactions; compass actionbar, arena title/subtitle, timed announcements. Arena, gazebo, portal hub, map monument, fountain, lamp and standalone bounty monument. |
| Town milestones | Economy's verified milestone hooks feed competition and advancement progress. The separate Server Milestones source has !milestones → seven entries → detail. | Separate source also implements operator town-center setup. Its manifest UUID is absent from this release. Exercise installed Economy/Advancements entry points for release acceptance. | Standalone source plays grant sound, title/subtitle and chat broadcast. Those writes are identified separately in the evidence. |
| Gravestones | Death → placed grave and key; select key → status; use own grave → recover or review permanent discard. | Other player gets a denial. Admin key and retention/recovery paths are distinct. | Key actionbar, interaction feedback, recovery chat and sounds. Nine grave blocks, two keys and an inventory entity. |
| Advancements | Book, lectern or registered command → advancement tree, tab, progress and detail; unlock → queued toast. | Operator command → player progress, settings, reset and grant/revoke. | RawMessage translations, encoded title toast and sound; book, placeholder item, lectern and floating text. |
| Land Claim | Use compass/stick or nasa:claims event → main menu → owned claims, tools, public claims. Boundary crossing → claim info. | Member uses team base; owner/officer gets permitted actions. Personal claim editor includes access, members, transfer and deletion. Operator has separate claim administration. | Boundary and protection actionbar, bank-entry title/subtitle, chat and sounds. Selected corners and boundary visualization use world positions. |
| World Border | Travel toward or cross a configured border → warning, visible boundary or return behavior. | /worldborder:menu → dimensions, region settings, timed resize, custom areas, whitelist and confirmation. Uses DDUI. | Actionbar, chat, sounds, particles and style previews. No separate building. |
| Stalkers | Encounter entities → chase, scare, survival feedback or reset. | Config, events, section settings and reset; operator debug event command. | Title/subtitle, encoded actionbar, overlays, sounds, particles and encounter entities. |
| VCMC voice · audit only | User voice book/menus → link, voice and local settings; overlays show microphone, deafen and megaphone state. | Admin book/settings and server management menus. | Localized chat, title, subtitle, actionbar and custom form controls. Obfuscated release columns identify individual calls. Keep publisher files intact. |
| Dynamic Light | Equip, hold or move supported luminous items → nearby light changes. | No form path identified. | Temporary light blocks and item variants; no script form or direct HUD writer found. |
| Clear Glass | View placed glass and connected surroundings. | No form path. | Texture replacement; inspect in town lighting. |
| Brewing Potion Guide | Open brewing stand → brewing layout, guide and icons. | Uses the brewing-station resource UI. | Recipes, icons and text; no server form builder. |
| Silent Movement Prototype | Installed BP overrides minecraft:player. Equipment/effect behavior is reached through ordinary gameplay. | No independent form or administrative menu found. | Native player entity definition. Its test-oriented pack name is present in the release inventory. |

## Automated checks

[Asset results](assets.json) include shipped languages, object IDs, structures, missing paths, fallback candidates, collision records and JSON UI elements. [Form results](forms.json) include pack-relative file, line, column, enclosing function, bundle source module, title, body excerpt, button sites, wrapper calls, channel counts, sizing, formatting and destructive-action candidates.

- **Localization.** The scan checks literal translation references, Advancements key strings, brewing UI strings, applicable display-name components and implicit names; alternate shipped locales were compared with each pack's English catalog. There are 22 missing English candidates: 21 Dynamic Light auxiliary blocks and an Advancements placeholder. Confirm player exposure before changing helper objects. Three missing localized entries were found across two Grave locales. Runtime-composed names, player data, plugin definitions and native fallback remain runtime cases.
- **Resource paths.** Twelve unresolved literal paths, zero unresolved scanned atlas aliases. Three are the Stalker variants and seven are Economy icons. The remaining two are the voice UI's case-sensitive White path and the invisible grave storage entity's textures/null; both need client evidence of a visible defect. The 110 World Border style/color combinations resolve. Dynamic resource expressions in Advancements details require the selected item and namespace at runtime. Vanilla reference is Mojang's adjacent non-preview client sample v1.26.60.5; an absent sample path alone cannot prove a missing engine-internal sprite. [Vanilla reference](https://github.com/Mojang/bedrock-samples/tree/v1.26.60.5/resource_pack)
- **Overrides.** No cross-pack duplicate scanned texture paths, atlas keys, locale/key pairs or same-side entity identifiers. Consequently there is no competing pack winner in those categories. Intentional vanilla replacements include Clear Glass textures and the movement BP's player definition. The same entity ID on the behavior and resource sides is expected. The overlapping UI controls below need separate resolution at client load time.
- **Density.** Five forms have more than eight static button call sites. Some branches are mutually exclusive (claim editor and stall), so the count is a screening signal. Dynamically populated forms and paginated lists also appear in the candidate file. Twenty active requests on one page is a different problem from an unbounded member list. The grave preview grows with the inventory even though its literal body is short.
- **Formatting.** Colored template segments followed by interpolated text are indexed for inspection. Currency and item highlight interpolation is often intentional. Plain text appended after a colored status in the claim editor is a confirmed example of inheritance. Independent labels and separate API calls do not automatically inherit each other's style.
- **Destructive flows.** The claim transfer and member removal paths above apply directly on selection/submission. Claim deletion has a separate MessageFormData. Grave discard rechecks the original observations. Teams uses a confirmation for removal, role transfer and leave. Request cancel/fulfill/collect and teller transfers have explicit review. Code-search candidates include internal operations and delegated confirmations; the boolean in forms.json only denotes confirmation text within the enclosing function.

### Screen-channel writers and cadence

Each direct display API call has its exact file, line and column in forms.json under hud. Titles with a subtitle option write both channels in one call. No standalone updateSubtitle call was detected. The resource-pack subscribers interpret particular strings as controls.

| Pack | Writers and trigger |
|---|---|
| Economy | Wealth HUD has three mutually exclusive balance states, refreshed every 40 ticks when free. Timed screen notice writes immediately and refreshes every 20 ticks during its lease. Combat denial writes on an unauthorized attack; the hunter tracker runs on the financial tick (20 ticks), subject to eligibility and throttle. Arena checkpoint writes title/subtitle as countdown seconds change and at Fight. |
| Grave | grave.js:914 writes on key/interaction feedback and every 20 ticks with a selected grave key; requests an 80-tick wealth reservation. A held key can continuously renew it. |
| Land Claim | protection-manager.js:558 handles denied interactions and boundary/status notices. Location checks run every 10 ticks; two bank entry/change branches at 367 and 399 write a title with subtitle on transition. |
| World Border | WorldBorderManager.js:1592 handles prohibited interactions, approach, damage, safe-zone and crossing notices from the border checks. safe-teleport-loader.js:353 handles return/teleport feedback. Timing is conditional on location and action. |
| Advancements | toast.js lines 57, 62 and 70 write encoded title on grant, slide-out after 200 ticks and hide after the queued transition. Existing mock-clock evidence shows consecutive starts at 0 and 210. Preserve the [approved toast duration](../advancement-toast-duration-2026-10-28/README.md). |
| Stalkers | main.js startChase, notifySurvived and resetHud write titles at encounter transitions. showHudNotice writes actionbar feedback on event. util.js writes the scare actionbar on trigger and clears it after 70 ticks. |
| VCMC | logic.js line 1, columns 31350 and 32250 send title payloads for microphone and megaphone state. Columns 47607 and 47722 are per-message broadcasts to eligible players according to the configured actionbar or title/subtitle output. |
| Standalone milestones source | main.js:47 writes title/subtitle once on a new milestone grant. Inventory separately from installed pack writers. |

### JSON UI coexistence

The native release harness filters the manifest sequence by category. RP order written to its world file is **Economy, Clear Glass, VCMC, Stalkers, World Border, Gravestones, Advancements, Land Claim, Brewing Potion Guide, Dynamic Light**. That identifies staged order. The effective composition of competing JSON UI bindings still requires a compatible client. The element-by-element lists of all seven files are in assets.json under ui.

| Resource pack and file | Controls, modifications and routing |
|---|---|
| VCMC · ui/server_form.json | Defines server_form.long_form and custom_form, both custom hosts, native fallback panels, voice buttons, search, modal controls and RTL variants. Substring VCMC in title selects its host. §2 and other codes have private meanings inside that host. |
| Advancements · ui/server_form.json | Inserts ba_server_form_factory at the back of main_screen_content.controls. Routes long_form to ba_long_form for CUSTOMUI:BA. Also sets main_screen_content/server_form_factory.control_ids so ordinary long forms pass through ba_hideable_long_form, and custom forms reach server_form.custom_form. |
| Advancements · ui/hud_screen.json and ui/_ui_defs.json | Inserts ba_toast_root at front of root_panel. Adds bindings to title and subtitle frames, labels and backgrounds to hide CUSTOMHUD: payloads. Registers ui/ba_screen.json and ui/ba_toast.json. |
| Stalkers · ui/hud_screen.json | Filters the pntmc actionbar prefix, inserts four scare/title factories at the front of root_panel, and extends title visibility. Also defines scare images, animation and factory controls. |
| VCMC · ui/hud_screen.json | Inserts microphone, deafened and megaphone indicators at root_panel, stores title payloads in hud_content and filters vanilla title/background visibility for vcmc_* codes. Shares the title control with the other HUD patches. |
| Brewing Potion Guide · ui/_ui_defs.json | Registers uibt/brewing_layout.ui, uibt/brewing_guide.ui and uibt/brewing_icons.ui. Its separate brewing_stand_screen.json is a station screen. |

**Part B attachment proposal only.** Use a uniquely named factory inserted into server_form.main_screen_content.controls. Register a separate namespace and test action and modal routing independently. Use a leading literal token such as “[SVUI/1/grid] ”, matched only at the beginning and removed from the displayed title; reserve template and confirm tokens in the same format. Color codes alone are ambiguous and a literal token remains visible when the RP is absent. Emit plain titles while routing is disabled. A sibling insertion alone leaves the old window visible. Gate the existing default factory for those tokens only, preserving the existing Advancements wrapper and VCMC fallbacks for every other title. Check the baseline factory on-device before choosing the visibility patch. DDUI CustomForm, MessageFormData and an ActionFormData grid are distinct test cases. No client proof yet that every form type traverses this factory.

### Reproduction and limitations

Run audit_assets.py with --vanilla-cache pointing to an empty scratch directory; it downloads the versioned Mojang vanilla tree, catalogs and atlas indexes and hash-checks the release sources. Run node audit_forms.cjs with the project's TypeScript installed, or set TYPESCRIPT_PATH to a local TypeScript module. The JS syntax-tree scan covers ordinary, chained, bracket-accessed and aliased builders in the release, including minified VCMC. Columns distinguish sites on a single line. It also inventories the standalone milestones script for comparison. The release's exact bundle locations are authoritative when a source and a release artifact differ.

The size and confirmation checks are triage. Branches, delegated dialogs, repeated builders, generated names, concatenated text and rank-dependent options affect actual screen lengths and flow. Color interpolation candidates include intentional styling. A receive-side UI binding or an icon referenced by the renderer may still be invisible until a particular encounter. Device evidence is required to judge input focus, pointer and wheel behavior, clipping and HUD composition.

## Pack and form index

| Release pack | UUID prefix | Form construction sites |
|---|---|---:|
| Gravestones BP | 0db99973 | 2 |
| Economy RP | 1c6e5d47 | 0 |
| VCMC dedicated BP | 3960504b | 26 |
| Land Claim BP | 3a50d43c | 37 |
| World Border BP | 3e821d0f | 7 |
| Silent Movement BP | 48e422e3 | 0 |
| Clear Glass RP | 5499ad8a | 0 |
| Dynamic Light BP | 657087d5 | 0 |
| VCMC RP | 73f2c582 | 0 |
| Economy BP | 8f3b2a14 | 174 |
| Stalkers RP | a4c9e6d2 | 0 |
| World Border RP | a7f3c8e2 | 0 |
| Gravestones RP | b17af4d5 | 0 |
| Advancements BP | b8e4f9c2 | 12 |
| Advancements RP | c7d8e9f1 | 0 |
| Land Claim RP | c99fc491 | 0 |
| Brewing Potion Guide RP | d4a9f04d | 0 |
| Stalkers BP | f3a8c21e | 5 |
| Dynamic Light RP | f94c7e73 | 0 |

The following tables list compiled construction sites and the source-only comparison. Dynamic screens use the title expression or builder name. Some constructors are alternative implementations of one screen. The machine-readable inventory includes button expressions and shared-helper call sites.

### Gravestones BP

| Screen title or enclosing builder | Bedrock builder | File and location |
|---|---|---|
| 'Your gravestone' | ActionFormData | grave-recovery-menu.js L25:32 |
| 'Permanently discard items?' | MessageFormData | grave-recovery-menu.js L33:35 |

### VCMC dedicated BP

| Screen title or enclosing builder | Bedrock builder | File and location |
|---|---|---|
| _0x461e21(_0x4e1a04,_0x4cd908,_0x2f031e)+_0xa5a053 | ActionFormData | logic.js L1:80700 |
| _0x461e21(_0x4e1a04,_0x4cd908,_0x2f031e) | ActionFormData | logic.js L1:82309 |
| _0x461e21(_0x4e1a04,_0x4cd908,_0x2f031e) | ModalFormData | logic.js L1:83994 |
| _0x461e21(_0x143be5,'global_settings_title') | ModalFormData | logic.js L1:85328 |
| _0x461e21(_0x229aaf,'admin_create_group_title') | ModalFormData | logic.js L1:91837 |
| _0x461e21(_0x1e880a,'admin_manage_group_title',{'name':_0x323c96['name']}) | ActionFormData | logic.js L1:93261 |
| _0x461e21(_0x1080c8,'btn_admin_add_players') | ActionFormData | logic.js L1:95067 |
| _0x461e21(_0x29ed78,'admin_add_gamertag_title') | ModalFormData | logic.js L1:96884 |
| _0x461e21(_0x1442b8,'btn_admin_remove_players') | ActionFormData | logic.js L1:98740 |
| _0x461e21(_0x5b7dc9,'admin_rename_group_title') | ModalFormData | logic.js L1:100187 |
| _0x461e21(_0x43f0fe,'group_voice_settings_title') | ModalFormData | logic.js L1:101059 |
| _0x461e21(_0x5d75e6,'admin_delete_group_title') | ActionFormData | logic.js L1:101974 |
| _0x67bbb==='ar'?'VCMC\x20Menu'+_0x254a17:'VCMC\x20Menu' | ActionFormData | logic.js L1:103720 |
| _0x461e21(_0x56a15d,'my_settings_title') | ActionFormData | logic.js L1:104596 |
| _0x461e21(_0x5839fc,'user_volume_title',{'name':_0x4f3cd1}) | ModalFormData | logic.js L1:107814 |
| _0x461e21(_0x5839fc,'user_volume_title',{'name':_0x4f3cd1}) | ModalFormData | logic.js L1:108061 |
| _0x461e21(_0x44514e,'my_settings_title') | ModalFormData | logic.js L1:111269 |
| _0x461e21(_0x570a3a,'groups_title') | ActionFormData | logic.js L1:117281 |
| _0x461e21(_0x588df7,'group_members_title',{'name':_0x32d996['name']}) | ActionFormData | logic.js L1:120010 |
| _0x461e21(_0x267a71,'group_invitation_title',{'name':_0x23cc94['name']}) | ActionFormData | logic.js L1:124565 |
| _0x461e21(_0x24dfbd,'create_group_title') | ModalFormData | logic.js L1:125744 |
| _0x461e21(_0x5d0f8c,'manage_group_title',{'name':_0x5f3fcc['name']}) | ActionFormData | logic.js L1:127432 |
| _0x461e21(_0x13e229,'group_voice_settings_title') | ModalFormData | logic.js L1:128471 |
| _0x461e21(_0x156f09,'delete_group_title') | ActionFormData | logic.js L1:129798 |
| _0x461e21(_0x27961f,'admin_password_warning_title',{'name':_0x2469af['name']}) | ActionFormData | logic.js L1:132451 |
| _0x461e21(_0x27961f,'password_title',{'name':_0x2469af['name']}) | ModalFormData | logic.js L1:132977 |

### Land Claim BP

| Screen title or enclosing builder | Bedrock builder | File and location |
|---|---|---|
| "Confirm Claim" | MessageFormData | protection-manager.js L474:26 |
| "Admin Panel" | ActionFormData | ui-admin.js L10:18 |
| "§cPurge Claims" | ActionFormData | ui-admin.js L31:18 |
| "Global Default Settings" | ActionFormData | ui-admin.js L54:18 |
| "Set Claim Tool" | ModalFormData | ui-admin.js L79:18 |
| "Set Default Claim Count" | ModalFormData | ui-admin.js L101:18 |
| "Set Default Max Size" | ModalFormData | ui-admin.js L118:18 |
| "Server Claims" | ActionFormData | ui-admin.js L136:18 |
| "Select Player" | ActionFormData | ui-admin.js L149:18 |
| ${targetName}'s Claims | ActionFormData | ui-admin.js L162:18 |
| "Select Player to Set Limits" | ActionFormData | ui-admin.js L174:18 |
| Set Limits for ${targetName} | ActionFormData | ui-admin.js L186:18 |
| Set Claim Count for ${targetName} | ModalFormData | ui-admin.js L201:18 |
| Set Max Size for ${targetName} | ModalFormData | ui-admin.js L219:18 |
| "Land Claim Menu" | ActionFormData | ui-main.js L16:18 |
| Info: ${claim.name} | MessageFormData | ui-main.js L51:34 |
| "My Claims" | ActionFormData | ui-main.js L62:18 |
| Manage: ${claim.name} | ActionFormData | ui-main.js L80:18 |
| "Transfer Ownership" | ModalFormData | ui-main.js L147:18 |
| Activity Log: ${claim.name} | ActionFormData | ui-main.js L182:18 |
| "Manage Flags" | ActionFormData | ui-main.js L215:18 |
| "Set Custom Messages" | ModalFormData | ui-main.js L240:18 |
| "Rename Claim" | ModalFormData | ui-main.js L276:18 |
| "Manage Members" | ActionFormData | ui-main.js L299:18 |
| "Remove Member" | ActionFormData | ui-main.js L315:28 |
| "Add Member" | ModalFormData | ui-main.js L344:18 |
| "Manage Bans" | ActionFormData | ui-main.js L376:18 |
| "Unban Player" | ActionFormData | ui-main.js L392:28 |
| "Ban Online Player" | ModalFormData | ui-main.js L421:18 |
| "§cConfirm Deletion" | MessageFormData | ui-main.js L457:18 |
| "Published Claims" | ActionFormData | ui-main.js L475:18 |
| claim.name | ActionFormData | ui-main.js L503:18 |
| "Server Statistics" | ActionFormData | ui-main.js L540:18 |
| "Most Popular Claims" | ActionFormData | ui-main.js L554:18 |
| "Largest Claims" | ActionFormData | ui-main.js L569:18 |
| "Top Land Owners" | ActionFormData | ui-main.js L584:18 |
| "Community Hubs" | ActionFormData | ui-main.js L604:18 |

### World Border BP

| Screen title or enclosing builder | Bedrock builder | File and location |
|---|---|---|
| ${COLORS.HIGHLIGHT}World Border | CustomForm | Menu.js L104:22 |
| ${COLORS.HIGHLIGHT}${title} | CustomForm | Menu.js L231:22 |
| ${COLORS.HIGHLIGHT}Resize ${title} | CustomForm | Menu.js L508:22 |
| ${COLORS.HIGHLIGHT}Custom Areas | CustomForm | Menu.js L580:22 |
| ${COLORS.HIGHLIGHT}Create Area | CustomForm | Menu.js L629:22 |
| ${COLORS.HIGHLIGHT}Bypass Whitelist | CustomForm | Menu.js L718:22 |
| title | CustomForm | ddui.js L67:18 |

### Economy BP

| Screen title or enclosing builder | Bedrock builder | File and location |
|---|---|---|
| "Daily Crown Auction" | ActionFormData | src/gameplay/crown_auction_ui.ts · bundle L763:20 |
| Bid: ${lotName(auction.day)} | ModalFormData | src/gameplay/crown_auction_ui.ts · bundle L780:32 |
| "Confirm Crown bid" | MessageFormData | src/gameplay/crown_auction_ui.ts · bundle L788:34 |
| "Ranked Crown bidders" | ActionFormData | src/gameplay/crown_auction_ui.ts · bundle L814:18 |
| clean(chosen.displayName) | ActionFormData | src/gameplay/crown_auction_ui.ts · bundle L831:11 |
| "My Crown Rewards" | ActionFormData | src/gameplay/crown_auction_ui.ts · bundle L842:18 |
| lotName(chosen.day) | ActionFormData | src/gameplay/crown_auction_ui.ts · bundle L859:11 |
| Crown Calendar \u2014 ${page + 1}/4 | ActionFormData | src/gameplay/crown_auction_ui.ts · bundle L869:18 |
| lot.name | ActionFormData | src/gameplay/crown_auction_ui.ts · bundle L884:11 |
| "Crown Auction Rewards" | ActionFormData | src/gameplay/crown_auction_ui.ts · bundle L894:20 |
| "Collect Crown reward" | MessageFormData | src/gameplay/crown_auction_ui.ts · bundle L914:29 |
| title2 | ActionFormData | src/gameplay/teams_ui.ts · bundle L11912:18 |
| title2 | MessageFormData | src/gameplay/teams_ui.ts · bundle L11938:26 |
| title2 | ModalFormData | src/gameplay/teams_ui.ts · bundle L11944:26 |
| "Create Team" | ModalFormData | src/gameplay/teams_ui.ts · bundle L11958:26 |
| "§6SMP Slayer Standings" | ActionFormData | src/gameplay/slayer_standings.ts · bundle L18629:20 |
| §6Slayer: ${selected.displayName} | ActionFormData | src/gameplay/slayer_standings.ts · bundle L18674:26 |
| "§6Glory Elo Standings" | ActionFormData | src/gameplay/slayer_standings.ts · bundle L18706:20 |
| §6Gladiator: ${selected.displayName} | ActionFormData | src/gameplay/slayer_standings.ts · bundle L18750:26 |
| "§6Colosseum Duel Setup" | ModalFormData | src/gameplay/combat_ui.ts · bundle L18817:18 |
| "§6Imperial Colosseum" | ActionFormData | src/gameplay/combat_ui.ts · bundle L18866:18 |
| "§6Colosseum Wager Economics" | ActionFormData | src/gameplay/combat_ui.ts · bundle L18930:18 |
| "§6Saturday Mega Lottery" | ActionFormData | src/gameplay/combat_ui.ts · bundle L18980:18 |
| "§6Buy Mega Lottery Tickets" | ModalFormData | src/gameplay/combat_ui.ts · bundle L19026:18 |
| "§6Mega Lottery Rules" | ActionFormData | src/gameplay/combat_ui.ts · bundle L19080:18 |
| "Colosseum" | ActionFormData | src/gameplay/arena_modes_ui.ts · bundle L19099:18 |
| format === "ffa" ? "Join FFA Practice?" : Join casual ${format}? | MessageFormData | src/gameplay/arena_modes_ui.ts · bundle L19118:29 |
| "Saturday Mega Lottery" | ActionFormData | src/gameplay/financial_gameplay.ts · bundle L19943:15 |
| "Confirm Mega entries" | MessageFormData | src/gameplay/financial_gameplay.ts · bundle L19956:34 |
| "Daily Lottery" | ActionFormData | src/gameplay/financial_gameplay.ts · bundle L19984:22 |
| "Confirm Daily entries" | MessageFormData | src/gameplay/financial_gameplay.ts · bundle L19999:32 |
| "Royal Treasury replenishment" | ModalFormData | src/gameplay/financial_gameplay.ts · bundle L20020:28 |
| "Bounties" | ActionFormData | src/gameplay/financial_gameplay.ts · bundle L20049:72 |
| "Bounty Rules & Fees" | ActionFormData | src/gameplay/financial_gameplay.ts · bundle L20060:11 |
| Hunt ${name(state2, target)} | ActionFormData | src/gameplay/financial_gameplay.ts · bundle L20065:24 |
| "Post bounty" | ModalFormData | src/gameplay/financial_gameplay.ts · bundle L20104:28 |
| "Confirm Bounty Contribution" | MessageFormData | src/gameplay/financial_gameplay.ts · bundle L20109:27 |
| "My contributions" | ActionFormData | src/gameplay/financial_gameplay.ts · bundle L20123:83 |
| "My bounty trophies" | ActionFormData | src/gameplay/financial_gameplay.ts · bundle L20138:20 |
| "Hall of Fame" | ActionFormData | src/gameplay/financial_gameplay.ts · bundle L20189:18 |
| "Server Day 0 World Map" | ActionFormData | src/gameplay/map_setup_ui.ts · bundle L21952:20 |
| "Prepare the Final 64 Maps" | ActionFormData | src/gameplay/map_setup_ui.ts · bundle L21962:15 |
| "World Map Setup" | ModalFormData | src/gameplay/map_setup_ui.ts · bundle L21966:57 |
| "Mounting Rows" | ActionFormData | src/gameplay/map_setup_ui.ts · bundle L21979:23 |
| Row ${row}: West \u2192 East | ActionFormData | src/gameplay/map_setup_ui.ts · bundle L21984:59 |
| Map Row ${row}, Column ${column} | ActionFormData | src/gameplay/map_setup_ui.ts · bundle L21995:15 |
| Record Row ${row}, Column ${column} | ModalFormData | src/gameplay/map_setup_ui.ts · bundle L21999:33 |
| "Lottery & Auctions" | ActionFormData | src/gameplay/gazebo_service.ts · bundle L22195:28 |
| selected === 3 ? "My Entries & Rewards" : "Rules & Times" | ActionFormData | src/gameplay/gazebo_service.ts · bundle L22234:13 |
| "Launch Competitive Season" | MessageFormData | src/gameplay/competition_setup.ts · bundle L22271:32 |
| "Civic town setup" | ActionFormData | src/gameplay/civic_setup.ts · bundle L22507:16 |
| "Save Central Town boundary" | MessageFormData | src/gameplay/civic_setup.ts · bundle L22523:28 |
| "Register placed civic structure" | ModalFormData | src/gameplay/civic_setup.ts · bundle L22547:16 |
| Register ${zone2.name} | MessageFormData | src/gameplay/civic_setup.ts · bundle L22568:25 |
| "Finish Bank Setup" | MessageFormData | src/gameplay/bank_setup.ts · bundle L22603:26 |
| "Link Counter & Shelf" | ActionFormData | src/gameplay/storefront_setup.ts · bundle L22751:20 |
| Stall ${String(bay.bayNumber).padStart(2, "0")} | ActionFormData | src/gameplay/storefront_setup.ts · bundle L22777:28 |
| "Choose Storefront Position" | ActionFormData | src/gameplay/storefront_setup.ts · bundle L22788:26 |
| "Confirm Storefront Link" | MessageFormData | src/gameplay/storefront_setup.ts · bundle L22846:28 |
| "Staff Diamond Reserve" | ActionFormData | src/gameplay/staff_reserve_setup.ts · bundle L22925:24 |
| "Choose Staff Chest Point" | ModalFormData | src/gameplay/staff_reserve_setup.ts · bundle L22939:25 |
| "Register Staff Diamond Reserve" | MessageFormData | src/gameplay/staff_reserve_setup.ts · bundle L22952:32 |
| "Saved Arena Move" | ActionFormData | src/gameplay/arena_height_move_ui.ts · bundle L22983:13 |
| "Existing Arena Ground Height" | ModalFormData | src/gameplay/arena_height_move_ui.ts · bundle L22997:57 |
| "Review Existing Arena Height Move" | ActionFormData | src/gameplay/arena_height_move_ui.ts · bundle L23004:24 |
| "Move This Exact Arena?" | MessageFormData | src/gameplay/arena_height_move_ui.ts · bundle L23021:32 |
| "Gazebo Host Setup" | ModalFormData | src/gameplay/gazebo_host_setup.ts · bundle L23044:26 |
| replace ? "Replace Gazebo Host?" : "Set Up Gazebo Host?" | MessageFormData | src/gameplay/gazebo_host_setup.ts · bundle L23049:26 |
| "Register placed arena" | ModalFormData | src/gameplay/arena_setup_ui.ts · bundle L27440:28 |
| "Confirm arena geometry" | MessageFormData | src/gameplay/arena_setup_ui.ts · bundle L27458:27 |
| "Structure Placement" | ActionFormData | src/gameplay/civic_placement_ui.ts · bundle L27497:22 |
| CIVIC_NAMES[kind] | ActionFormData | src/gameplay/civic_placement_ui.ts · bundle L27511:22 |
| Place ${CIVIC_NAMES[kind]} | ModalFormData | src/gameplay/civic_placement_ui.ts · bundle L27533:26 |
| Place ${CIVIC_NAMES[kind]}? | MessageFormData | src/gameplay/civic_placement_ui.ts · bundle L27546:27 |
| "§4Recovery & Admin Audit Tools" | ActionFormData | src/gameplay/admin_recovery_tools.ts · bundle L27674:16 |
| §eDiagnostics JSON (${safeIndex + 1}/${chunks.length}) | ModalFormData | src/gameplay/admin_recovery_tools.ts · bundle L27721:16 |
| "§cFenced Operation Reconciliation" | ModalFormData | src/gameplay/admin_recovery_tools.ts · bundle L27754:22 |
| "§4\u26A0 RECONCILIATION SAFETY ATTESTATION" | MessageFormData | src/gameplay/admin_recovery_tools.ts · bundle L27772:23 |
| "§bMilestone Attestation Gateway" | ActionFormData | src/gameplay/admin_recovery_tools.ts · bundle L27859:16 |
| "§6Reconcile Milestone #8" | ModalFormData | src/gameplay/admin_recovery_tools.ts · bundle L27864:20 |
| §bAttest ${targetMilestone.label} | ModalFormData | src/gameplay/admin_recovery_tools.ts · bundle L27924:19 |
| "§dOperator Audit History" | MessageFormData | src/gameplay/admin_recovery_tools.ts · bundle L27987:16 |
| "§dBlocked Recovery Review" | ModalFormData | src/gameplay/blocked_recovery_review.ts · bundle L28026:16 |
| "§4Central Bank Administration" | ActionFormData | src/gameplay/admin_ui.ts · bundle L28207:20 |
| "§eBank Diagnostics" | MessageFormData | src/gameplay/admin_ui.ts · bundle L28282:16 |
| "§bBank Setup & Commissioning" | ActionFormData | src/gameplay/admin_ui.ts · bundle L28289:16 |
| "§eBank Placement Preview" | ModalFormData | src/gameplay/admin_ui.ts · bundle L28295:19 |
| "§eConfirm Bank Placement" | MessageFormData | src/gameplay/admin_ui.ts · bundle L28318:21 |
| "§bRegister Bank Placement" | ModalFormData | src/gameplay/admin_ui.ts · bundle L28338:19 |
| "§aCommission Central Bank" | MessageFormData | src/gameplay/admin_ui.ts · bundle L28369:21 |
| "§6Central Bank Maintenance" | ModalFormData | src/gameplay/admin_ui.ts · bundle L28399:17 |
| "§aAdjust Coin Balance" | ModalFormData | src/gameplay/admin_ui.ts · bundle L28415:17 |
| §aConfirm ${action} Operation | MessageFormData | src/gameplay/admin_ui.ts · bundle L28441:19 |
| "§cForeclose Market Stall" | ModalFormData | src/gameplay/admin_ui.ts · bundle L28470:17 |
| "§cConfirm Stall Foreclosure" | MessageFormData | src/gameplay/admin_ui.ts · bundle L28487:19 |
| "§dAudit Log & Quarantines" | ActionFormData | src/gameplay/admin_ui.ts · bundle L28518:16 |
| "§eAudit Operations Log" | MessageFormData | src/gameplay/admin_ui.ts · bundle L28533:21 |
| "§dQuarantine Review" | MessageFormData | src/gameplay/admin_ui.ts · bundle L28545:25 |
| "§dPending Quarantined Incidents" | ActionFormData | src/gameplay/admin_ui.ts · bundle L28549:19 |
| "§6SMP Wealth Registry" | ActionFormData | src/gameplay/leaderboard_ui.ts · bundle L29195:20 |
| "§6Account Details" | ActionFormData | src/gameplay/leaderboard_ui.ts · bundle L29234:30 |
| "§6Account Details" | ActionFormData | src/gameplay/leaderboard_ui.ts · bundle L29251:26 |
| "§6Market Stall Directory" | ActionFormData | src/gameplay/leaderboard_ui.ts · bundle L29308:20 |
| §6${currentStall.displayName} | ActionFormData | src/gameplay/leaderboard_ui.ts · bundle L29397:16 |
| "Requested item" | ActionFormData | src/gameplay/special_requests_ui.ts · bundle L29660:24 |
| "Find an item" | ModalFormData | src/gameplay/special_requests_ui.ts · bundle L29664:28 |
| "Choose requested item" | ActionFormData | src/gameplay/special_requests_ui.ts · bundle L29679:22 |
| "Inventory example" | ActionFormData | src/gameplay/special_requests_ui.ts · bundle L29708:16 |
| "Item Requests" | ActionFormData | src/gameplay/special_requests_ui.ts · bundle L29727:28 |
| Request ${itemName(item2.typeId)} | ModalFormData | src/gameplay/special_requests_ui.ts · bundle L29732:28 |
| "Confirm Item Request" | MessageFormData | src/gameplay/special_requests_ui.ts · bundle L29739:34 |
| own ? "My requests and deliveries" : "Open Item Requests" | ActionFormData | src/gameplay/special_requests_ui.ts · bundle L29757:20 |
| action | MessageFormData | src/gameplay/special_requests_ui.ts · bundle L29780:34 |
| "Link placed double chest" | ActionFormData | src/gameplay/storage_builder.ts · bundle L29826:18 |
| "Chest purpose" | ActionFormData | src/gameplay/storage_builder.ts · bundle L29833:26 |
| "Netherite Upgrade Template" | MessageFormData | src/gameplay/template_shop_ui.ts · bundle L36932:26 |
| "Transfer coins" | ActionFormData | src/gameplay/transfers_ui.ts · bundle L37055:18 |
| Send to ${chosen.displayName} | ModalFormData | src/gameplay/transfers_ui.ts · bundle L37082:30 |
| "Confirm transfer" | MessageFormData | src/gameplay/transfers_ui.ts · bundle L37090:32 |
| "Automatic Restocking" | ActionFormData | src/gameplay/restock_ui.ts · bundle L37122:120 |
| "Exact restock template" | ActionFormData | src/gameplay/restock_ui.ts · bundle L37131:21 |
| "Restock template" | ActionFormData | src/gameplay/restock_ui.ts · bundle L37152:26 |
| "Choose buffer stock" | ActionFormData | src/gameplay/restock_ui.ts · bundle L37179:18 |
| "Buffer quantity" | ModalFormData | src/gameplay/restock_ui.ts · bundle L37188:30 |
| item2.ordinary ? "Deposit restock buffer" : "Approve this exact special stack" | MessageFormData | src/gameplay/restock_ui.ts · bundle L37195:27 |
| "Collect unused market stock" | ActionFormData | src/gameplay/restock_ui.ts · bundle L37220:72 |
| "Return unused buffer stock" | MessageFormData | src/gameplay/restock_ui.ts · bundle L37237:29 |
| "Bank Card Services" | ActionFormData | src/gameplay/player_services_ui.ts · bundle L37263:26 |
| "Confirm bank service" | MessageFormData | src/gameplay/player_services_ui.ts · bundle L37278:27 |
| "§6Bank Teller" | ActionFormData | src/gameplay/teller_ui.ts · bundle L37378:20 |
| "Collect earnings" | MessageFormData | src/gameplay/teller_ui.ts · bundle L37436:26 |
| "§6Deposit Diamonds" | ModalFormData | src/gameplay/teller_ui.ts · bundle L37481:17 |
| "§6Confirm Diamond Deposit" | MessageFormData | src/gameplay/teller_ui.ts · bundle L37496:23 |
| "§bWithdraw Diamonds" | ModalFormData | src/gameplay/teller_ui.ts · bundle L37578:17 |
| "§bConfirm Diamond Withdrawal" | MessageFormData | src/gameplay/teller_ui.ts · bundle L37593:23 |
| "§dPending Item Recoveries" | ActionFormData | src/gameplay/teller_ui.ts · bundle L37725:16 |
| "§dClaim Quarantined Item" | MessageFormData | src/gameplay/teller_ui.ts · bundle L37744:23 |
| title2 | MessageFormData | src/gameplay/teller_ui.ts · bundle L37802:16 |
| live.displayName | ActionFormData | src/gameplay/catalog_ui.ts · bundle L37865:20 |
| title(captured) | ActionFormData | src/gameplay/catalog_ui.ts · bundle L37892:25 |
| "Quantity & Offers" | ModalFormData | src/gameplay/catalog_ui.ts · bundle L37913:34 |
| "Confirm Purchase" | MessageFormData | src/gameplay/catalog_ui.ts · bundle L37928:31 |
| feature | MessageFormData | src/gameplay/market_owner_ui.ts · bundle L38014:26 |
| "New Pack Listing" | ModalFormData | src/gameplay/market_owner_ui.ts · bundle L38029:27 |
| Component ${component + 1}/${choice + 1} | ActionFormData | src/gameplay/market_owner_ui.ts · bundle L38046:68 |
| Component ${component + 1} Quantity | ModalFormData | src/gameplay/market_owner_ui.ts · bundle L38069:30 |
| "Confirm Pack Listing" | MessageFormData | src/gameplay/market_owner_ui.ts · bundle L38080:29 |
| "Quantity Offers" | ActionFormData | src/gameplay/market_owner_ui.ts · bundle L38126:100 |
| "Edit Quantity Offers" | ModalFormData | src/gameplay/market_owner_ui.ts · bundle L38148:39 |
| "Confirm Quantity Offers" | MessageFormData | src/gameplay/market_owner_ui.ts · bundle L38166:27 |
| "Choose Listing Stock" | ActionFormData | src/gameplay/market_owner_ui.ts · bundle L38197:71 |
| "Purchase Size & Price" | ModalFormData | src/gameplay/market_owner_ui.ts · bundle L38215:88 |
| "Total Listing Stock" | ModalFormData | src/gameplay/market_owner_ui.ts · bundle L38222:29 |
| "Confirm Stock Listing" | MessageFormData | src/gameplay/market_owner_ui.ts · bundle L38229:26 |
| "Listing Shelf" | ActionFormData | src/gameplay/display_samples_ui.ts · bundle L38279:18 |
| "Return Original Samples" | MessageFormData | src/gameplay/display_samples_ui.ts · bundle L38292:29 |
| "Choose Listing Display" | ActionFormData | src/gameplay/display_samples_ui.ts · bundle L38317:22 |
| "§6Claim Market Stall" | ModalFormData | src/gameplay/stall_ui.ts · bundle L38427:19 |
| "§6Confirm Stall Claim" | MessageFormData | src/gameplay/stall_ui.ts · bundle L38439:19 |
| §6Stall: ${stall.displayName} | ActionFormData | src/gameplay/stall_ui.ts · bundle L38477:16 |
| "§6Confirm Capacity Upgrade" | MessageFormData | src/gameplay/stall_ui.ts · bundle L38559:19 |
| "§6Your Active Listings" | ActionFormData | src/gameplay/stall_ui.ts · bundle L38619:16 |
| §6Listing: ${itemName2} | ActionFormData | src/gameplay/stall_ui.ts · bundle L38635:16 |
| "§eReprice Lot" | ModalFormData | src/gameplay/stall_ui.ts · bundle L38650:21 |
| "§eConfirm Reprice" | MessageFormData | src/gameplay/stall_ui.ts · bundle L38663:21 |
| "§cConfirm Delist" | MessageFormData | src/gameplay/stall_ui.ts · bundle L38711:21 |
| "§6List Item For Sale" | ModalFormData | src/gameplay/stall_ui.ts · bundle L38816:19 |
| "§6Confirm Listing" | MessageFormData | src/gameplay/stall_ui.ts · bundle L38841:21 |
| "§eRename Market Stall" | ModalFormData | src/gameplay/stall_ui.ts · bundle L38896:19 |
| "§c\u26A0 Abandon Market Stall" | MessageFormData | src/gameplay/stall_ui.ts · bundle L38931:19 |
| §6${stall.displayName} | ActionFormData | src/gameplay/stall_ui.ts · bundle L38997:16 |
| "§6Confirm Purchase" | MessageFormData | src/gameplay/stall_ui.ts · bundle L39043:19 |
| title2 | MessageFormData | src/gameplay/stall_ui.ts · bundle L39110:16 |
| "§6Central Bank Card" | ActionFormData | src/gameplay/card_ui.ts · bundle L39171:18 |

### Advancements BP

| Screen title or enclosing builder | Bedrock builder | File and location |
|---|---|---|
| title | CustomForm | features/admin.js L59:16 |
| text("ba.admin.menu.title") | CustomForm | features/admin.js L99:16 |
| text("ba.admin.view.title") | CustomForm | features/admin.js L121:16 |
| tr("ba.admin.dd.player_tab_title", nameOf(id), rawOf(tab?.title ?? tabId)) | CustomForm | features/admin.js L193:16 |
| text("ba.admin.stats.title") | CustomForm | features/admin.js L294:16 |
| text("ba.settings.title") | CustomForm | features/admin.js L333:16 |
| text("ba.admin.dd.about_title") | CustomForm | features/admin.js L360:16 |
| text("ba.admin.global_reset.title") | CustomForm | features/admin.js L384:16 |
| text("ba.book.menu.title") | CustomForm | features/book.js L35:16 |
| { rawtext: [rawOf(adv.title)] } | CustomForm | ui/details.js L59:16 |
| { translate: "ba.progress.title" } | CustomForm | ui/inProgress.js L24:16 |
| screenTitle(false, buttons.length) | ActionFormData | ui/screen.js L85:16 |

### Stalkers BP

| Screen title or enclosing builder | Bedrock builder | File and location |
|---|---|---|
| section.modalTitle | ModalFormData | config.js L623:13 |
| section.modalTitle | ActionFormData | config.js L681:17 |
| "Reset to defaults" | MessageFormData | config.js L707:14 |
| "Twixxel's Stalkers Config" | ActionFormData | config.js L730:15 |
| "Events" | ActionFormData | config.js L748:13 |

### Server Milestones · separate source

| Screen title or enclosing builder | Bedrock builder | File and location |
|---|---|---|
| "§6Server Milestones" | ActionFormData | main.js L197:16 |
| ${m.color}${m.name} | MessageFormData | main.js L220:22 |

