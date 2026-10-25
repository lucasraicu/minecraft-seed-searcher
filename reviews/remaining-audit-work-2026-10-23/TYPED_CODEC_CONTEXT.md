Approved delivery A codec only. Existing source excerpts (read-only context):

1: """Isolated catalog store managing SQLite metadata and durable CAS artifacts."""
2: from collections.abc import Mapping
3: from datetime import datetime, timezone
4: from pathlib import Path
5: import hashlib
6: import re
7: import sqlite3
8: import threading
9: 
10: from .artifacts import ArtifactStore
11: from . import codec
12: from . import geometry
13: from . import models
14: from . import registry
15: 
16: class _PackedFeatures(Mapping):
17:     """Decode trusted immutable feature blocks only when the query needs them."""
18:     def __init__(self, blocks, slots):
19:         self.blocks=blocks;self.slots=slots;self.decoded={}
20: 
21:     def __len__(self):return len(self.slots)
22: 
23:     def __iter__(self):return iter(self.slots)
24: 
25:     def __getitem__(self,key):
26:         if key not in self.decoded:
27:             index,feature=self.slots[key];block=self.blocks[index]
28:             if not isinstance(block,list) or len(block)!=4:raise ValueError('Invalid packed feature block')
29:             counts,complete,distance,witness=block
30:             if feature['kind']=='biome_witness':
31:                 if type(counts)is not int or not 0<=counts<=15:raise ValueError('Invalid packed biome mask')
32:                 counts=[int(bool(counts&(1<<i))) for i in range(4)]
33:             elif not isinstance(counts,list) or len(counts)!=4:raise ValueError('Invalid packed structure counts')
34:             if type(complete)is not int or not 0<=complete<=15:raise ValueError('Invalid packed completeness mask')
35:             if (witness is None)!=(distance is None):raise ValueError('Incomplete packed witness')
36:             self.decoded[key]=dict(dimension=feature['dimension'],counts=counts,complete=[bool(complete&(1<<i)) for i in range(4)],nearest_d2=distance,witness=witness)
37:         return self.decoded[key]
38: 
39: 
40: _HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
41: _FORBIDDEN_PERSONAL_FILES = (
42:     "seeds.db",
43:     "personal.db",
44:     "seed_search.db",
45:     "runs.db",
46:     "world_search.db",
47:     "evaluations.db",
48: )
49: _FORBIDDEN_PERSONAL_TABLES = {
50:     "personal_policy",
51:     "evaluations",
52:     "seed_candidates",
53:     "runs",
54:     "search_runs",
55: }
56: SCHEMA_REVISION = "catalog-reference-v1"
57: 
58: 
59: class CatalogStore:
60:     """Catalog metadata and artifact coordinator with atomic snapshot publication and safe restore."""
61: 
62:     def __init__(self, root: str | Path, max_artifact_bytes: int = 16 * 1024 * 1024):
63:         if not root:
64:             raise ValueError("Root directory must be provided")
65: 
66:         raw_path = Path(root)
67:         if raw_path.is_symlink():
68:             raise ValueError(f"Root path cannot be a symlink: {root}")
69:         self.root = raw_path.resolve()
70:         if raw_path.is_symlink() or self.root.is_symlink():
71:             raise ValueError(f"Root path cannot be a symlink: {root}")
72: 
73:         # Enforce exclusively new catalog root; reject personal DB reuse
74:         for forbidden in _FORBIDDEN_PERSONAL_FILES:
75:             if (self.root / forbidden).exists():
76:                 raise ValueError(f"Personal database file {forbidden} detected in root; reuse prohibited")
77: 
78:         self.root.mkdir(parents=True, exist_ok=True)
1106:     def _pack_query_rows(rows,definition):
1107:         features=definition['features'];packed=[]
1108:         for row in rows:
1109:             blocks=[]
1110:             for feature in features:
1111:                 block=row['features'][feature['id']]
1112:                 counts=block['counts']
1113:                 if feature['kind']=='biome_witness':counts=sum(int(bool(n))<<i for i,n in enumerate(counts))
1114:                 complete=sum(int(bool(n))<<i for i,n in enumerate(block['complete']))
1115:                 blocks.append([counts,complete,block['nearest_d2'],block['witness']])
1116:             packed.append([row['layout_id'],row['anchor'],row['anchor_modes'],row['legacy'],blocks])
1117:         return packed
1118: 
1119:     def _unpack_query_rows(self,rows,entry,definition,side,mode=None,*,validate=True,lazy_features=False):
1120:         features=definition['features'];result=[];seen=set()
1121:         slots={f['id']:(i,f) for i,f in enumerate(features)}
1122:         count_bits=tuple(tuple(int(bool(n&(1<<i))) for i in range(4)) for n in range(16))
1123:         complete_bits=tuple(tuple(bool(n&(1<<i)) for i in range(4)) for n in range(16))
1124:         for packed in rows:
1125:             if not isinstance(packed,list) or len(packed)!=5:raise ValueError('Invalid packed query row')
1126:             lid,anchor,modes,legacy,blocks=packed;self._sha(lid)
1127:             if (lid in seen or not isinstance(anchor,list) or len(anchor)!=2 or any(type(n)is not int or abs(n)>30000000 for n in anchor)
1128:                     or not isinstance(modes,list) or not modes or len(modes)!=len(set(modes)) or any(m not in ('origin','recommended','world_spawn_estimated','world_spawn_observed') for m in modes)
1129:                     or not isinstance(legacy,dict) or not isinstance(blocks,list) or len(blocks)!=len(features)):raise ValueError('Invalid packed query scope')
1130:             seen.add(lid)
1131:             if mode is not None and mode not in modes:continue
1132:             if lazy_features and not validate:
1133:                 values=_PackedFeatures(blocks,slots)
1134:             else:
1135:                 values={}
1136:                 for feature,block in zip(features,blocks):
1137:                     if not isinstance(block,list) or len(block)!=4:raise ValueError('Invalid packed feature block')
1138:                     counts,complete,distance,witness=block
1139:                     if feature['kind']=='biome_witness':
1140:                         if type(counts)is not int or not 0<=counts<=15:raise ValueError('Invalid packed biome mask')
1141:                         counts=list(count_bits[counts])
1142:                     elif not isinstance(counts,list) or len(counts)!=4 or (validate and any(type(n)is not int or not 0<=n<=200000 for n in counts)):raise ValueError('Invalid packed structure counts')
1143:                     if type(complete)is not int or not 0<=complete<=15:raise ValueError('Invalid packed completeness mask')
1144:                     complete=list(complete_bits[complete])
1145:                     if validate and distance is not None and (type(distance)is not int or not 0<=distance<=2*(60000000**2)):raise ValueError('Invalid packed distance')
1146:                     if validate and witness is not None and (not isinstance(witness,list) or len(witness)!=3 or any(type(witness[i])is not int or abs(witness[i])>30000000 for i in (0,2)) or (witness[1] is not None and (type(witness[1])is not int or not -64<=witness[1]<=319))):raise ValueError('Invalid packed XYZ witness')
1147:                     if (witness is None)!=(distance is None):raise ValueError('Incomplete packed witness')
1148:                     values[feature['id']]=dict(dimension=feature['dimension'],counts=counts,complete=complete,nearest_d2=distance,witness=witness)
1149:             result.append(dict(revision='catalog-summary-v3',registry_revision=entry['registry_revision'],
1150:                 source_observation_id=entry['observation_id'],source_extension_id=entry['source_extension_id'],
1151:                 sampling_profile_revision=entry['sampling_profile_revision'],world_id=entry['world_id'],seed=entry['identity']['seed'],
1152:                 anchor=anchor,nether_anchor=[n//8 for n in anchor],anchor_modes=modes,border_side=side,layout_id=lid,features=values,legacy=legacy))
1153:         return result
1154: 
1155:     def _projection(self,entry,side,mode=None,*,lazy_features=False,_verified=None):
