# Setup usability 1.3.1 installation review

Candidate SHA256: `1927428aa06b0f549d75fe5abd1b0b9f25dc49f9e91e80ad94d9a61d9739c47a`
Review SHA256: `df824faf9994d8b5e94b577009d3235127e7f36081c33060bb18c7ad883f6a6d`

Change 3 packs / 14 pack files; preserve 16 other packs. Update only the selected pack version references in both existing worlds. No blocks are placed or removed by this installation; no arena move, season launch or Day0 freeze is performed.

The default installer command is read-only. Execution requires separate approval of this exact review hash. It cleanly stops the existing test server, verifies a paired world/BP/RP/config backup, installs the reviewed packs, verifies unchanged stopped world data, restarts and checks runtime health/backing/proof stamps. Failure restores the verified paired state; a failed rollback keeps automatic restart disabled.

| Pack | File | Before SHA256 | After SHA256 |
| --- | --- | --- | --- |
| pack.name | entity/lottery_host.entity.json | added | c4b7524440c90f12f9783068d72b02ae873a13fd1f120fc0b3b9e738d7fa33f8 |
| pack.name | font/glyph_E6.png | added | b82094e7565580f1b9cd59b44134e22dc1d28fe2fd282435c7615a2e11088dd3 |
| pack.name | manifest.json | 7374120fb41ace45a89f98d8828c53e5c2b15a0d98e17f25d6e1797f9efeb436 | 30c91935a66e352b05b399cc2659bb9a446d32e81be79db4421b65672528f850 |
| pack.name | texts/en_US.lang | e1f322a9f166dcb45d712359d77c217ffe16e0391a3cac133d6f9375ecc6d313 | f9c33b083c0be401dabbeac8f1ca984fe5d38bd70b4886be6f144eee74859baa |
| pack.name | textures/item_texture.json | fe8f60eb4229b3a1f665784355568bffb3aedd50449ac0e35ea39b79139b2fef | 328b064257eca5cd81beef3065622d182653865ed633138e1fc5e5359d053ebe |
| The land claim Addon[4.0.0] | scripts/bank-bridge.js | 6be480f484deb90c4b86d323df9281e0604818ed45543718fecfbe244bc63117 | b204f8c65b27e15b08540769212a53a748117259b9d8071762519e1cb25b1dd7 |
| pack.name | blocks/lottery_terminal.json | c8ed85bc9ad884bf037d9fb44ab97618ea44538b75cd09406b7fffaa91cf06f2 | fe50b118a1d011fa275b12e391be04b5b6591a088543f4bb33d288af1eeb035c |
| pack.name | blocks/market_stall.json | bbfbfdc2aa4a28c6f0b3ee4c8310dfbcfac27d7a402145d22a5ed5068f7151b4 | 3d79e461eb1b624b4b028102a5d0b9e9b86b05f0cc74742bc55739e0e224cb26 |
| pack.name | entities/lottery_host.json | added | 6b59a1b0857e0dc9e337a12081d2a3b1e12be8ed14c1057ed3e05c3fbf5cd86e |
| pack.name | entities/teller.json | 3165e1a881375aa225d3e14e4845ba7643e8f50ec099de6ed1dee2f354b5a4ed | 721bfa81ce6345e500c305ee2239385bcb2a6be43728b1ff93f804b36316e8a6 |
| pack.name | items/admin_tool.json | added | 9008f371a63b968558a110c5d01e2bad64bf648e56a2bc612a1d3ef0fba56b38 |
| pack.name | manifest.json | f2b8167cedfd6ca2ecef877d43b1b6f1af88f3b3843a4a324641ab73b0659946 | d71c8c2d04e57e7b28956f8dda85394c7433d90310c0cd3473e58847b7394be7 |
| pack.name | scripts/main.js | c31f57a780a97ab379651bfec2184ca710999f2db6197de7980331127c6bfebb | 43150c1c8bf292eff589aceaef067971b475be0ca54763a3a4fc4a744655ed7e |
| pack.name | texts/en_US.lang | b90ee1c506c928ec403d4dcf1ee053b5640bad7d2018eacebfa1d441c242e33a | 4ff2d1254e1d2688872409d200d23ad73bdf8b725e306d96bb8b0f1b5f344519 |

Phone/iPad appearance, forms and actual maps remain separate acceptance checks. See [operator guide](SETUP_USABILITY_OPERATOR_GUIDE.md), [client observations](SETUP_USABILITY_CLIENT_ACCEPTANCE.json) and [board icon preview](BOARD_ICON_PREVIEW.png).

Read-only preflight: `python3 /Users/lucasraicu/Downloads/minecraft-seed-searcher/server-framework/1.26.60.6/source/reviews/competitive-survival-2026-10-28/setup_usability_install.py`
