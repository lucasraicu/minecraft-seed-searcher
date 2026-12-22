"""Strict source-bound fresh-bank layout/template generation (no world access)."""
from collections import Counter, deque
from copy import deepcopy
import hashlib
import json
from pathlib import Path

try:
    from .nbt_codec import NBTReader, NBTWriter
except ImportError:
    from nbt_codec import NBTReader, NBTWriter

DIMENSIONS = (33, 32, 37)
FULL_SUPPORT = {'minecraft:quartz_block', 'minecraft:chiseled_quartz_block',
                'minecraft:quartz_pillar', 'minecraft:iron_block'}
FACING = {2: (0, 0, -1), 3: (0, 0, 1), 4: (-1, 0, 0), 5: (1, 0, 0)}
HAZARDS = {'minecraft:hopper', 'minecraft:piston', 'minecraft:sticky_piston'}
SOURCE_SHA256 = 'e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe'

def sha(data): return hashlib.sha256(data).hexdigest()
def json_bytes(value): return (json.dumps(value, indent=2, sort_keys=True) + '\n').encode()
def point(value):
    if not isinstance(value, dict) or set(value) != {'x', 'y', 'z'} or any(type(value[k]) is not int for k in value):
        raise ValueError('Storage coordinates must be integer x/y/z objects')
    p = tuple(value[k] for k in ('x', 'y', 'z'))
    if not all(0 <= p[i] < DIMENSIONS[i] for i in range(3)):
        raise ValueError('Storage coordinate outside structure')
    return p

def neighbours(p):
    x,y,z=p
    return {(x+1,y,z),(x-1,y,z),(x,y,z+1),(x,y,z-1)}

def components(nodes):
    remaining=set(nodes); result=[]
    while remaining:
        start=min(remaining); remaining.remove(start); reached={start}; todo=deque([start])
        while todo:
            for n in neighbours(todo.popleft()) & remaining:
                remaining.remove(n); reached.add(n); todo.append(n)
        result.append(reached)
    return result

class Structure:
    def __init__(self, root):
        self.root=root
        if root['size'][1] != (3, list(DIMENSIONS)): raise ValueError('Unexpected bank dimensions')
        self.structure=root['structure'][1]
        self.default=self.structure['palette'][1]['default'][1]
        self.palette=self.default['block_palette'][1][1]
        self.names=[entry['name'][1] for entry in self.palette]
        kind,layers=self.structure['block_indices'][1]
        self.layers=[layer[1] if kind==9 else layer for layer in layers]
        if any(len(layer)!=33*32*37 for layer in self.layers): raise ValueError('Invalid bank block layer')
        if any(type(i) is not int or i < -1 or i >= len(self.names) for layer in self.layers for i in layer):
            raise ValueError('Invalid bank palette reference')
    @staticmethod
    def index(p):
        x,y,z=p; return x*32*37+y*37+z
    def at(self,p,layer=0):
        if not all(0 <= p[i] < DIMENSIONS[i] for i in range(3)): return 'outside'
        i=self.layers[layer][self.index(p)]
        return 'minecraft:air' if i==-1 else self.names[i]
    def air(self,p): return all(self.at(p,i)=='minecraft:air' for i in range(len(self.layers)))
    def supported(self,p):
        x,y,z=p
        return self.air(p) and self.air((x,y+1,z)) and self.at((x,y-1,z)) in FULL_SUPPORT
    def floor(self,y):
        return {(x,y,z) for x in range(2,32) for z in range(2,27) if self.supported((x,y,z))}

def validate_storage_layout(root, authored, source_hash, stall_ids):
    if set(authored) != {'version','sourceSha256','pairs'} or authored['version'] != 1:
        raise ValueError('Unsupported storage authoring schema')
    if source_hash != SOURCE_SHA256 or authored['sourceSha256'] != source_hash:
        raise ValueError('Storage layout source hash mismatch')
    if len(stall_ids)!=20 or len(set(stall_ids))!=20: raise ValueError('Expected twenty unique stalls')
    pairs=authored['pairs']
    if not isinstance(pairs,list) or len(pairs)!=60: raise ValueError('Expected sixty storage pairs')
    view=Structure(root); occupied={}; approaches=[]; units=set(); assignments=Counter()
    for item in pairs:
        if not isinstance(item,dict) or set(item) != {'a','b','facing','approach','stallId','unitId'}:
            raise ValueError('Invalid storage pair fields')
        if item['stallId'] not in stall_ids: raise ValueError('Unknown storage stall domain')
        ordinal=stall_ids.index(item['stallId'])+1
        if item['unitId'] not in {f's{ordinal:02d}{suffix}' for suffix in 'ABC'} or item['unitId'] in units:
            raise ValueError('Invalid or duplicate stable storage unit ID')
        units.add(item['unitId']); assignments[item['stallId']]+=1
        a,b,approach=point(item['a']),point(item['b']),point(item['approach'])
        facing=item['facing']
        if type(facing) is not int or facing not in FACING: raise ValueError('Invalid chest facing')
        delta=tuple(b[i]-a[i] for i in range(3)); front=FACING[facing]
        if a[1] not in (13,20) or a[1]!=b[1] or abs(delta[0])+abs(delta[2]) != 1 or delta[0]*front[0]+delta[2]*front[2]!=0:
            raise ValueError('Chest halves must be adjacent perpendicular to facing on an upstairs floor')
        fronts=[tuple(p[i]+front[i] for i in range(3)) for p in (a,b)]
        if approach not in fronts: raise ValueError('Chest approach does not match its facing')
        for p in (a,b):
            if p not in view.floor(p[1]): raise ValueError(f'Storage cell/lid/support obstructed at {p}')
            if p in occupied: raise ValueError('Overlapping chest pair')
            if any(n in occupied for n in neighbours(p)): raise ValueError('Storage pairs need a one-block joining gap')
        # Insert together so each pair is allowed to touch its own other half.
        for p in (a,b): occupied[p]=item['unitId']
        approaches.extend(fronts)
    if set(assignments.values()) != {3}: raise ValueError('Each stall requires exactly three storage units')
    for p in approaches:
        if p in occupied or p not in view.floor(p[1]): raise ValueError(f'Chest approach obstructed at {p}')
    for y in (13,20):
        for original in components(view.floor(y)):
            after=original-set(occupied)
            if len(components(after)) != 1: raise ValueError('Storage layout disconnects an upstairs walking component')
            if any(p in original and p not in after for p in approaches): raise ValueError('Unreachable chest approach')
    return {'pairs':60,'stalls':20,'slots':3240,'floorPairs':dict(sorted(Counter(str(p['a']['y']) for p in pairs).items())),
            'geometry':'supported cells, clear lids, joining gaps and connected same-floor approaches',
            'remainingChecks':['real-client stair access and visual review','native joining and reopening on pinned BDS']}

def validate_empty_root(root):
    view=Structure(root)
    entities=view.structure['entities'][1]
    if entities[0]!=10 or entities[1]: raise ValueError('Fresh bank template must contain no entities')
    if any(view.names[i] in HAZARDS for layer in view.layers for i in layer if i>=0):
        raise ValueError('Fresh bank template contains an item-moving block')
    def check(value,path='root'):
        if isinstance(value,dict):
            for key,entry in value.items():
                if key.lower() in {'items','inventory','armor','mainhand','offhand'}:
                    if entry[0]!=9 or entry[1][1]: raise ValueError(f'Fresh bank template contains inventory at {path}.{key}')
                if key.lower() in {'item','loottable','loottableseed','owner','ownernew','accountid','bankid','dynamicproperties'}:
                    raise ValueError(f'Fresh bank template contains item/ownership data at {path}.{key}')
                check(entry,path+'.'+key)
        elif isinstance(value,(tuple,list)):
            for part in value: check(part,path)
    check(root)
    return {'entities':0,'occupiedInventories':0,'itemPayloads':0,'itemMovingBlocks':0}

def build_empty_template(canonical):
    if sha(canonical)!=SOURCE_SHA256: raise ValueError('Unreviewed canonical structure')
    name,root=NBTReader(canonical,tolerant=False).parse_root(strict_eof=True)
    root=deepcopy(root); view=Structure(root)
    removed_entities=len(view.structure['entities'][1][1]); view.structure['entities']=(9,(10,[]))
    inventories=items=stacks=0
    for entry in view.default['block_position_data'][1].values():
        block=entry[1].get('block_entity_data',(10,{}))[1]
        if 'Items' in block:
            stacks+=len(block['Items'][1][1]); inventories+=bool(block['Items'][1][1]); block['Items']=(9,(10,[]))
        if 'Item' in block: del block['Item']; items+=1
    quartz=next(i for i,n in enumerate(view.names) if n=='minecraft:quartz_block')
    replacements=[]
    for layer in view.layers:
        for index,palette_index in enumerate(layer):
            if palette_index>=0 and view.names[palette_index] in HAZARDS:
                p=(index//1184,(index//37)%32,index%37)
                replacements.append({'position':dict(zip(('x','y','z'),p)),'from':view.names[palette_index],'to':'minecraft:quartz_block'})
                layer[index]=quartz; view.default['block_position_data'][1].pop(str(index),None)
    validate_empty_root(root)
    data=NBTWriter().to_bytes(name,root)
    return data, {'sourceSha256':SOURCE_SHA256,'templateSha256':sha(data),'removedEntities':removed_entities,
                  'emptiedInventories':inventories,'removedInventoryStacks':stacks,'clearedItemFrames':items,'replacedBlocks':replacements,
                  'runtimeLoadVerified':False,'originalAndNormalizedSourcePreserved':True}

def registration_anchors(root):
    view=Structure(root); anchors=[]; chosen=set()
    for target in [(2,0,2),(30,0,2),(2,0,34),(30,0,34),(2,12,2),(30,12,26),(2,19,2),(30,19,26)]:
        candidates=[(x,target[1],z) for x in range(33) for z in range(37) if view.at((x,target[1],z)) in FULL_SUPPORT]
        chosen_point=min((p for p in candidates if p not in chosen),key=lambda p:(sum(abs(p[i]-target[i]) for i in range(3)),p))
        chosen.add(chosen_point)
        anchors.append(dict(zip(('x','y','z'),chosen_point))|{'typeId':view.at(chosen_point)})
    return anchors

def companion_manifest(layout, template, sanitization, geometry):
    return {'schemaVersion':1,'kind':'empty-bank-placement-template','layoutVersion':2,
            'structure':{'identifier':layout['name'],'file':'bank-empty.mcstructure','sha256':sha(template),'sizeBytes':len(template)},
            'sourceStructureSha256':SOURCE_SHA256,'layoutSha256':sha(json_bytes(layout)),
            'binding':{'bankId':'allocate-fresh-at-runtime','relativeIds':'preserve-stall-and-unit-identities','coordinateSpace':'structure-relative',
                       'existingRegistry':'reject-unless-matching-resumable-empty-build','accounts':'not-included','occupiedWorldMigration':'not-supported-by-template'},
            'capacity':{'stalls':20,'listingsPerStall':20,'storageUnitsPerStall':3,'nativeSlotsPerUnit':54,'totalSlots':3240},
            'layout':layout,'emptyValidation':validate_empty_root(NBTReader(template).parse_root()[1]),
            'geometryValidation':geometry,'sanitization':sanitization}

def validate_bundle(base):
    canonical=(base/'generated/bank.mcstructure').read_bytes()
    from runtime_bank_design import build_runtime_template, TELLERS, TERMINALS
    expected,receipt=build_runtime_template(canonical)
    actual=(base/'generated/bank-empty.mcstructure').read_bytes()
    if actual!=expected: raise ValueError('Fresh bank template differs from deterministic sanitized source')
    layout=json.loads((base/'config/bank-layout.json').read_text())
    author=json.loads((base/'config/bank-storage-layout.json').read_text())
    import sys
    tools_dir=str(Path(__file__).resolve().parent.parent)
    if tools_dir not in sys.path: sys.path.insert(0,tools_dir)
    from layout_overlay import build_retail_overlay
    retail=build_retail_overlay()
    expected_keys={'verified','name','structureHash','sourceStructureHash','dimensions','centroidOffset','shulkers','tellers','displays','terminals','overlay','layoutVersion','storagePairs','staffMinY','registrationAnchors','enforceStateBinding'}
    if set(layout)!=expected_keys or layout['layoutVersion']!=2 or layout['staffMinY']!=6 or layout['verified'] is not True:
        raise ValueError('Invalid generated fresh layout schema')
    if layout['shulkers']!=retail['shulkers'] or layout['overlay']!=retail['overlay']:
        raise ValueError('Generated retail overlay differs from approved twenty-stall layout')
    if layout['dimensions']!={'width':33,'height':32,'length':37} or layout['centroidOffset']!={'x':16,'y':0,'z':18}:
        raise ValueError('Generated layout dimensions mismatch')
    for category in ('tellers','displays','terminals'):
        for entity in layout[category]:
            if set(entity)!={'x','y','z','typeId'} or not isinstance(entity['typeId'],str):
                raise ValueError('Generated entity placement contains unrecognized metadata')
    if layout['tellers']!=TELLERS or layout['terminals']!=TERMINALS or layout['displays']!=[] or layout['enforceStateBinding'] is not True:
        raise ValueError('Active bank must contain five tellers, three wall services, no floating leaderboard and source-bound state')
    original_root=NBTReader(canonical).parse_root()[1]
    geometry=validate_storage_layout(original_root,author,sha(canonical),[s['id'] for s in layout['shulkers']])
    if layout['storagePairs']!=author['pairs']: raise ValueError('Generated storage pairs differ from authoring input')
    if layout['structureHash']!=sha(actual) or layout['sourceStructureHash']!=SOURCE_SHA256 or layout['name']!='economy:bank_empty':
        raise ValueError('Generated layout does not bind fresh template')
    if layout['registrationAnchors']!=registration_anchors(NBTReader(actual).parse_root()[1]):
        raise ValueError('Generated registration anchors mismatch')
    manifest=json.loads((base/'generated/bank-empty-manifest.json').read_text())
    if manifest!=companion_manifest(layout,actual,receipt,geometry): raise ValueError('Fresh template companion manifest mismatch')
    return actual,manifest

try:
    from .lobby_remodel import (
        EMPTY_TEMPLATE_SHA256,
        REMODELED_TEMPLATE_SHA256,
        ALL_REMOVALS,
        remodel_empty_bank,
        verify_preserved_fixtures,
    )
except ImportError:
    from lobby_remodel import (
        EMPTY_TEMPLATE_SHA256,
        REMODELED_TEMPLATE_SHA256,
        ALL_REMOVALS,
        remodel_empty_bank,
        verify_preserved_fixtures,
    )

def build_remodeled_candidate(canonical):
    """Build remodeled runtime candidate structure and receipt from canonical source structure bytes."""
    if sha(canonical) != SOURCE_SHA256:
        raise ValueError(f"Unreviewed canonical structure: expected {SOURCE_SHA256}, got {sha(canonical)}")
    empty_bytes, sanitization = build_empty_template(canonical)
    remodeled_bytes, remodel_receipt = remodel_empty_bank(empty_bytes)
    receipt = {
        'sourceStructureSha256': SOURCE_SHA256,
        'emptyTemplateSha256': EMPTY_TEMPLATE_SHA256,
        'candidateSha256': REMODELED_TEMPLATE_SHA256,
        'sizeBytes': len(remodeled_bytes),
        'sanitization': sanitization,
        'remodel': remodel_receipt,
        'runtimeLoadVerified': False,
        'nativeQualified': False,
        'originalAndNormalizedSourcePreserved': True,
    }
    return remodeled_bytes, receipt

build_remodeled_template = build_remodeled_candidate

def validate_remodeled_candidate(candidate_bytes, expected_sha=REMODELED_TEMPLATE_SHA256):
    """Strictly validate remodeled runtime candidate NBT and fixture invariants."""
    actual_sha = sha(candidate_bytes)
    if actual_sha != expected_sha:
        raise ValueError(f"Remodeled candidate SHA-256 mismatch: expected {expected_sha}, got {actual_sha}")
    name, root = NBTReader(candidate_bytes, tolerant=False).parse_root(strict_eof=True)
    empty_report = validate_empty_root(root)
    view = Structure(root)
    fixtures_report = verify_preserved_fixtures(view)

    # Verify all 61 approved changed positions in layer 0
    for coord, spec in sorted(ALL_REMOVALS.items()):
        actual = view.at(coord, 0)
        expected = spec['replacement']
        if actual != expected:
            raise ValueError(f"Candidate cell at {coord} is {actual}, expected {expected}")

    # Verify secondary layers (if any) have -1 at allowlist positions and not quartz
    for l_idx, layer in enumerate(view.layers[1:], 1):
        for coord in ALL_REMOVALS:
            idx = Structure.index(coord)
            val = layer[idx]
            if val != -1:
                raise ValueError(f"Candidate secondary layer {l_idx} at {coord} not cleared: {val}")

    return {
        'candidateSha256': actual_sha,
        'sizeBytes': len(candidate_bytes),
        'emptyValidation': empty_report,
        'fixtures': fixtures_report,
        'modifiedCellsVerified': len(ALL_REMOVALS),
        'nativeQualified': False,
    }

def companion_remodeled_manifest(candidate, empty_template=None, canonical=None, remodel_receipt=None):
    """Build candidate manifest documenting provenance, hashes, removals, and unqualified status."""
    candidate_sha = sha(candidate)
    if candidate_sha != REMODELED_TEMPLATE_SHA256:
        raise ValueError(f"Remodeled candidate SHA-256 mismatch: expected {REMODELED_TEMPLATE_SHA256}, got {candidate_sha}")
    validation = validate_remodeled_candidate(candidate)
    empty_sha = sha(empty_template) if empty_template else EMPTY_TEMPLATE_SHA256
    source_sha = sha(canonical) if canonical else SOURCE_SHA256

    manifest = {
        'schemaVersion': 1,
        'kind': 'remodeled-bank-candidate-manifest',
        'status': 'native-unqualified',
        'structure': {
            'identifier': 'economy:bank_runtime_remodeled',
            'file': 'bank-runtime-remodeled.mcstructure',
            'sha256': candidate_sha,
            'sizeBytes': len(candidate),
            'dimensions': {'width': 33, 'height': 32, 'length': 37},
        },
        'provenance': {
            'canonicalSourceSha256': source_sha,
            'emptyInputSha256': empty_sha,
            'candidateSha256': candidate_sha,
            'approvedChangesCount': 61,
            'metadataDeletionsCount': 31,
            'preservedStaffChairsCount': 15,
            'preservedCustomerChairsCount': 15,
            'preservedQuartzBackingBlocks': 140,
        },
        'qualification': {
            'nativeBdsVerified': False,
            'mapGridCoverageQualified': False,
            'runtimePipelineWired': False,
            'activeConfigPromoted': False,
        },
        'emptyValidation': validation['emptyValidation'],
        'fixtures': validation['fixtures'],
        'remodelDiffSummary': remodel_receipt['diffCounts'] if remodel_receipt and 'diffCounts' in remodel_receipt else {
            'totalModified': 61,
            'replacedWithAir': 57,
            'replacedWithQuartz': 4,
            'obsoleteMetadataDeleted': 31,
        },
    }
    return manifest

