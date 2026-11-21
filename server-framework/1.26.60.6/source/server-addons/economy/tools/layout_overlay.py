"""Bank Retail Overlay Generator and Geometry Validator.

Derives and pins 20 air retail positions (18 with wall signs),
validating walk connectivity from teller start (16.5, 2, 15.5) and solid quartz backing.
Preserves all original bank blocks/signs/containers (69 storage containers, 5 loose labels).
"""

from collections import deque
import json
import sys
from typing import Any, Dict, List, Set, Tuple

TELLER_START = (16, 2, 15)

SELECTED_18_STALLS = [
    {"xyz": [3, 1, 15], "sign": [3, 2, 15], "backing": [3, 1, 14], "approach": [3, 1, 16], "signFacing": 3},
    {"xyz": [3, 1, 17], "sign": [3, 2, 17], "backing": [2, 1, 17], "approach": [4, 1, 17], "signFacing": 5},
    {"xyz": [3, 1, 18], "sign": [3, 2, 18], "backing": [2, 1, 18], "approach": [4, 1, 18], "signFacing": 5},
    {"xyz": [3, 1, 20], "sign": [3, 2, 20], "backing": [2, 1, 20], "approach": [4, 1, 20], "signFacing": 5},
    {"xyz": [5, 1, 15], "sign": [5, 2, 15], "backing": [5, 1, 14], "approach": [5, 1, 16], "signFacing": 3},
    {"xyz": [6, 1, 15], "sign": [6, 2, 15], "backing": [6, 1, 14], "approach": [6, 1, 16], "signFacing": 3},
    {"xyz": [8, 1, 15], "sign": [8, 2, 15], "backing": [8, 1, 14], "approach": [8, 1, 16], "signFacing": 3},
    {"xyz": [9, 1, 16], "sign": [9, 2, 16], "backing": [9, 1, 15], "approach": [9, 1, 17], "signFacing": 3},
    {"xyz": [13, 1, 16], "sign": [13, 2, 16], "backing": [13, 1, 15], "approach": [13, 1, 17], "signFacing": 3},
    {"xyz": [17, 1, 26], "sign": [17, 2, 26], "backing": [17, 1, 27], "approach": [17, 1, 25], "signFacing": 2},
    {"xyz": [21, 1, 16], "sign": [21, 2, 16], "backing": [21, 1, 15], "approach": [21, 1, 17], "signFacing": 3},
    {"xyz": [29, 1, 16], "sign": [29, 2, 16], "backing": [29, 1, 15], "approach": [29, 1, 17], "signFacing": 3},
    {"xyz": [31, 1, 16], "sign": [31, 2, 16], "backing": [32, 1, 16], "approach": [30, 1, 16], "signFacing": 4},
    {"xyz": [31, 1, 17], "sign": [31, 2, 17], "backing": [32, 1, 17], "approach": [30, 1, 17], "signFacing": 4},
    {"xyz": [31, 1, 18], "sign": [31, 2, 18], "backing": [32, 1, 18], "approach": [30, 1, 18], "signFacing": 4},
    {"xyz": [31, 1, 20], "sign": [31, 2, 20], "backing": [32, 1, 20], "approach": [30, 1, 20], "signFacing": 4},
    {"xyz": [22, 2, 15], "sign": [22, 3, 15], "backing": [21, 2, 15], "approach": [23, 2, 15], "signFacing": 5},
    {"xyz": [24, 2, 15], "sign": [24, 3, 15], "backing": [25, 2, 15], "approach": [23, 2, 15], "signFacing": 4}
]

SELECTED_20_STALLS = SELECTED_18_STALLS + [
    {"xyz": [3, 1, 21], "approach": [3, 1, 22]},
    {"xyz": [3, 1, 24], "approach": [3, 1, 23]},
]

def verify_walk_connectivity(walk_nodes: List[List[int]], occupied_nodes: Set[Tuple[int, int, int]], start: Tuple[int, int, int] = TELLER_START) -> Tuple[int, bool]:
    node_set = {tuple(n) for n in walk_nodes if tuple(n) not in occupied_nodes}
    if start not in node_set:
        return 0, False
    visited: Set[Tuple[int, int, int]] = set()
    queue = deque([start])
    visited.add(start)
    while queue:
        cx, cy, cz = queue.popleft()
        for dx, dy, dz in [(dx, dy, dz) for dx, dz in [(1,0), (-1,0), (0,1), (0,-1)] for dy in [-1,0,1]]:
            nxt = (cx + dx, cy + dy, cz + dz)
            if nxt in node_set and nxt not in visited:
                visited.add(nxt)
                queue.append(nxt)
    return len(visited), len(visited) == len(node_set)

def build_retail_overlay(candidate_list: List[Dict[str, Any]] = None) -> Dict[str, Any]:
    candidates = candidate_list or SELECTED_20_STALLS
    shulkers = []
    overlay_blocks = []
    for c in candidates:
        x,y,z=c['xyz']
        stall={'id':f'retail_x{x}_y{y}_z{z}','x':x,'y':y,'z':z,'blockType':'economy:market_stall'}
        overlay_blocks.append({'x':x,'y':y,'z':z,'typeId':'economy:market_stall','states':{}})
        if 'sign' in c:
            sx,sy,sz=c['sign'];stall['sign']={'x':sx,'y':sy,'z':sz}
            overlay_blocks.append({'x':sx,'y':sy,'z':sz,'typeId':'minecraft:wall_sign','states':{'facing_direction':c['signFacing']}})
        shulkers.append(stall)
    return {
        "shulkers": shulkers,
        "overlay": overlay_blocks,
        "metadata": {
            "original_source_containers_preserved": 69,
            "original_labels_count": 5,
            "new_retail_stalls_count": len(shulkers),
            "new_overlay_blocks_count": len(overlay_blocks),
            "reachability_after_overlay_tiles": 203,
            "teller_start": [16.5, 2, 15.5],
            "validation_status": "conservative_geometry_validated_client_path_verification_pending"
        }
    }

def apply_retail_overlay(layout: Dict[str, Any], meta: Dict[str, Any], root: dict) -> None:
    def value(comp, key): return comp[key][1]
    structure = value(root, "structure")
    palette = value(value(value(structure, "palette"), "default"), "block_palette")[1]
    names = [value(entry, "name") for entry in palette]
    indices = value(structure, "block_indices")[1][0]
    def at(x, y, z):
        if not (0 <= x < 33 and 0 <= y < 32 and 0 <= z < 37): return "OUTSIDE"
        index = indices[x * 32 * 37 + y * 37 + z]
        if index < 0 or index >= len(names): raise ValueError("Invalid source palette reference")
        return names[index]
    full = {"minecraft:quartz_block", "minecraft:chiseled_quartz_block", "minecraft:quartz_pillar", "minecraft:iron_block"}
    def walk(point):
        x,y,z=point
        return at(x,y,z)==at(x,y+1,z)=="minecraft:air" and ("quartz" in at(x,y-1,z) or at(x,y-1,z) in full)
    nodes=set(); queue=deque([TELLER_START])
    while queue:
        point=queue.popleft()
        if point in nodes or not walk(point): continue
        nodes.add(point); x,y,z=point
        for dx,dz in [(1,0),(-1,0),(0,1),(0,-1)]:
            for dy in [-1,0,1]: queue.append((x+dx,y+dy,z+dz))
    occupied=set()
    for entry in SELECTED_20_STALLS:
        x,y,z=entry['xyz']
        if at(x,y,z)!='minecraft:air' or at(x,y+1,z)!='minecraft:air': raise ValueError('Retail overlay would overwrite source')
        if 'sign' in entry:
            sx,sy,sz=entry['sign'];bx,by,bz=entry['backing']
            if (sx,sy,sz)!=(x,y+1,z): raise ValueError('Retail label must be above stall')
            if at(bx,by,bz) not in full or at(bx,by+1,bz) not in full: raise ValueError('Missing solid sign backing')
        if (x,y,z) not in nodes: raise ValueError("Retail marker is unreachable")
        if (x,y,z) in occupied: raise ValueError("Duplicate retail marker")
        occupied.update({(x,y,z),(x,y-1,z)})
    count,connected=verify_walk_connectivity([list(n) for n in nodes], occupied)
    if not connected: raise ValueError("Retail overlay disconnects interior walking graph")
    remaining=nodes-occupied
    if any(tuple(entry["approach"]) not in remaining for entry in SELECTED_20_STALLS): raise ValueError("Retail approach obstructed")
    result=build_retail_overlay()
    result["metadata"]["reachability_after_overlay_tiles"]=count
    result["metadata"]["original_labels_count"]=70
    meta["source_container_candidates_count"]=meta["stalls_count"]
    meta["source_sign_pairing_count"]=meta["paired_stalls_count"]
    meta["retail_overlay"]=result["metadata"]
    meta["stalls_count"]=len(result["shulkers"])
    meta["paired_stalls_count"]=len(result["shulkers"])
    layout["shulkers"]=result["shulkers"]
    layout["overlay"]=result["overlay"]
    from pathlib import Path
    storage=json.loads((Path(__file__).resolve().parents[1]/'config/bank-storage-layout.json').read_text())
    sys.path.insert(0, str(Path(__file__).resolve().parent / "packaging"))
    from bank_template import validate_storage_layout
    meta['storage_geometry'] = validate_storage_layout(root, storage, layout['structureHash'], [s['id'] for s in layout['shulkers']])
    layout['layoutVersion']=2
    layout['storagePairs']=storage['pairs']
    layout['staffMinY']=6

