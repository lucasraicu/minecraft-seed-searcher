# Central Bank Economy delivery — release candidate

Built for BDS1.26.52.3 / Bedrock26.52, with explicitly approved Beta APIs. This is a configurable installable candidate, not a certified live-server release.

- [Combined addon](../../server-addons/economy/dist/Central_Bank_Economy.mcaddon)
- [BDS installation ZIP](../../server-addons/economy/dist/Central_Bank_Economy_BDS.zip)
- [Installation](../../server-addons/economy/docs/INSTALL.md), [player guide](../../server-addons/economy/docs/PLAYER_GUIDE.md), [recovery guide](../../server-addons/economy/docs/ADMIN_RECOVERY.md)
- [Full approved plan](../../docs/server/BEDROCK_ECONOMY_IMPLEMENTATION_PLAN.md)

Includes the reconstructed original bank,18 supplemental shop markers, diamond/coin teller, bank card, persistent listings and real-stack escrow, offline seller payouts, leaderboards/display, operator controls, audited recovery and the corrected eight-milestone companion. The original user milestones pack was reviewed and remains unchanged/inactive to avoid duplicate awards.

## Independent verification

201 automated checks passed: core41, runtime16, bank16, gameplay86, strict packaging21, foundation packaging21. Strict TypeScript and harness self-tests20+7 passed. All six deliverables reproduce byte-identically. Exact final archive combined-stack startup PASS with no content errors, healthy zero-supply invariant, commands registered and chat aliases available. Receipt: [DELIVERY_BDS.json](DELIVERY_BDS.json). The preceding candidate also passed80.62s headless observation; this is not a multiplayer/load test.

Final mcaddon SHA256: `72f407fb6e3fa13b52369b43fda82b87d00cb4072c9358c7256e229ef02e7ad0`. Other hashes: [DELIVERY_MANIFEST.json](DELIVERY_MANIFEST.json). BDS budgets charged: automated256.72/1800s; idle observation86.04/900s. One bounded4CPU/4GiB BDS instance at a time; no live server was modified.

## Outstanding acceptance gates

1. Real authenticated clients: trading races, restart/offline identity, payload round trips, shop reachability/sign/display appearance, ordinary-member access, claim protections and hazards, touch/controller forms,20-client load.
2. Automatic voice, owned-homestead sleep and actual border-repulsion milestone hooks (#2/#4/#6) remain unverified. Audited manual operator attestation does not certify those integrations.
3. All shulker boxes and bundles, including empty ones, are refused before removal. Supporting their opaque contents remains a material broad-item acceptance issue. Books/maps/potions still need client fidelity tests.
4. Original LandClaim4.0 requests unavailable beta module versions. Startup passed only after the authorized exact two dependency changes in a disposable copy. Originals remain untouched; the delivery contains no third-party packs. Live compatibility still requires a compatible vendor release or separately reviewed deployment change, then claim/public-access testing.
5. Original malformed bank bytes are preserved outside runtime archives. The reconstructed bank loads33x32x37 in BDS and matches39064/39072 source blocks/states; eight differences remain documented. It is not an exact native-export replacement.

Gemini High supplied implementation proposals and independent critiques; Codex reviewed/corrected integration and independently ran all verification. Final physical review and blocked-review dispositions are retained beside this report. No server-ready completion claim or completion notification was issued.
