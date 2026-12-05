"""Generate src/gameplay/item_icons.generated.ts from Mojang's vanilla sample data.

Form button icons are resource paths, so each vanilla item/block ID needs the path
of the texture the inventory shows for it. Inputs come from
https://github.com/Mojang/bedrock-samples at the pinned TAG and must already be in
--vanilla-dir (no network access here):

  mojang-items.json, mojang-blocks.json   (metadata/vanilladata_modules/)
  item_texture.json, terrain_texture.json (resource_pack/textures/)
  blocks.json                             (resource_pack/)
  tree.json   (GitHub git tree listing of the tag, used to prove each path exists)

Usage:
  python3 tools/packaging/item_icons.py --vanilla-dir DIR          # write
  python3 tools/packaging/item_icons.py --vanilla-dir DIR --check  # compare only
"""
from __future__ import annotations
import argparse, json, re, sys
from pathlib import Path

TAG = 'v1.26.60.5'
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'src/gameplay/item_icons.generated.ts'
ECONOMY_ITEM_TEXTURE = ROOT / 'economy_rp/textures/item_texture.json'

# Items whose inventory icon key differs from the item ID and can't be derived.
# Each value is an item_texture.json key (resolved below) or a literal texture path.
ITEM_KEY_OVERRIDES = {
    'bow': 'bow_standby', 'book': 'book_normal', 'writable_book': 'book_writable',
    'written_book': 'book_written', 'enchanted_book': 'book_enchanted',
    'clock': 'clock_item', 'compass': 'compass_item', 'recovery_compass': 'recovery_compass_item',
    'lodestone_compass': 'lodestonecompass_item', 'filled_map': 'map_filled', 'empty_map': 'map_empty',
    'crossbow': 'crossbow_standby', 'fishing_rod': 'fishing_rod_uncast',
    'potion': 'potion_bottle_drinkable', 'splash_potion': 'potion_bottle_splash',
    'lingering_potion': 'potion_bottle_lingering', 'glass_bottle': 'potion_bottle_empty',
    'experience_bottle': 'experience_bottle', 'golden_apple': 'apple_golden',
    'enchanted_golden_apple': 'apple_golden', 'cooked_beef': 'beef_cooked', 'beef': 'beef_raw',
    'cooked_chicken': 'chicken_cooked', 'chicken': 'chicken_raw', 'cooked_porkchop': 'porkchop_cooked',
    'porkchop': 'porkchop_raw', 'cooked_mutton': 'mutton_cooked', 'mutton': 'mutton_raw',
    'cooked_rabbit': 'rabbit_cooked', 'rabbit': 'rabbit_raw', 'cooked_cod': 'fish_cooked',
    'cod': 'fish_raw', 'cooked_salmon': 'salmon_cooked', 'salmon': 'salmon_raw',
    'tropical_fish': 'clownfish', 'pufferfish': 'fish_pufferfish', 'melon_slice': 'melon',
    'wheat_seeds': 'seeds_wheat', 'pumpkin_seeds': 'seeds_pumpkin', 'melon_seeds': 'seeds_melon',
    'beetroot_seeds': 'seeds_beetroot', 'glistering_melon_slice': 'melon_speckled',
    'golden_carrot': 'carrot_golden', 'snowball': 'snowball', 'slime_ball': 'slimeball',
    'ender_eye': 'ender_eye', 'fire_charge': 'fireball', 'firework_rocket': 'fireworks',
    'firework_star': 'fireworkscharge', 'leather_horse_armor': 'leather_horse_armor',
    'turtle_helmet': 'turtle_helmet', 'carrot_on_a_stick': 'carrot_on_a_stick',
    'warped_fungus_on_a_stick': 'warped_fungus_on_a_stick', 'flint_and_steel': 'flint_and_steel',
    'shield': 'shield', 'trident': 'trident', 'spyglass': 'spyglass', 'bundle': 'bundle',
    'redstone': 'redstone_dust', 'glowstone_dust': 'glowstone_dust', 'gunpowder': 'gunpowder',
    'sugar_cane': 'reeds', 'cake': 'cake', 'bed': 'bed_red', 'wooden_door': 'door_wood',
    'iron_door': 'door_iron', 'repeater': 'repeater', 'comparator': 'comparator',
    'cauldron': 'cauldron', 'brewing_stand': 'brewing_stand', 'flower_pot': 'flower_pot',
    'hopper': 'hopper', 'chest_minecart': 'minecart_chest', 'hopper_minecart': 'minecart_hopper',
    'tnt_minecart': 'minecart_tnt', 'command_block_minecart': 'minecart_command_block',
    'armor_stand': 'armor_stand', 'frame': 'item_frame', 'glow_frame': 'glow_item_frame',
    'banner': 'banner', 'skull': 'skull_skeleton', 'name_tag': 'name_tag', 'lead': 'lead',
    'spawn_egg': 'spawn_egg', 'dye': 'dye_powder_black', 'nether_star': 'nether_star',
    'totem_of_undying': 'totem', 'music_disc_13': 'record_13', 'honey_bottle': 'honey_bottle',
}

DYE_COLORS = {'light_gray': 'silver', 'light_blue': 'light_blue'}
WOOD = {'dark_oak': 'darkoak', 'oak': 'oak'}
ITEM_ALIASES = {
    'ink_sac': 'dye_powder_black', 'glow_ink_sac': 'dye_powder_glow', 'cocoa_beans': 'dye_powder_brown',
    'lapis_lazuli': 'dye_powder_blue', 'bone_meal': 'dye_powder_white', 'baked_potato': 'potato_baked',
    'poisonous_potato': 'potato_poisonous', 'fermented_spider_eye': 'spider_eye_fermented',
    'popped_chorus_fruit': 'chorus_fruit_popped', 'minecart': 'minecart_normal',
    'firework_star': 'fireworks_charge', 'iron_chain': 'chain', 'turtle_scute': 'turtle_shell_piece',
    'oak_sign': 'sign', 'tropical_fish_bucket': 'bucket_tropical', 'grass_block': None,
    'enchanted_golden_apple': 'apple_golden',
}


def candidate_names(short: str) -> list[str]:
    """Texture file names (under textures/items/) Bedrock uses for renamed items."""
    out = []
    if short in ITEM_ALIASES and ITEM_ALIASES[short]:
        out.append(ITEM_ALIASES[short])
    for prefix, repl in (('golden_', 'gold_'), ('wooden_', 'wood_')):
        if short.startswith(prefix):
            out.append(repl + short[len(prefix):])
    m = re.fullmatch(r'(.+)_dye', short)
    if m:
        out.append('dye_powder_' + DYE_COLORS.get(m[1], m[1]))
    m = re.fullmatch(r'(.+)_(boat|sign|bundle|harness)', short)
    if m:
        kind, base = m[2], m[1]
        wood = WOOD.get(base, base)
        out += {'boat': [f'boat_{wood}'], 'sign': [f'sign_{wood}', f'{base}_sign_item'],
                'bundle': [f'bundle_{base}'], 'harness': [f'harness_{base}']}[kind]
    m = re.fullmatch(r'(.+)_bucket', short)
    if m:
        out.append('bucket_' + m[1])
    m = re.fullmatch(r'(.+)_spawn_egg', short)
    if m:
        out.append('spawn_eggs/spawn_egg_' + m[1])
    m = re.fullmatch(r'music_disc_(.+)', short)
    if m:
        out.append('record_' + m[1])
    return out


# Block icons: prefer the side face, which reads best at icon size.
FACE_PREFERENCE = ('side', 'north', 'south', 'east', 'west', 'up', 'down')


def load(path: Path):
    text = path.read_text(encoding='utf-8')
    text = re.sub(r'^\s*//.*$', '', text, flags=re.M)
    return json.loads(text)


def first_texture(value):
    """item_texture/terrain_texture 'textures' value → one path."""
    if isinstance(value, str):
        return value
    if isinstance(value, list) and value:
        return first_texture(value[0])
    if isinstance(value, dict):
        if isinstance(value.get('path'), str):
            return value['path']
        if 'textures' in value:
            return first_texture(value['textures'])
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--vanilla-dir', type=Path, required=True)
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--client-resource-pack', type=Path,
                    help='Also verify every resolved and literal menu texture against an unpacked Bedrock client resource pack (directory containing textures/).')
    args = ap.parse_args()
    v = args.vanilla_dir

    tree = load(v / 'tree.json')
    assert not tree.get('truncated'), 'tree listing truncated'
    existing = set()
    for node in tree['tree']:
        p = node['path']
        if p.startswith('resource_pack/') and re.search(r'\.(png|tga)$', p):
            existing.add(re.sub(r'\.(png|tga)$', '', p[len('resource_pack/'):]))

    item_tex = {k: first_texture(val) for k, val in load(v / 'item_texture.json')['texture_data'].items()}
    terrain = {k: first_texture(val) for k, val in load(v / 'terrain_texture.json')['texture_data'].items()}
    blocks_json = {k: val for k, val in load(v / 'blocks.json').items() if isinstance(val, dict)}
    item_ids = sorted({row['name'] for row in load(v / 'mojang-items.json')['data_items']})
    block_ids = {row['name'] for row in load(v / 'mojang-blocks.json')['data_items']}

    def real(path):
        return path if path and path in existing else None

    def from_item_key(key):
        return real(item_tex.get(key)) if key else None

    def from_block(short):
        entry = blocks_json.get(short)
        if not entry:
            return None
        for field in ('carried_textures', 'textures'):
            tex = entry.get(field)
            if isinstance(tex, str):
                hit = real(terrain.get(tex))
                if hit:
                    return hit
            elif isinstance(tex, dict):
                for face in FACE_PREFERENCE + tuple(tex):
                    hit = real(terrain.get(tex.get(face))) if isinstance(tex.get(face), str) else None
                    if hit:
                        return hit
        return None

    icons: dict[str, str] = {}
    unresolved: list[str] = []
    for full in item_ids:
        if not full.startswith('minecraft:'):
            continue
        short = full[len('minecraft:'):]
        override = ITEM_KEY_OVERRIDES.get(short)
        renamed = next((p for p in (real(f'textures/items/{n}') or from_item_key(n)
                                     for n in candidate_names(short)) if p), None)
        path = (from_item_key(override) or (real(override) if override and '/' in override else None)
                or real(f'textures/items/{short}')
                or (real('textures/blocks/grass_side_carried') if short == 'grass_block' else None)
                or renamed
                or from_item_key(short)
                or (real('textures/blocks/grass_side_carried') if short == 'grass_block' else None)
                or (from_block(short) if full in block_ids or short in blocks_json else None)
                or real(f'textures/blocks/{short}'))
        if path:
            icons[short] = path
        else:
            unresolved.append(short)

    # Economy's own items (economy:*), from its resource pack.
    economy = {}
    if ECONOMY_ITEM_TEXTURE.exists():
        for key, val in load(ECONOMY_ITEM_TEXTURE)['texture_data'].items():
            path = first_texture(val)
            if key.startswith('economy_') and path:
                economy['economy:' + key[len('economy_'):]] = path

    required = set(icons.values()) | set(economy.values())
    for source in (ROOT / 'src/gameplay').rglob('*.ts'):
        required.update(re.findall(r'''['"](textures/[\w/-]+)['"]''', source.read_text()))
    local = {p.relative_to(ROOT / 'economy_rp').with_suffix('').as_posix()
             for p in (ROOT / 'economy_rp/textures').rglob('*') if p.suffix.lower() in {'.png', '.tga'}}
    available = existing
    if args.client_resource_pack is not None:
        root = args.client_resource_pack
        if not (root / 'textures').is_dir():
            ap.error('client resource pack must contain a textures directory')
        available = {p.relative_to(root).with_suffix('').as_posix() for p in (root / 'textures').rglob('*')
                     if p.is_file() and p.suffix.lower() in {'.png', '.tga'}}
    missing = sorted(required - available - local)
    if missing:
        print('[item_icons] Missing texture files: ' + ', '.join(missing), file=sys.stderr)
        return 1
    origin = 'client export' if args.client_resource_pack else 'publisher sample'
    print(f'[item_icons] Verified {len(required)} menu texture paths against {origin} and Economy resources.')

    # Compact encoding: most paths are textures/items/<id> or textures/blocks/<id>.
    item_direct = sorted(k for k, p in icons.items() if p == f'textures/items/{k}')
    block_direct = sorted(k for k, p in icons.items() if p == f'textures/blocks/{k}')
    explicit = {k: p for k, p in sorted(icons.items()) if k not in item_direct and k not in block_direct}

    out = [
        f'// Generated by tools/packaging/item_icons.py from Mojang bedrock-samples {TAG}; do not edit.',
        f'// {len(icons)} vanilla IDs resolved, {len(unresolved)} without a vanilla icon (use the generic item label).',
        f'export const ITEM_ICON_SOURCE_TAG = {json.dumps(TAG)};',
        '/** Short IDs whose icon is textures/items/<id>. */',
        'export const ITEM_DIRECT: ReadonlySet<string> = new Set(' + json.dumps(' '.join(item_direct)) + '.split(" "));',
        '/** Short IDs whose icon is textures/blocks/<id>. */',
        'export const BLOCK_DIRECT: ReadonlySet<string> = new Set(' + json.dumps(' '.join(block_direct)) + '.split(" "));',
        '/** Short IDs with any other icon path. */',
        'export const EXPLICIT_ICONS: Readonly<Record<string, string>> = ' + json.dumps(explicit, separators=(',', ':')) + ';',
        '/** Full IDs of Economy items, from economy_rp/textures/item_texture.json. */',
        'export const ECONOMY_ICONS: Readonly<Record<string, string>> = ' + json.dumps(economy, separators=(',', ':')) + ';',
        '',
    ]
    text = '\n'.join(out)
    if args.check:
        if not OUT.exists() or OUT.read_text(encoding='utf-8') != text:
            print(f'[item_icons] FAIL: {OUT.relative_to(ROOT)} is stale; rerun without --check.')
            return 1
        print('[item_icons] PASS: generated icon table is current.')
        return 0
    OUT.write_text(text, encoding='utf-8')
    print(f'[item_icons] wrote {OUT.relative_to(ROOT)}: {len(icons)} resolved '
          f'({len(item_direct)} item-direct, {len(block_direct)} block-direct, {len(explicit)} explicit), '
          f'{len(economy)} economy, {len(unresolved)} unresolved')
    if unresolved:
        print('[item_icons] unresolved: ' + ' '.join(unresolved))
    return 0


if __name__ == '__main__':
    sys.exit(main())
