"""Strict source-bound pure lobby remodel module.

Applies exact approved lobby geometry modifications to the empty bank template.
No original source asset, generated assets, or live world files are written.
Wiring into the packaging pipeline is deferred to Wave 5 Owner E.
"""
from collections import Counter
from copy import deepcopy
import hashlib
from typing import Any, Dict, List, Optional, Set, Tuple

try:
    from .nbt_codec import NBTReader, NBTWriter
    from .bank_template import Structure, validate_empty_root, sha
except ImportError:
    from nbt_codec import NBTReader, NBTWriter
    from bank_template import Structure, validate_empty_root, sha

DIMENSIONS = (33, 32, 37)
TOTAL_INDICES = 39072

# Canonical empty template hash produced by bank_template.build_empty_template(reconstructed_bank)
EMPTY_TEMPLATE_SHA256 = "2c5f18278afa3ecd7c02190899827fa480239550ae0532ba2dfd22b13023e2b7"

# Expected deterministic hash of remodeled empty template
REMODELED_TEMPLATE_SHA256 = "83f1bcdf52efe65c60f20e9887b955df632e98801c9024d469e48e378d942a9a"

# Group 1: Front Lobby Benches (40 blocks: 24 stairs + 16 signs replaced with air)
GROUP1_STAIR_XS = (5, 6, 7, 10, 11, 12, 22, 23, 24, 27, 28, 29)
GROUP1_SIGN_XS = (4, 8, 9, 13, 21, 25, 26, 30)

GROUP1_REMOVALS: Dict[Tuple[int, int, int], Dict[str, str]] = {}
for z in (21, 24):
    for x in GROUP1_STAIR_XS:
        GROUP1_REMOVALS[(x, 1, z)] = {
            'expected': 'minecraft:birch_stairs',
            'replacement': 'minecraft:air',
            'group': 'group1_front_benches',
        }
    for x in GROUP1_SIGN_XS:
        GROUP1_REMOVALS[(x, 1, z)] = {
            'expected': 'minecraft:wall_sign',
            'replacement': 'minecraft:air',
            'group': 'group1_front_benches',
        }

# Group 2: Freestanding Lobby Fixtures (10 blocks: 4 droppers, 2 shulkers, 2 buttons, 2 frames -> air)
GROUP2_REMOVALS: Dict[Tuple[int, int, int], Dict[str, str]] = {
    (3, 1, 19): {'expected': 'minecraft:dropper', 'replacement': 'minecraft:air', 'group': 'group2_freestanding'},
    (3, 2, 19): {'expected': 'minecraft:dropper', 'replacement': 'minecraft:air', 'group': 'group2_freestanding'},
    (3, 3, 19): {'expected': 'minecraft:light_blue_shulker_box', 'replacement': 'minecraft:air', 'group': 'group2_freestanding'},
    (31, 1, 19): {'expected': 'minecraft:dropper', 'replacement': 'minecraft:air', 'group': 'group2_freestanding'},
    (31, 2, 19): {'expected': 'minecraft:dropper', 'replacement': 'minecraft:air', 'group': 'group2_freestanding'},
    (31, 3, 19): {'expected': 'minecraft:light_blue_shulker_box', 'replacement': 'minecraft:air', 'group': 'group2_freestanding'},
    (4, 2, 19): {'expected': 'minecraft:wooden_button', 'replacement': 'minecraft:air', 'group': 'group2_freestanding'},
    (4, 3, 19): {'expected': 'minecraft:frame', 'replacement': 'minecraft:air', 'group': 'group2_freestanding'},
    (30, 2, 19): {'expected': 'minecraft:wooden_button', 'replacement': 'minecraft:air', 'group': 'group2_freestanding'},
    (30, 3, 19): {'expected': 'minecraft:frame', 'replacement': 'minecraft:air', 'group': 'group2_freestanding'},
}

# Group 3: Recessed ATM / Tickets Fixtures (8 blocks: 4 wall openings -> quartz, 4 signs/buttons -> air)
GROUP3_REMOVALS: Dict[Tuple[int, int, int], Dict[str, str]] = {
    (4, 3, 15): {'expected': 'minecraft:wall_sign', 'replacement': 'minecraft:air', 'group': 'group3_atm_tickets'},
    (7, 3, 15): {'expected': 'minecraft:wall_sign', 'replacement': 'minecraft:air', 'group': 'group3_atm_tickets'},
    (4, 1, 15): {'expected': 'minecraft:wooden_button', 'replacement': 'minecraft:air', 'group': 'group3_atm_tickets'},
    (7, 1, 15): {'expected': 'minecraft:wooden_button', 'replacement': 'minecraft:air', 'group': 'group3_atm_tickets'},
    (4, 1, 14): {'expected': 'minecraft:dropper', 'replacement': 'minecraft:quartz_block', 'group': 'group3_atm_tickets'},
    (4, 2, 14): {'expected': 'minecraft:heavy_weighted_pressure_plate', 'replacement': 'minecraft:quartz_block', 'group': 'group3_atm_tickets'},
    (7, 1, 14): {'expected': 'minecraft:dropper', 'replacement': 'minecraft:quartz_block', 'group': 'group3_atm_tickets'},
    (7, 2, 14): {'expected': 'minecraft:dropper', 'replacement': 'minecraft:quartz_block', 'group': 'group3_atm_tickets'},
}

# Extra Confirmed Removals (3 blocks: 1 dropper, 1 torch, 1 sign -> air)
EXTRA_REMOVALS: Dict[Tuple[int, int, int], Dict[str, str]] = {
    (4, 2, 13): {'expected': 'minecraft:dropper', 'replacement': 'minecraft:air', 'group': 'extra_removals'},
    (4, 1, 13): {'expected': 'minecraft:redstone_torch', 'replacement': 'minecraft:air', 'group': 'extra_removals'},
    (9, 3, 11): {'expected': 'minecraft:wall_sign', 'replacement': 'minecraft:air', 'group': 'extra_removals'},
}

# Unified exact allowlist of all 61 approved removals/modifications
ALL_REMOVALS: Dict[Tuple[int, int, int], Dict[str, str]] = {
    **GROUP1_REMOVALS,
    **GROUP2_REMOVALS,
    **GROUP3_REMOVALS,
    **EXTRA_REMOVALS,
}

# Preserved Staff Chairs behind counter bays (z=11, y=1, 5 birch stairs + 10 flanking wall signs)
STAFF_CHAIR_STAIRS: List[Tuple[int, int, int]] = [
    (11, 1, 11), (15, 1, 11), (19, 1, 11), (23, 1, 11), (27, 1, 11)
]
STAFF_CHAIR_SIGNS: List[Tuple[int, int, int]] = [
    (10, 1, 11), (12, 1, 11),
    (14, 1, 11), (16, 1, 11),
    (18, 1, 11), (20, 1, 11),
    (22, 1, 11), (24, 1, 11),
    (26, 1, 11), (28, 1, 11),
]

# Preserved Customer Chairs in public concourse (5 birch stairs + 10 flanking wall signs)
CUSTOMER_CHAIR_STAIRS: List[Tuple[int, int, int]] = [
    (11, 1, 16), (15, 1, 17), (19, 1, 16), (23, 1, 17), (27, 1, 16)
]
CUSTOMER_CHAIR_SIGNS: List[Tuple[int, int, int]] = [
    (10, 1, 16), (12, 1, 16),
    (14, 1, 17), (16, 1, 17),
    (18, 1, 16), (20, 1, 16),
    (22, 1, 17), (24, 1, 17),
    (26, 1, 16), (28, 1, 16),
]

COUNTER_BAY_XS: List[int] = [11, 15, 19, 23, 27]


def verify_preserved_fixtures(view: Structure) -> Dict[str, Any]:
    """Strictly assert that all staff chairs, customer chairs, bays, and quartz walls are intact."""
    for p in STAFF_CHAIR_STAIRS:
        b = view.at(p, 0)
        if b != 'minecraft:birch_stairs':
            raise ValueError(f"Preserved staff chair stair missing at {p}: found {b}")
    for p in STAFF_CHAIR_SIGNS:
        b = view.at(p, 0)
        if b != 'minecraft:wall_sign':
            raise ValueError(f"Preserved staff chair armrest sign missing at {p}: found {b}")

    for p in CUSTOMER_CHAIR_STAIRS:
        b = view.at(p, 0)
        if b != 'minecraft:birch_stairs':
            raise ValueError(f"Preserved customer chair stair missing at {p}: found {b}")
    for p in CUSTOMER_CHAIR_SIGNS:
        b = view.at(p, 0)
        if b != 'minecraft:wall_sign':
            raise ValueError(f"Preserved customer chair armrest sign missing at {p}: found {b}")

    # Counter bays at z in (14, 15), x in COUNTER_BAY_XS
    for x in COUNTER_BAY_XS:
        if view.at((x, 1, 14), 0) != 'minecraft:quartz_block':
            raise ValueError(f"Counter bay quartz block missing at {(x, 1, 14)}")
        if view.at((x, 1, 15), 0) != 'minecraft:quartz_stairs':
            raise ValueError(f"Counter bay quartz stairs missing at {(x, 1, 15)}")
        if view.at((x, 2, 14), 0) != 'minecraft:air':
            raise ValueError(f"Counter bay window opening obstructed at {(x, 2, 14)}")
        if view.at((x, 3, 14), 0) != 'minecraft:white_stained_glass_pane':
            raise ValueError(f"Counter bay glass partition missing at {(x, 3, 14)}")

    # Solid quartz walls backing at x=2 and x=32 (140 blocks: 2 * 7 * 10)
    wall_quartz_count = 0
    for x in (2, 32):
        for y in range(1, 8):
            for z in range(16, 26):
                b = view.at((x, y, z), 0)
                if b != 'minecraft:quartz_block':
                    raise ValueError(
                        f"Solid quartz wall compromised at {(x, y, z)}: "
                        f"expected minecraft:quartz_block, found {b}"
                    )
                wall_quartz_count += 1

    return {
        'staffChairsCount': len(STAFF_CHAIR_STAIRS) + len(STAFF_CHAIR_SIGNS),
        'customerChairsCount': len(CUSTOMER_CHAIR_STAIRS) + len(CUSTOMER_CHAIR_SIGNS),
        'counterBaysCount': len(COUNTER_BAY_XS),
        'quartzWallBlocksCount': wall_quartz_count,
        'wallsVerified': True,
    }


def apply_lobby_remodel(
    view: Structure,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Apply exact approved removals/modifications to a Structure view.

    - Modifies primary layer (layer 0) only with target palette index.
    - For secondary / overlay layers (layer 1+), clears any block at modified coordinates
      to -1 (absent) according to approved removals; NEVER duplicates quartz solid or
      primary block indices into overlay.
    - Outside allowlist coordinates, all layers and metadata remain strictly untouched.

    Returns:
        Tuple of (replaced_blocks, deleted_metadata, layer_reports).
    """
    # Locate palette indices for air and quartz_block
    try:
        air_idx = next(i for i, n in enumerate(view.names) if n == 'minecraft:air')
    except StopIteration:
        raise ValueError("minecraft:air not found in bank palette")

    try:
        quartz_idx = next(i for i, n in enumerate(view.names) if n == 'minecraft:quartz_block')
    except StopIteration:
        raise ValueError("minecraft:quartz_block not found in bank palette")

    # Step 1: Strict preimage validation for every coordinate in allowlist
    for coord, spec in sorted(ALL_REMOVALS.items()):
        actual = view.at(coord, 0)
        expected = spec['expected']
        if actual != expected:
            raise ValueError(
                f"Source block mismatch at {coord}: expected {expected}, found {actual}. "
                "Refusing to broaden or alter removals."
            )

    # Record snapshot of all layers before modifications for exact diff report
    initial_layers = [list(layer) for layer in view.layers]

    # Step 2: Apply modifications and delete obsolete metadata only at removed positions
    bpd = view.default['block_position_data'][1]
    replaced_blocks: List[Dict[str, Any]] = []
    deleted_metadata: List[Dict[str, Any]] = []

    for coord, spec in sorted(ALL_REMOVALS.items()):
        x, y, z = coord
        idx = Structure.index(coord)
        replacement_name = spec['replacement']
        target_palette_idx = air_idx if replacement_name == 'minecraft:air' else quartz_idx

        # Update primary layer (layer 0)
        view.layers[0][idx] = target_palette_idx

        # In secondary/non-primary layers (layer 1+), clear to -1 (absent).
        # NEVER copy solid quartz or primary replacement palette index into secondary overlay.
        for layer in view.layers[1:]:
            layer[idx] = -1

        # Delete obsolete block entity metadata if present
        idx_str = str(idx)
        if idx_str in bpd:
            popped = bpd.pop(idx_str)
            deleted_metadata.append({
                'position': {'x': x, 'y': y, 'z': z},
                'index': idx,
                'blockType': spec['expected'],
            })

        replaced_blocks.append({
            'position': {'x': x, 'y': y, 'z': z},
            'from': spec['expected'],
            'to': replacement_name,
            'group': spec['group'],
        })

    # Step 3: Verify all preserved fixtures remain untouched
    verify_preserved_fixtures(view)

    # Compute exact diff report for EVERY layer
    layer_reports: List[Dict[str, Any]] = []
    for layer_idx, (before, after) in enumerate(zip(initial_layers, view.layers)):
        changed_indices = [i for i in range(TOTAL_INDICES) if before[i] != after[i]]
        layer_name = "primary" if layer_idx == 0 else f"secondary_layer_{layer_idx}"
        layer_reports.append({
            'layerIndex': layer_idx,
            'layerName': layer_name,
            'totalChanged': len(changed_indices),
            'changedIndices': changed_indices,
        })

    return replaced_blocks, deleted_metadata, layer_reports


def remodel_empty_bank(
    empty_template_bytes: bytes,
    expected_source_sha256: str = EMPTY_TEMPLATE_SHA256,
) -> Tuple[bytes, Dict[str, Any]]:
    """Apply approved lobby remodel modifications to the empty bank template bytes.

    Args:
        empty_template_bytes: The serialized NBT bytes of the empty bank template.
        expected_source_sha256: Expected SHA-256 digest of input. Defaults to canonical
            EMPTY_TEMPLATE_SHA256. If explicit value differs from pinned baseline,
            raises ValueError refusing to bypass pin.

    Returns:
        Tuple of (remodeled_template_bytes, diff_receipt_dict).
    """
    if expected_source_sha256 != EMPTY_TEMPLATE_SHA256:
        raise ValueError(
            f"Explicit expected source SHA-256 mismatch with pinned baseline: "
            f"expected {EMPTY_TEMPLATE_SHA256}, got {expected_source_sha256}"
        )

    actual_source_sha = sha(empty_template_bytes)
    if actual_source_sha != EMPTY_TEMPLATE_SHA256:
        raise ValueError(
            f"Input empty template SHA-256 mismatch: expected {EMPTY_TEMPLATE_SHA256}, got {actual_source_sha}"
        )

    name, root = NBTReader(empty_template_bytes, tolerant=False).parse_root(strict_eof=True)
    root = deepcopy(root)
    view = Structure(root)

    replaced_blocks, deleted_metadata, layer_reports = apply_lobby_remodel(view)

    # Step 3: Verify all preserved fixtures remain untouched
    preserved = verify_preserved_fixtures(view)

    # Step 4: Validate that template remains strictly empty of entities / items / moving blocks
    empty_report = validate_empty_root(root)

    # Step 5: Serialize to bytes deterministically
    remodeled_bytes = NBTWriter().to_bytes(name, root)
    remodeled_sha = sha(remodeled_bytes)

    diff_counts = {
        'totalModified': len(replaced_blocks),
        'replacedWithAir': sum(1 for b in replaced_blocks if b['to'] == 'minecraft:air'),
        'replacedWithQuartz': sum(1 for b in replaced_blocks if b['to'] == 'minecraft:quartz_block'),
        'obsoleteMetadataDeleted': len(deleted_metadata),
        'groupCounts': {
            'group1_front_benches': sum(1 for b in replaced_blocks if b['group'] == 'group1_front_benches'),
            'group2_freestanding': sum(1 for b in replaced_blocks if b['group'] == 'group2_freestanding'),
            'group3_atm_tickets': sum(1 for b in replaced_blocks if b['group'] == 'group3_atm_tickets'),
            'extra_removals': sum(1 for b in replaced_blocks if b['group'] == 'extra_removals'),
        },
        'layerChangedCounts': {
            report['layerIndex']: report['totalChanged'] for report in layer_reports
        },
    }

    receipt = {
        'sourceSha256': actual_source_sha,
        'remodeledSha256': remodeled_sha,
        'sizeBytes': len(remodeled_bytes),
        'diffCounts': diff_counts,
        'layerReports': layer_reports,
        'replacedBlocks': replaced_blocks,
        'deletedMetadata': deleted_metadata,
        'preservedFixtures': preserved,
        'emptyValidation': empty_report,
        'pipelineWired': False,
    }

    return remodeled_bytes, receipt

    return remodeled_bytes, receipt
