# Empty bank placement and world transfer

This candidate provides 20 downstairs market stalls, 20 individual listings per stall,
and three assigned native double chests per stall upstairs: 60 pairs, 3,240 slots.
The template is a building shell. Commissioning places/registers the market overlay
and empty native chest pairs from its companion layout; it does not import accounts,
shop owners, listings, earnings or stored goods.

## Which files to use

The BDS archive contains `templates/bank-empty.mcstructure` and
`templates/bank-empty-manifest.json`. The behavior pack installs the same bytes as
`structures/economy/bank_empty.mcstructure`; its structure ID is `economy:bank_empty`.
Keep the companion manifest with the template. It records the source/template
hashes, relative coordinates, eight structural registration anchors, the stable
stall and A/B/C unit IDs, and fresh runtime bank-ID binding instructions.

The original malformed archive and normalized historical source remain unchanged
in the source repository. Neither is included as a playable structure in the
release archives. The normalized source contains 35 occupied inventories with 431
stacks, 23 populated item frames, 20 painting entities and two decorative hoppers.
The separate empty template clears all those inventories and item frames, removes
the painting entities, and replaces hoppers at relative `(3,1,9)` and `(5,1,9)` with
quartz blocks. These cosmetic differences are intentional and listed in the manifest.
No live world is edited by generation.

## New seed / fresh world

1. Choose the actual seed and create a new world with the pinned compatible packs.
   Keep the bank closed during setup. Do not copy the test world's economy data.
2. Use the operator placement preview at an Overworld location whose complete
   building and protection buffer fit inside the enforced border. Review terrain,
   obstructions, claims and the safe public return location. Do not overwrite an
   existing building or loaded storage with a structure command.
3. Place the empty building through the bank setup flow. A fresh runtime registry
   creates a new bank ID; the relative stall/unit IDs remain stable. A companion
   manifest is a placement specification, not an occupied-world restore file.
4. Commission through the setup flow. Require 20 stalls, all 60 joined native
   54-slot pairs, supported cells, clear lids, connected approaches, authoritative
   claim protection, grave exclusion and successful storage checks. A partial or
   ambiguous construction must stay in maintenance for inspection.
5. Test with an operator and a member: all stairs and stall approaches, both halves
   of every chest, denied upstairs access, no hopper/piston extraction, deposits,
   purchases, pending earnings and teller collection. Restart and repeat the state
   checks before opening the bank.

The offline geometry check covers 48 pairs on relative floor y=13 and 12 on y=20.
It proves same-floor graph connectivity and clear supported placement, not mobile
navigation, stair access, visual quality, native joining after a reboot or correct
integration with all active addons. Those exact-engine/client checks remain release
gates. Do not treat the candidate's packaging pass as production qualification.

## Same world, Mac Docker to Ubuntu

Gracefully stop the source server and make a paired backup of the full persistent
server directory: world database, exact behavior/resource packs, server properties,
world pack manifests, allowlist, permissions and scoped script configuration.
Copy that complete snapshot to the pinned-version Ubuntu server and verify hashes.
Start one authoritative instance in maintenance, preserve its existing bank ID and
all account/storage journals, reconcile, then test before reopening. Do not run both
copies accepting trades. Configure the Ubuntu network endpoint separately; copying
the world does not reproduce the Mac's Tailscale endpoint.

## Occupied bank migration and rollback

This template tool does not migrate live stock, clone a populated bank, or import
ledger data. Do not load it over the old bank. Existing stock migration requires
per-item source/destination/owner receipts, per-stall capacity checks, interruption
reconciliation and a paired backup before publishing the matching layout/ledger.
An unresolved old recovery or unproven item transfer blocks opening even if some
chests are empty. The implemented package must pass that separate migration gate
before it is suitable for an occupied world.

Before any post-migration trading, roll back only the matched stopped world and
packs together. After trading has resumed, freeze and reconcile first; restoring an
older ledger alone or an older world alone can duplicate or destroy entitlements.
