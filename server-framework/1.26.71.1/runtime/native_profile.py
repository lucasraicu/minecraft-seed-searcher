"""Only the 1.26.71.1 Linux test image is eligible for native evidence."""
from __future__ import annotations
from pathlib import Path
import json,struct,sys
VERSION=Path(__file__).resolve().parents[1]
NBT=VERSION/'source/server-addons/economy/tools/packaging'

def registered_images(version: Path=VERSION, profiles_dir=None):
    image=json.loads((version/'runtime/IMAGE.json').read_text())
    return [dict(profile='legacy',name=image['name'],id=image['id'])]

def registered_image_ids(version: Path=VERSION,profiles_dir=None):
    return {image['id'] for image in registered_images(version)}

def patch_level_dat(raw: bytes, world: dict) -> bytes:
    """Apply the profile's world settings to a Bedrock level.dat (8-byte header + LE NBT)."""
    sys.path.insert(0, str(NBT))
    from nbt_codec import NBTReader, NBTWriter
    name, tags = NBTReader(raw[8:]).parse_root(strict_eof=False)
    spawn = world.get('spawn', [0, 4, 0])
    tags.update({
        'Generator': (3, 2 if world.get('generator') == 'flat' else 1),
        'GameType': (3, 1 if world.get('gameMode') == 'creative' else 0),
        'RandomSeed': (4, int(world.get('seed', 12345))),
        'SpawnX': (3, spawn[0]), 'SpawnY': (3, spawn[1]), 'SpawnZ': (3, spawn[2]),
        'commandsEnabled': (1, 1 if world.get('cheats', True) else 0),
        'cheatsEnabled': (1, 1 if world.get('cheats', True) else 0),
        # New players join with this permission (operator: 2, member: 1). A fresh BDS world
        # stores member, which overrides server.properties for the native test player.
        'playerPermissionsLevel': (3, {'visitor': 0, 'member': 1, 'operator': 2}[world.get('defaultPermission', 'member')]),
    })
    if world.get('gameMode') == 'creative':
        # Same stable test conditions as reviews/civic-creative-world-2026-10-28/create_world.py.
        tags.update({'ForceGameType': (1, 1), 'Time': (4, 6000), 'dodaylightcycle': (1, 0), 'doweathercycle': (1, 0),
                     'rainLevel': (5, 0.0), 'rainTime': (3, 0), 'lightningLevel': (5, 0.0), 'lightningTime': (3, 0),
                     'keepinventory': (1, 1)})
    if world.get('betaApis', True):
        experiments = tags.setdefault('experiments', (10, {}))[1]
        experiments.update({k: (1, 1) for k in ('gametest', 'experiments_ever_used', 'saved_with_toggled_experiments')})
    body = NBTWriter().to_bytes(name, tags)
    return raw[:4] + struct.pack('<I', len(body)) + body


