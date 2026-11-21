# Civic Creative Day Test — October 28, 2026

The new blank flat world **Civic Creative Day Test** is running in `minecraft-civic-creative-test-20261028`, root `/Users/lucasraicu/Downloads/minecraft-civic-creative-test-20261028`.

Connect as before: **ioans-imac-pro.tailf1f04e.ts.net**, port **443**, with Tailscale enabled. Reconnect if still showing the previous world.

- Creative is the default and forced join mode (`gamemode=creative`, `force-gamemode=true`, saved GameType1/ForceGameType1).
- Time is frozen at noon (6000) with `dodaylightcycle=false`. Repeated console readbacks and a clean restart confirm it persists. Weather is clear with its cycle disabled.
- Flat terrain is grassY3/airY4, spawn0,4,0. All19selectedpacks, including economy1.0.7 and current Land Claim bridge/10-second advancement overlay, exactly match the previous server's installed files.
- No prior world DB, player inventory, bank accounts, claims, balances, structures or civic placement operation records were copied. No buildings/currency were preseeded. The allowlist, operator permissions and selected-pack configuration were retained.

Use `/economy:admin → Structure Placement` to place Arena, Lottery Gazebo or Nether Portal Hub. Enter **Center X / Base Y / Center Z** and rotation. For this flat ground use baseY4forarena/gazebo, baseY3forNetherhub. Stand outside the clear footprint before confirming. Bank placement and town corner marking retain their separate admin menus. The bank begins uncommissioned/in maintenance; arena match qualification stays gated.

Your previous `minecraft-civic-flat-test-20261028` world and its buildings are preserved, clean-stopped(exit0), with restart disabled while this new server owns the same ports. Its paired backup independently verifies4,392files at `backup-before-creative-world-switch-20261028`. Restore its prior `unless-stopped` restart policy only when intentionally switching back after stopping the new server.

The new ready baseline has a separate clean-exit0/hash-verified backup of4,389files at `backup-ready-for-client-testing`. All19packs/1,697selectedpackfiles match; startup accounting is healthy with zero accounts/coins, claims initially empty, all civic assets available, commands/relay ready, no ERROR, HTTPSjoin200. The temporary terrain-check ticking area was removed. No automated qualification campaign run or source/package update was made for this world setup.

Evidence: `STAGING.json`, `DEPLOYMENT.json`, `PREVIOUS_WORLD_BACKUP.json`, `READY_BACKUP.json`, `PERSISTED_SETTINGS.json`, `INITIAL_SETUP.log`, `FINAL_STARTUP.log`. Do not rerun the creation or backup scripts against existing paths. Current game-client rendering/menu/audio behavior remains for manual testing.
