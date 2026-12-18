"""Explicit native blueprint execution with owned, bounded durable stages.

All discovery/filter/inventory calculations happen in C. Python prepares owned
records directly; the replay provider remains an independent oracle. Full retention
keeps every input and anchor. Compact retention is an explicit separate contract
that saves predicted survivors and configured near misses with range receipts.
"""
import hashlib
import importlib.util
import json
import statistics
import time
from pathlib import Path
import os
import sys
import numpy as np

from seed_search.backend import biome_catalog, structure_type
from seed_search.realm.blueprint import PALETTE, evaluate_seed, evaluate_dynamic_seed
from seed_search.realm.biomes import canonical
from seed_search.realm.bounds import native_bounds
from seed_search.realm.config import BLUEPRINT_CONTRACT, validate_config, locked_policy, river_policy, LOCKED_ORDER, outpost_policy, origin_policy, two_group_policy, marine_baseline_policy, dynamic_policy, dynamic_v2_policy, dynamic_v3_policy, stronghold_after, baseline_requirements, ICE_CAVES_ACTIVE, require_supported_policy
from seed_search.realm.capabilities import identity as production_identity
from seed_search.realm.store import RealmStore
from seed_search.realm.native_records import build_record
from seed_search.seeds import MASK64, parse_seed, seed_from_index, seed_strided, seeds_strided, validate_sequence_range

NAMES=('mansion','jungle_temple','desert_pyramid','monument','ancient_city','village',
       'trial_chamber','ruined_portal','shipwreck','mineshaft','fortress','bastion','outpost')
METRICS={'biome_cache_hits','stage_seconds','native_work','worker_cpu_seconds','total_seconds','worker_pid',
         'worker_peak_rss_bytes','prototype'}
PROGRESS_SECONDS=10
LEADERBOARD_PUBLISH_SECONDS=60


def semantic_record(value):
    return {k:v for k,v in value.items() if k not in METRICS}


def seeds_np(first: int, end: int, run_key: int):
    import numpy as np
    indices = np.arange(first, end, dtype=np.uint64)
    z = (indices + np.uint64(run_key & MASK64)) & np.uint64(MASK64)
    z = ((z ^ (z >> np.uint64(30))) * np.uint64(0xBF58476D1CE4E5B9)) & np.uint64(MASK64)
    z = ((z ^ (z >> np.uint64(27))) * np.uint64(0x94D049BB133111EB)) & np.uint64(MASK64)
    z ^= (z >> np.uint64(31))
    return z.astype(np.int64)


def seeds_strided_np(first: int, end: int, low32: int):
    import numpy as np
    if type(end) is not int or type(first) is not int:
        raise ValueError('Strided boundaries must be integers')
    validate_sequence_range(first, end-first, 'strided')
    if isinstance(low32, bool):raise ValueError('low32 must be a seed integer')
    low32=parse_seed(low32)
    indices = np.arange(first, end, dtype=np.uint64)
    low = np.uint64(int(low32) & 0xFFFFFFFF)
    z = low | ((indices & np.uint64(0xFFFFFFFF)) << np.uint64(32))
    return z.astype(np.int64)


class Prototype:
    def __init__(self,directory,cfg):
        validate_config(cfg)
        if cfg.get('contract')!=BLUEPRINT_CONTRACT:raise ValueError('Prototype requires the exact blueprint contract')
        if not outpost_policy(cfg) and tuple(cfg['search']['structure_order'])!=(tuple(LOCKED_ORDER) if locked_policy(cfg) else NAMES[:10]):raise ValueError('Prototype requires its audited structure order')
        if cfg['search']['inventory_mode']!='eligibility':raise ValueError('Native baseline requires eligibility inventory mode; use the Python route for other profiles')
        if cfg['biomes']['spacing']!=64 or cfg['biomes']['lattice']!='world':raise ValueError('Prototype requires the world-aligned 64-block lattice')
        if directory is None:
            try:self.module=importlib.import_module('seed_search._blueprint_batch')
            except ImportError as exc:raise ValueError('Native blueprint extension unavailable; build native/blueprint_build.py or supply --native-build') from exc
            self.directory=None;path=Path(self.module.__file__).resolve()
            ffi,lib=self.module.ffi,self.module.lib
            runtime=ffi.string(lib.ss_openmp_library()).decode() if lib.ss_openmp_enabled() else None
            self.identity={'extension':str(path),'extension_sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
                'openmp':bool(lib.ss_openmp_enabled()),'runtime':runtime,
                'runtime_sha256':hashlib.sha256(Path(runtime).read_bytes()).hexdigest() if runtime else None,
                'scope':'packaged complete native blueprint baseline','production_extension_replaced':False,
                'stronghold_after':int(lib.nb_stronghold_after()) if hasattr(lib,'nb_stronghold_after') else None}
        else:
            self.directory=Path(directory).resolve();self.identity=json.loads((self.directory/'identity.json').read_text())
            from .native_identity import validate_native_sources
            validate_native_sources(self.identity)
            path=Path(self.identity['extension'])
            if not path.is_relative_to(self.directory) or hashlib.sha256(path.read_bytes()).hexdigest()!=self.identity['extension_sha256']:
                raise ValueError('Private extension identity mismatch')
            runtime=self.identity.get('runtime')
            if runtime and hashlib.sha256(Path(runtime).read_bytes()).hexdigest()!=self.identity.get('runtime_sha256'):
                raise ValueError('Native OpenMP runtime identity mismatch')
            spec=importlib.util.spec_from_file_location('_blueprint_batch',path)
            self.module=importlib.util.module_from_spec(spec);spec.loader.exec_module(self.module)
        if two_group_policy(cfg) and not dynamic_policy(cfg) and self.identity.get('stronghold_after',2)!=stronghold_after(cfg):
            raise ValueError('Native Stronghold placement differs from the resolved policy')
        self.ffi,self.lib=self.module.ffi,self.module.lib;self.cfg=json.loads(json.dumps(cfg))
        from .native_identity import validate_compiled_sources, build_profile, compiled_ice_veto
        validate_compiled_sources(self.ffi,self.lib)
        # Source fingerprints cannot see the compile-time Bedrock profile; compare it directly.
        from ..profile import LEGACY_PROFILE, active_profile, extension_profile
        compiled=extension_profile(self.ffi,self.lib)
        if compiled!=active_profile() or (self.directory is not None and build_profile(self.identity)!=compiled):
            raise ValueError(f'Native blueprint build is {compiled} but this checkout runs {active_profile()}; rebuild with the matching profile')
        if compiled!=LEGACY_PROFILE:
            from .. import _native
            model=compiled_ice_veto(self.ffi,self.lib)
            if model!=compiled_ice_veto(_native.ffi,_native.lib):
                raise ValueError('Native blueprint and packaged predictor Ice Caves veto parameters differ')
            self.identity=dict(self.identity,bedrock_profile=compiled,ice_caves_veto=model)
        self.policy=self.ffi.new('NBPolicy *')
        self.policy.max_buffer_bytes=256<<20
        if not hasattr(self.policy,'outpost_goal'):raise ValueError('Native blueprint ABI changed; rebuild the extension before using this adapter')
        if two_group_policy(cfg) and not all(hasattr(self.policy,n) for n in ('two_group','floors','flexible_mask')):
            raise ValueError('Two-group policy requires the rebuilt native hard-floor ABI')
        if marine_baseline_policy(cfg) and not hasattr(self.policy,'marine_baseline'):
            raise ValueError('Marine baseline policy requires a rebuilt native extension')
        if dynamic_policy(cfg) and not all(hasattr(self.policy,name) for name in ('dynamic','nether_ids','optional_types')):
            raise ValueError('Dynamic baseline requires a rebuilt native extension')
        self.policy.locked=int(locked_policy(cfg))
        self.policy.river=int(river_policy(cfg))
        self.policy.outpost_goal=cfg['structures']['minimum_counts']['outpost'] if outpost_policy(cfg) else 0
        if two_group_policy(cfg):
            self.policy.two_group=1
            self.policy.floors=[cfg['structures']['hard_floors'].get(n,0) for n in NAMES]
            self.policy.flexible_mask=sum(1<<NAMES.index(n) for n in
                (() if dynamic_v3_policy(cfg) else
                 (('trial_chamber','village','ruined_portal','mineshaft','ancient_city',
                   'desert_pyramid','jungle_temple','shipwreck') if dynamic_policy(cfg) else
                  ('mansion','trial_chamber','village','ruined_portal','mineshaft','ancient_city','fortress','bastion'))))
        if dynamic_policy(cfg):
            self.policy.dynamic=1
            self.policy.density_weights=[cfg['search']['density_weights'][n] for n in
                ('village','trial_chamber','ancient_city','desert_pyramid','jungle_temple','outpost')]
        if hasattr(self.policy,'marine_baseline'):self.policy.marine_baseline=int(marine_baseline_policy(cfg))
        if origin_policy(cfg) and not hasattr(self.policy,'origin'):
            raise ValueError('Origin policy needs the rebuilt native ABI')
        if hasattr(self.policy,'origin'):self.policy.origin=int(origin_policy(cfg))
        if outpost_policy(cfg):self.policy.structure_order=[NAMES.index(n) for n in cfg['search']['structure_order']]
        self.policy.bastion_goal=cfg['structures']['nether_minimum_counts']['bastion']
        self.policy.overworld_half=cfg['deployment']['overworld_side_blocks']//2
        self.policy.nether_half=cfg['deployment']['nether_side_blocks']//2
        self.policy.nether_goal=cfg['structures']['nether_minimum_counts']['fortress']
        self.policy.discovery=native_bounds(cfg['discovery']['overworld_bounds'])
        self.policy.types=[structure_type(n) for n in NAMES]
        self.policy.goals=[cfg['structures']['minimum_counts'].get(n,0) for n in NAMES[:10]]
        self.policy.y=cfg['biomes']['sample_y_levels'];self.policy.spacing=64
        self.policy.batch_size=cfg['biomes']['gate_batch_size']
        if hasattr(self.policy, 'cutoff_score'):
            self.policy.cutoff_score = int(cfg.get('search', {}).get('cutoff_score', 0))
        catalog=biome_catalog();ids={row['name']:row['id'] for row in catalog}
        self.families=list(PALETTE)  # Native surface/cave bits must never shift with selection.
        self.required_biome_mask=sum(1<<i for i,f in enumerate(self.families) if f in cfg['biomes']['required_families'])
        if dynamic_v2_policy(cfg):
            if not hasattr(self.policy,'required_biome_mask'):
                raise ValueError('Biome selection requires a rebuilt native extension')
            self.policy.required_biome_mask=self.required_biome_mask
        is_v2=dynamic_v2_policy(cfg)
        ice_caves_luxury=dynamic_v3_policy(cfg) and ICE_CAVES_ACTIVE
        for row in catalog:
            self.policy.biome_members[row['id']]=sum(1<<i for i,f in enumerate(self.families) if canonical(row['name']) in (PALETTE[f]|({'frozen_peaks'} if dynamic_policy(cfg) and f=='peaks' else set())))
            name=canonical(row['name'])
            if hasattr(self.policy,'bonus_biome_members'):
                if is_v2:
                    self.policy.bonus_biome_members[row['id']]=(int(name=='cherry_grove')|
                        int(name in ('badlands','wooded_badlands','eroded_badlands'))<<1|
                        int(name=='mushroom_fields')<<2|
                        int(name=='pale_garden')<<3|
                        int(name in ('old_growth_pine_taiga','old_growth_spruce_taiga'))<<4|
                        int(name=='flower_forest')<<5|
                        int(name=='bamboo_jungle')<<6|
                        int(name=='warm_ocean')<<7|
                        int(name=='ice_spikes')<<8|
                        int(name in ('savanna','savanna_plateau','windswept_savanna','shattered_savanna'))<<9|
                        int(ice_caves_luxury and name=='ice_caves')<<10)  # 26.70 v3 cave-plane luxury; native reads it on Y=0/-48 only
                else:
                    self.policy.bonus_biome_members[row['id']]=(int(name=='cherry_grove')|
                        int(name in ('badlands','wooded_badlands','eroded_badlands'))<<1|
                        int(name=='mushroom_fields')<<2|
                        int(name=='pale_garden')<<3|
                        int(name=='mangrove_swamp')<<4|
                        int(name=='flower_forest')<<5|
                        int(name=='bamboo_jungle')<<6|
                        ((int(name=='warm_ocean')<<7|int(name=='ice_spikes')<<8|int(name in ('windswept_savanna','shattered_savanna'))<<9) if dynamic_policy(cfg) else 0))
        if dynamic_policy(cfg):self.policy.nether_ids=[ids[name] for name in cfg['biomes']['nether_required']]
        if dynamic_policy(cfg):self.policy.optional_types=[structure_type(n) for n in ('swamp_hut','igloo','trail_ruins','ocean_ruin','buried_treasure')]
        if is_v2:
            self.policy.dynamic_v2=1
            self.policy.river_id=ids['river']
            for sname in ('plains','sunflower_plains','meadow','cherry_grove'):
                self.policy.is_scenic[ids[sname]]=1
        self.policy.dark_id=ids['dark_forest'];self.policy.pale_id=ids['pale_garden']
        mansion_rule=cfg.get('structures',{}).get('mansion_rule','dark_forest_y63')
        if mansion_rule not in ('dark_forest_y63','game_viability'):raise ValueError(f'Unsupported Mansion rule: {mansion_rule!r}')
        self.policy.mansion_rule=int(mansion_rule=='game_viability')
        self.policy.fixture_surface=[ids[n] for n in ('plains','desert','forest','taiga','jungle',
                                                     'swamp','snowy_plains','dark_forest','jagged_peaks','stony_shore')]
        self.policy.fixture_caves=[ids[n] for n in ('lush_caves','dripstone_caves','deep_dark')]
        self.identity={**self.identity,
            'record_adapter_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            'record_sources_sha256':{name:hashlib.sha256((Path(build_record.__code__.co_filename).parent/name).read_bytes()).hexdigest() for name in ('native_records.py','native_encoding.py')},
            'policy_sha256':hashlib.sha256(bytes(self.ffi.buffer(self.policy))).hexdigest(),
            'record_computation_identity':production_identity()}

    def sweep(self,seeds,threads=1,*,complete=False,fixtures=None,retention="full",max_misses=None,fixture_masks=None,fixture_deltas=None,cutoff_score=None,refine_centers=False):
        is_np = hasattr(seeds, '__array_interface__') or isinstance(seeds, np.ndarray)
        if is_np:
            try:
                buf = memoryview(seeds)
            except (TypeError, ValueError) as exc:
                raise ValueError(f'Invalid buffer object: {exc}')
            if buf.ndim != 1:
                raise ValueError('NumPy seed array must be 1-dimensional')
            if not buf.c_contiguous:
                raise ValueError('NumPy seed array must be C-contiguous')
            if buf.itemsize != 8:
                raise TypeError('NumPy seed array must be int64 or uint64')
            dtype = getattr(seeds, 'dtype', None)
            if dtype is not None:
                if dtype.name not in ('int64', 'uint64'):
                    raise TypeError('NumPy seed array must be int64 or uint64')
                if dtype.byteorder not in ('=', '|', '<' if sys.byteorder == 'little' else '>'):
                    raise ValueError('NumPy seed array must have native byte order')
            if len(buf) != len(seeds) or buf.nbytes != len(seeds) * 8:
                raise ValueError('NumPy seed array buffer length does not match seeds count')
        else:
            seeds=[parse_seed(s) for s in seeds]
        if max_misses is None:max_misses=self.cfg['search']['max_misses'] if retention=='survivors' and two_group_policy(self.cfg) else 0
        if not 1<=len(seeds)<=16384:raise ValueError('Native batches must contain 1–16,384 inputs')
        if isinstance(threads,bool) or not isinstance(threads,int) or not 1<=threads<=36:raise ValueError('Threads must be 1–36')
        if threads>1 and not self.identity['openmp']:raise ValueError('Parallel sweep needs an OpenMP private build')
        if not isinstance(complete,bool):raise ValueError('complete must be boolean')
        if retention not in ('full','survivors'):raise ValueError('Unknown retention mode')
        if isinstance(max_misses,bool) or not isinstance(max_misses,int) or not 0<=max_misses<=25:raise ValueError('max_misses must be 0–25')
        if retention=='full' and max_misses:raise ValueError('max_misses requires survivor retention')
        if retention=='survivors' and complete:raise ValueError('Compact retention and complete oracle sweep are separate paths')
        if fixture_masks is not None and (fixtures is None or len(fixture_masks)!=len(seeds) or any(isinstance(v,bool) or not isinstance(v,int) or not 0<=v<1<<29 for v in fixture_masks)):
            raise ValueError('Invalid synthetic missing masks')
        if fixture_deltas is not None and (fixtures is None or len(fixture_deltas)!=len(seeds) or any(type(v) is not int or not 1<=v<=32 for v in fixture_deltas)):
            raise ValueError('Invalid synthetic deficit depths')
        # Independent call-local policy and buffers; shared adapters never mutate
        # a policy while CFFI releases the GIL for another call.
        policy=self.ffi.new('NBPolicy *');self.ffi.memmove(policy,self.policy,self.ffi.sizeof('NBPolicy'))
        if type(refine_centers) is not bool or (refine_centers and not dynamic_v3_policy(self.cfg)):
            raise ValueError('Center refinement requires a v3 policy and boolean switch')
        policy.refine_centers=int(refine_centers)
        policy.complete=int(complete);policy.retention=int(retention=='survivors');policy.max_misses=(self.cfg['search']['max_misses'] if two_group_policy(self.cfg) and retention=='full' else max_misses)
        if cutoff_score is not None:
            if isinstance(cutoff_score, bool) or not isinstance(cutoff_score, int) or cutoff_score < 0:
                raise ValueError('cutoff_score must be non-negative int')
            if hasattr(policy, 'cutoff_score'):
                policy.cutoff_score = cutoff_score
        if is_np:
            values = self.ffi.from_buffer('uint64_t[]', seeds)
            if len(values) != len(seeds):
                raise ValueError('NumPy seed array buffer length does not match seeds count')
        else:
            values = self.ffi.new('uint64_t[]', [s & MASK64 for s in seeds])
        fixture_values=None
        if fixtures is not None:
            if len(fixtures)!=len(seeds):raise ValueError('One explicit fixture per input required')
            for x,z,missing in fixtures:
                if any(isinstance(v,bool) or not isinstance(v,int) for v in (x,z,missing)) or not -1000000<=x<=1000000 or not -1000000<=z<=1000000 or not -1<=missing<=(33 if dynamic_policy(self.cfg) else 28):
                    raise ValueError('Invalid synthetic fixture')
            fixture_values=self.ffi.new('NBFixture[]',[(*f, fixture_masks[i] if fixture_masks else 0,
                fixture_deltas[i] if fixture_deltas else 1) for i,f in enumerate(fixtures)])
        start=time.perf_counter()
        pointer=(self.lib.nb_sweep(values,len(seeds),policy,threads) if fixtures is None else
                 self.lib.nb_fixture_sweep(values,fixture_values,len(seeds),policy,threads))
        native_seconds=time.perf_counter()-start
        if pointer==self.ffi.NULL:raise RuntimeError('Native batch allocation or policy error')
        batch=Batch(self,pointer,seeds,native_seconds,complete,fixtures is not None,retention,max_misses)
        try:
            if pointer.count!=len(seeds) or pointer.effective_threads!=threads:
                raise RuntimeError('Native batch count or CPU team differs from request')
            if pointer.error:raise RuntimeError(f'Native batch failed with code {pointer.error}; no range may be committed')
            for i in range(pointer.result_count):
                offset=pointer.results[i].input_offset
                if not 0<=offset<len(seeds) or pointer.results[i].seed!=(int(seeds[offset])&MASK64):raise RuntimeError('Native full64 input identity mismatch')
                if pointer.results[i].error:raise RuntimeError(f'Native input {i} failed with code {pointer.results[i].error}; no range may be committed')
            return batch
        except BaseException:
            batch.close();raise


class Batch:
    def __init__(self,prototype,pointer,seeds,seconds,complete,synthetic,retention="full",max_misses=0):
        self.prototype=prototype;self.pointer=pointer;self.seeds=seeds
        self.native_seconds=seconds;self.complete=complete;self.synthetic=synthetic
        self.retention=retention;self.max_misses=max_misses

    def __enter__(self):return self
    def __exit__(self,*args):self.close()
    def close(self):
        if self.pointer is not None:self.prototype.lib.nb_free(self.pointer);self.pointer=None

    def summary(self):
        if self.pointer is None:raise ValueError('Closed native batch')
        rows=[]
        for i in range(self.pointer.result_count):
            r=self.pointer.results[i];raw_seed=int(self.seeds[r.input_offset])
            seed=raw_seed if raw_seed<(1<<63) else raw_seed-(1<<64)
            rows.append({'seed':str(seed),'anchors':[
                {'stronghold':[a.x,a.z],'count_missing':a.count_missing,
                 'biome_evaluated':bool(a.biome_evaluated),'biome_mask':a.biome_mask,
                 'biome_n':a.biome_n,'score':a.score,
                 'qualification':('PREDICTED' if not a.fatal_missing and a.stronghold_count>=1 and (a.biome_mask & self.prototype.required_biome_mask)==self.prototype.required_biome_mask and
                     int(a.count_missing & self.prototype.policy.flexible_mask).bit_count()<=self.prototype.cfg['search']['max_misses'] else 'PENDING') if two_group_policy(self.prototype.cfg) else
                     ('PREDICTED' if not a.count_missing and (a.biome_mask & self.prototype.required_biome_mask)==self.prototype.required_biome_mask else 'PENDING')}
                for a in [r.anchors[j] for j in range(r.nanchors)]]})
        return rows

    def records(self,start_index=0,*,adapter='direct'):
        if self.pointer is None:raise ValueError('Closed native batch')
        if isinstance(start_index,bool) or not isinstance(start_index,int) or not 0<=start_index<=MASK64 or start_index+len(self.seeds)>MASK64+1:
            raise ValueError('Invalid full64 index range')
        cfg=self.prototype.cfg;records=[]
        if adapter not in ('direct','replay'):raise ValueError('Unknown record adapter')
        if self.retention!='full':raise ValueError('Use retained_records for compact batches')
        for i,seed in enumerate(self.seeds):
            raw_seed=int(seed)
            signed_seed=raw_seed if raw_seed<(1<<63) else raw_seed-(1<<64)
            native=self.pointer.results[i]
            if dynamic_policy(cfg):
                if adapter=='direct':record=build_record(native,start_index+i,signed_seed,cfg)
                else:
                    provider=ReplayProvider(native,self.prototype)
                    record=evaluate_dynamic_seed(start_index+i,signed_seed,cfg,backend_factory=lambda _:provider)
                if len(record['anchors'])!=native.nanchors:raise RuntimeError('Dynamic center count parity failure')
                if native.nanchors:
                    a=record['anchors'][0];c=native.anchors[0]
                    if (a['evaluation_center']!=[c.x,c.z] or
                        a['baseline_score_observed']!=c.score or
                        a['biomes']['sample_count']!=c.biome_n or
                        a['qualification']!='PREDICTED'):
                        raise RuntimeError('Native dynamic center, palette, or score parity failure')
                stage_keys=['stronghold',*[f'structure_{n}' for n in NAMES[:10]],
                    'final_nether_pair','biome_palette_4y','dynamic_center_search','structure_outpost']
                record['stage_seconds']={key:float(native.stage_seconds[k])
                    for k,key in enumerate(stage_keys) if native.stage_seconds[k]}
                record['total_seconds']+=float(native.seconds)
                record['prototype']={'provider':'isolated_native_blueprint_batch',
                    'synthetic':self.synthetic,'evidence':'pinned predictor only; actual generation unverified',
                    'python_role':'record reconstruction and checkpoint persistence'}
                records.append(record)
                continue
            if adapter=='direct':record=build_record(native,start_index+i,signed_seed,cfg)
            else:
                provider=ReplayProvider(native,self.prototype)
                record=evaluate_seed(start_index+i,signed_seed,cfg,backend_factory=lambda _:provider,short_circuit=not self.complete)
            if len(record['anchors'])!=native.nanchors:raise RuntimeError('Native/reconstructed anchor count mismatch')
            for j,a in enumerate(record['anchors']):
                c=native.anchors[j]
                expected=(not c.fatal_missing and c.stronghold_count>=1 and (c.biome_mask & self.prototype.required_biome_mask)==self.prototype.required_biome_mask and
                          (int(c.count_missing & self.prototype.policy.flexible_mask).bit_count()<=cfg['search']['max_misses'])) if two_group_policy(cfg) else (not origin_policy(cfg) or c.stronghold_count>=1) and not c.count_missing and (c.biome_mask & self.prototype.required_biome_mask)==self.prototype.required_biome_mask
                order=[10,11,*[NAMES.index(n) for n in cfg['search']['structure_order']]] if locked_policy(cfg) else range(12)
                pending=['count_'+NAMES[k] for k in order if c.count_missing&(1<<k)]
                if origin_policy(cfg) and c.stronghold_evaluated and c.stronghold_count<1:
                    pending.insert(sum(bool(c.count_missing&(1<<k)) for k in order[:2+stronghold_after(cfg)]),'count_stronghold')
                if c.biome_evaluated:pending+=['biome_'+f for k,f in enumerate(self.prototype.families) if not c.biome_mask&(1<<k)]
                if marine_baseline_policy(cfg):pending+=['count_'+NAMES[k] for k in (3,8) if c.count_missing&(1<<k)]
                if (a['qualification']=='PREDICTED')!=expected or a['pending_reasons']!=pending or a['baseline_score_observed']!=c.score:
                    raise RuntimeError('Native decision/count/biome/ranking parity failure')
                if c.biome_evaluated:
                    if a['biomes']['sample_count']!=c.biome_n:raise RuntimeError('Native biome stop position mismatch')
                    for k,f in enumerate(self.prototype.families):
                        index=c.first_witness[k]
                        if index>=0 and a['biomes']['witnesses'][f]['coordinate']!=[c.biome_xyz[index*3+t] for t in range(3)]:
                            raise RuntimeError('Native first biome witness mismatch')
            keys=['stronghold',*[f'structure_{n}' for n in NAMES[:10]],'final_nether_pair','biome_palette_4y','ranking_inventory','structure_outpost']
            record['stage_seconds']={key:float(native.stage_seconds[k]) for k,key in enumerate(keys) if native.stage_seconds[k]}
            record['total_seconds']+=float(native.seconds)
            record['prototype']={'provider':'isolated_native_blueprint_batch','synthetic':self.synthetic,
                'evidence':'pinned predictor only; actual generation unverified',
                'stage_seconds_scope':'inclusive native evaluator wall time; no replay generation calls',
                'python_role':'record reconstruction and checkpoint persistence'}
            records.append(record)
        return records

    def retained_records(self,start_index=0):
        if self.pointer is None:raise ValueError('Closed native batch')
        if self.retention!='survivors':raise ValueError('Expected compact batch')
        if isinstance(start_index,bool) or not isinstance(start_index,int) or not 0<=start_index<=MASK64 or start_index+len(self.seeds)>MASK64+1:
            raise ValueError('Invalid full64 range')
        records=[]
        cfg=self.prototype.cfg
        if two_group_policy(cfg):
            cfg=dict(cfg);cfg['search']=dict(cfg.get('search',{}));cfg['search']['max_misses']=self.max_misses
        for i in range(self.pointer.result_count):
            native=self.pointer.results[i];offset=native.input_offset
            raw_seed=int(self.seeds[offset])
            signed_seed=raw_seed if raw_seed<(1<<63) else raw_seed-(1<<64)
            if dynamic_policy(cfg):
                provider=ReplayProvider(native,self.prototype)
                record=evaluate_dynamic_seed(start_index+offset,signed_seed,cfg,
                    backend_factory=lambda _:provider)
                if len(record['anchors'])!=1 or record['anchors'][0]['baseline_score_observed']!=native.anchors[0].score:
                    raise RuntimeError('Native dynamic retained-record parity failure')
                stage_keys=['stronghold',*[f'structure_{n}' for n in NAMES[:10]],
                    'final_nether_pair','biome_palette_4y','dynamic_center_search','structure_outpost']
                record['stage_seconds']={key:float(native.stage_seconds[k])
                    for k,key in enumerate(stage_keys) if native.stage_seconds[k]}
                record['total_seconds']+=float(native.seconds)
            else:record=build_record(native,start_index+offset,signed_seed,cfg)
            for j,a in enumerate(record['anchors']):
                c=native.anchors[j]
                misses=int(c.count_missing & self.prototype.policy.flexible_mask).bit_count() if two_group_policy(cfg) else int(c.count_missing).bit_count()+13-int(c.biome_mask).bit_count()
                if (not c.biome_evaluated or misses>self.max_misses or
                    (two_group_policy(cfg) and (c.fatal_missing or (c.biome_mask & self.prototype.required_biome_mask)!=self.prototype.required_biome_mask)) or
                    (not two_group_policy(cfg) and misses!=len(a['pending_reasons'])) or
                    (origin_policy(cfg) and c.stronghold_count<1)):
                    raise RuntimeError('Native retention decision parity failure')
                a['retention']={'classification':'PREDICTED_SURVIVOR' if two_group_policy(cfg) or not misses else 'NEAR_MISS',
                    'unmet_requirements':misses,'allowed_unmet_requirements':self.max_misses,
                    'requirements_total':baseline_requirements(self.prototype.cfg),
                    'scope':('Structure predictions (v3: 13 mandatory floors; Jungle Temple optional), 13 Overworld biome families and 5 Nether biome families; no terrain gate' if dynamic_policy(self.prototype.cfg) else f'{baseline_requirements(self.prototype.cfg)-13} structure-count and 13 biome-family predictor requirements; marine starts required, terrain unassessed' if marine_baseline_policy(self.prototype.cfg) else f'{baseline_requirements(self.prototype.cfg)-13} core structure-count and 13 biome-family requirements; marine deferred' if locked_policy(self.prototype.cfg) else '12 structure-count and 13 biome-family predictor requirements at this anchor')}
            if self.synthetic:record['prototype']={'synthetic':True,'provider':'explicit_native_retention_fixture','evidence':'synthetic provider fixture; not a natural-world discovery'}
            record['retention']={'mode':'survivors','max_misses':self.max_misses,
                                 'discarded_anchor_records_not_retained':True}
            records.append(record)
        return records

    def retention_receipt(self):
        if self.pointer is None or self.retention!='survivors':raise ValueError('Expected open compact batch')
        # C allocated this zero-initialized fixed-width buffer. Hashing visits no
        # per-input Python dictionaries and covers every input and decision.
        raw=self.prototype.ffi.buffer(self.pointer.verdicts,self.pointer.count*self.prototype.ffi.sizeof('NBVerdict'))
        digest=hashlib.sha256(raw).hexdigest()
        # Totals from retained records; full anchor count is summed in C below.
        return {'version':'native-retention-receipt-v1','inputs':self.pointer.count,
                'input_decisions_sha256':digest,'retained_inputs':self.pointer.result_count,
                'retained_anchors':int(self.pointer.retained_anchors),
                'discovered_anchors':int(self.pointer.discovered_anchors)}


class ReplayProvider:
    """Return only evidence already calculated by C; unknown queries fail closed."""
    def __init__(self,result,prototype):
        self.native_work={};self.discovery=self.points(result.discovery)
        self.dynamic_center=(int(result.anchors[0].x),int(result.anchors[0].z)) if dynamic_policy(prototype.cfg) and result.nanchors else None
        self.center_refinement=None
        if self.dynamic_center is not None and result.anchors[0].refinement_coarse_points:
            a=result.anchors[0]
            self.center_refinement={
                'revision':'native-grid-16-local-8-v1',
                'centroid_unrefined':[int(a.centroid_x),int(a.centroid_z)],
                'sweep_score':int(a.centroid_score),
                'refinement_gain':int(a.score-a.centroid_score),
                'grid_step':int(a.refinement_grid_step),
                'coarse_points':int(a.refinement_coarse_points),
                'fine_points':int(a.refinement_fine_points),
                'scope':'all eligible 16-block centers, local 8-block windows, and original representative; pinned predictor only',
                'global_8_grid_optimum':False}

        self.dynamic_no_anchor=bool(dynamic_policy(prototype.cfg) and not result.nanchors)
        self.queries={};self.ids={};self.nether_ids={};self.pairs={};self.igloo_basements=set()
        for j in range(result.nanchors):
            a=result.anchors[j];h=prototype.policy.overworld_half;nh=prototype.policy.nether_half
            bounds=(a.x-h,a.z-h,a.x+h-1,a.z+h-1)
            if dynamic_policy(prototype.cfg):
                from seed_search.realm.dynamic import nether_bounds
                bb=nether_bounds((a.x,a.z),nh);nb=native_bounds(bb)
            else:
                nx=-((-a.x)//8);nz=-((-a.z)//8);nb=(nx-nh,nz-nh,nx+nh-1,nz+nh-1)
            for k,name in enumerate(NAMES):
                o=a.observations[k]
                if not o.evaluated:continue
                b=nb if k in (10,11) else bounds
                self.queries[(name,b)]={'raw':self.points(o.raw),'viable':self.points(o.viable),
                                       'floor':self.points(o.floor),'full':bool(o.full)}
                if name=='mansion':
                    for q,(x,z) in enumerate(self.points(o.viable)):self.ids[(x,63,z)]=int(o.mansion_ids[q])
            if a.observations[10].evaluated:
                self.pairs[nb]={n:(self.queries[(n,nb)]['raw'],self.queries[(n,nb)]['viable']) for n in ('fortress','bastion')}
            for q in range(a.biome_n):
                self.ids[tuple(int(a.biome_xyz[3*q+t]) for t in range(3))]=int(a.biome_ids[q])
            if dynamic_policy(prototype.cfg):
                for k,name in enumerate(('swamp_hut','igloo','trail_ruins','ocean_ruin','buried_treasure')):
                    o=a.optional[k]
                    self.queries[(name,bounds)]={'raw':self.points(o.raw),'viable':self.points(o.viable),'floor':[],'full':True}
                    if name=='igloo':self.igloo_basements.update(self.points(o.viable))
                for q in range(a.nether_biome_n):
                    self.nether_ids[tuple(int(a.nether_biome_xyz[3*q+t]) for t in range(3))]=int(a.nether_biome_ids[q])
                if hasattr(a,'bastion_count'):
                    self.bastion_variants={(int(a.bastion_coords[2*b_idx]),int(a.bastion_coords[2*b_idx+1])):int(a.bastion_variants[b_idx])
                                           for b_idx in range(a.bastion_count)}
                else:self.bastion_variants={}
                if hasattr(a,'scenic_bonus'):
                    self.scenic_bonus=int(a.scenic_bonus)
                    self.scenic_witness=(int(a.scenic_witness[0]),int(a.scenic_witness[1])) if a.scenic_bonus else None
                    self.river_witness=(int(a.river_witness[0]),int(a.river_witness[1])) if a.scenic_bonus else None
                if hasattr(a,'village_spread_bonus'):
                    self.village_spread_bonus=int(a.village_spread_bonus)
                    self.village_triple=tuple((int(a.village_triple[2*i]),int(a.village_triple[2*i+1])) for i in range(3)) if a.village_spread_bonus else None
                if hasattr(a,'treasure_bastion'):
                    self.treasure_bastion=int(a.treasure_bastion)
        self.discovery_bounds=native_bounds(prototype.cfg['discovery']['overworld_bounds'])

    @staticmethod
    def points(points):return [(int(points.xz[2*i]),int(points.xz[2*i+1])) for i in range(points.n)]
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def structure_pair(self,name,bounds):
        if name=='stronghold':
            if tuple(bounds)!=self.discovery_bounds:raise RuntimeError('Uncomputed discovery bounds')
            return self.discovery,self.discovery
        q=self.queries[(name,tuple(bounds))]
        if not q['full']:raise RuntimeError('Complete inventory was not calculated in native code')
        return q['raw'],q['viable']
    def structure_count(self,name,bounds,minimum):
        q=self.queries[(name,tuple(bounds))]
        return q['floor']
    def igloo_basement(self,x,z):return (x,z) in self.igloo_basements
    def bastion_variant(self,x,z):return self.bastion_variants.get((x,z),-1)
    def nether_structure_pairs(self,bounds):return self.pairs[tuple(bounds)]
    def biome_points(self,points,dimension=0):
        source=self.nether_ids if dimension==-1 else self.ids
        return np.array([source[tuple(map(int,p))] for p in points],dtype=np.int32)


def persist_scan(prototype,run,count,*,run_key=0,threads=18,batch_size=256,resume=False):
    """Bounded experimental scan using the complete existing RealmStore schema."""
    if isinstance(count,bool) or not isinstance(count,int) or not 1<=count<=100000:raise ValueError('Pilot count must be 1–100,000')
    if not 1<=batch_size<=16384:raise ValueError('Invalid native batch size')
    require_supported_policy(prototype.cfg,'A native Realm pilot')
    cfg=json.loads(json.dumps(prototype.cfg));cfg['search']['run_key']=str(run_key)
    identity={'config':cfg,'prototype':prototype.identity,'count':count,'evidence_schema':'realm-full-records-v1'}
    wall=time.perf_counter();native=decode=persist=0.;batches=0
    with RealmStore(run,identity=identity,resume=resume) as store:
        store.configure_range(0,count,batch_size);store.recover_assignments()
        while True:
            assigned=store.claim_range('native-prototype')
            if assigned is None:break
            start,end=assigned;seeds=[seed_from_index(i,run_key) for i in range(start,end)]
            with prototype.sweep(seeds,threads) as batch:
                native+=batch.native_seconds;t=time.perf_counter();records=batch.records(start)
                decode+=time.perf_counter()-t
            for i,record in enumerate(records):
                if record['seed']!=str(seeds[i]) or record['index']!=start+i:raise RuntimeError('Batch coverage identity mismatch')
            t=time.perf_counter();store.complete_range(start,end,records);persist+=time.perf_counter()-t;batches+=1
        status=store.status()
        if status['completed_seeds']!=count:raise RuntimeError('Incomplete persisted native pilot')
    seconds=time.perf_counter()-wall
    return {'count':count,'wall_seconds':seconds,'input_seeds_per_second':count/seconds,
            'native_seconds':native,'reconstruction_seconds':decode,'persistence_seconds':persist,
            'batches':batches,'threads':threads,'batch_size':batch_size,'status':status,
            'scope':'native baseline + complete Python evidence reconstruction + RealmStore FULL SQLite; no terrain/BDS',
            'resume_note':'A resumed completed pilot does not measure new-input throughput'}


# reserve.compatible_resume_identity rewrites nothing unless the Prototype class still has this
# reviewed AST; checking that first avoids its read-only (but side-file creating) database open.
_LEGACY_PROTOTYPE_AST_SHA256='3ee6a3f35a5e475d5b77e024958f2c779650d23c48d68bd0ff919f6069aa0b75'


def _legacy_adapter_translation_possible():
    import ast
    node=next(n for n in ast.parse(Path(__file__).read_text()).body if isinstance(n,ast.ClassDef) and n.name=='Prototype')
    return hashlib.sha256(ast.dump(node).encode()).hexdigest()==_LEGACY_PROTOTYPE_AST_SHA256


def checkpoint_identity(base, cfg, retention, selection, *, bind_selection):
    identity = {**base, 'retention': retention}
    if bind_selection:
        identity['top_selection'] = selection
    if dynamic_v3_policy(cfg):
        identity['center_refinement'] = 'native-grid-16-local-8-v1'
    return identity


def persist_pipeline(prototype,run,count,*,run_key=0,threads=30,batch_size=1024,
                     resume=False,encoded=True,max_prepared_bytes=256<<20,
                     stop_after=None,progress=None,start_index=0,identity=None,
                     allow_prediction_scale=False,production=False,inflight=3,retention="full",max_misses=0,
                     prepare_on_writer=False,top_k=0,compatibility=None):
    """Bounded native producer, record preparer and connection-owning writer.

    CFFI releases the GIL during generation. Record preparation runs on its own thread; SQLite stays on
    the writer thread. No initialized OpenMP state is forked. Every outstanding
    batch has a native allocation cap. Exceptions close all buffers, stop new
    claims, and recover uncommitted leases. No fallback changes implementation.
    """
    validate_sequence_range(start_index, count, prototype.cfg['search'].get('sequence', 'permutation'))
    from concurrent.futures import ThreadPoolExecutor
    from collections import deque,Counter
    from seed_search.realm.native_encoding import fast_records
    from seed_search.realm.runner import (_scan_lock,_numerical_threads,_scale_gate,
                                         _seed,_validate_batch_seeds,process_tree_resources)
    from seed_search.realm.resources import disk_policy,disk_status
    from seed_search.realm.config import memory_budget_gib
    if isinstance(count,bool) or not isinstance(count,int) or not 0<=count<=MASK64+1:
        raise ValueError('Invalid finite native pipeline count')
    if count>100000 and not (production and allow_prediction_scale):
        raise ValueError('Native ranges above 100,000 require explicit production prediction scale')
    if isinstance(batch_size,bool) or not isinstance(batch_size,int) or not 1<=batch_size<=16384:
        raise ValueError('Invalid native batch size')
    if isinstance(threads,bool) or not isinstance(threads,int) or not 1<=threads<=34:
        raise ValueError('Native pipeline reserves two of 36 CPU slots for preparation/writing')
    if isinstance(inflight,bool) or not isinstance(inflight,int) or not 2<=inflight<=3:
        raise ValueError('Pipeline supports two or three bounded in-flight batches')
    if isinstance(max_prepared_bytes,bool) or not isinstance(max_prepared_bytes,int) or max_prepared_bytes<1:
        raise ValueError('Invalid prepared byte budget')
    if type(prepare_on_writer) is not bool:raise ValueError('Invalid preparation scheduling mode')
    if isinstance(start_index,bool) or not isinstance(start_index,int) or not 0<=start_index<=MASK64+1 or start_index+count>MASK64+1:
        raise ValueError('Invalid full64 range')
    if stop_after is not None and (isinstance(stop_after,bool) or not isinstance(stop_after,int) or stop_after<0):
        raise ValueError('Invalid stop_after')
    if retention not in ('full','survivors'):raise ValueError('Unknown retention mode')
    if isinstance(max_misses,bool) or not isinstance(max_misses,int) or not 0<=max_misses<=25 or (retention=='full' and max_misses):raise ValueError('Invalid retention threshold')
    require_supported_policy(prototype.cfg,'A native Realm scan')
    from seed_search.realm.store import inspect_checkpoint,require_resume_range
    def checkpoint_preflight(identity=None):
        # Read-only: the refusals below otherwise happen only after RealmStore has opened
        # (and so written to) the checkpoint.
        view=inspect_checkpoint(run,identity,resume)
        if view is not None and resume:
            previous=view.get_state('native_pipeline') or {}
            if 'top_k' in previous and previous['top_k']!=top_k:
                raise ValueError('Top-K capacity cannot change on resume; use a fresh run')
        return view
    view=checkpoint_preflight()
    # reserve.resume_policy reads the same rows with sqlite mode=ro, which leaves -wal/-shm files
    # behind on a refused launch; derive its answer from the immutable view instead.
    from seed_search.realm.reserve import selection_policy
    if not resume:
        selection,bind_selection=selection_policy(top_k),True
    else:
        saved_identity=view.identity or {}
        saved=saved_identity.get('top_selection')
        if saved is None:saved=view.get_state('top_selection')
        selection=selection_policy(top_k,saved=saved,historical=saved is None)
        bind_selection='top_selection' in saved_identity
    cfg=json.loads(json.dumps(prototype.cfg));cfg['search']['run_key']=str(run_key)
    identity=identity or {'config':cfg,'prototype':prototype.identity,'count':count,'start_index':start_index,
                         'evidence_schema':'realm-full-records-v1','adapter':'owned-native-pipeline-v1'}
    identity=checkpoint_identity(identity, cfg, {'mode':retention,'max_misses':max_misses},
                                 selection, bind_selection=bind_selection)
    if resume and _legacy_adapter_translation_possible():
        from seed_search.realm.reserve import compatible_resume_identity
        identity=compatible_resume_identity(run,identity)

    def preflight():
        view=checkpoint_preflight(identity)
        require_resume_range(view,start_index,start_index+count)
        if view is not None:
            saved_selection=view.get_state('top_selection')
            if saved_selection is not None and saved_selection!=selection:
                raise ValueError('Candidate reserve policy cannot change on resume')
        if production:_scale_gate(cfg,run,count,allow_prediction_scale,report=compatibility)
    def admit():
        if compatibility is not None:
            from seed_search.realm.runner import publish_compatibility
            publish_compatibility(run,compatibility)
        if production:_scale_gate(cfg,run,count,allow_prediction_scale)
    os.environ.setdefault("KMP_BLOCKTIME", "0")
    limits=disk_policy(cfg['search'],retention=retention);_,ceiling,reserve=memory_budget_gib(cfg['search'])
    wall=time.perf_counter();cpu=time.process_time();service=Counter();latencies=deque(maxlen=4096);pending=deque()
    peak=0;batches=committed=dispatched=0;failure=None;interrupted=False;max_pending=0;max_payload=0
    pool=None;preparer=None;native_futures=set();last_monitor=0.;last_progress=0.
    run_key_val=cfg['search'].get('run_key', 0)
    try:run_key_int=int(run_key_val)
    except (ValueError,TypeError):run_key_int=int.from_bytes(hashlib.sha256(str(run_key_val).encode()).digest()[:8], 'big')
    tracker=None;top50_path=None
    publish_interval = LEADERBOARD_PUBLISH_SECONDS if cfg['game']['target_version']=='26.70' else None
    next_publish = None
    if top_k>0:
        from seed_search.realm.top_tracker import Top50Tracker
        tracker=Top50Tracker(capacity=selection['candidate_capacity'], winner_limit=top_k, reserve_policy=selection)
        top50_path=Path(run)/'top50.json'
    def observe_committed(rows):
        from seed_search.realm.top_tracker import committed_record
        for seed_payload,candidate_payload in rows:
            tracker.observe(committed_record(seed_payload,candidate_payload))
    seq_name = cfg['search'].get('sequence', 'permutation')
    low32_val = cfg['search'].get('low32', 0)
    try:
        low32_int = int(low32_val)
    except (ValueError, TypeError):
        low32_int = 0
    def compute(first,end,cutoff):
        before=time.perf_counter()
        if seq_name == 'permutation':
            seeds = seeds_np(first, end, run_key_int)
        elif seq_name == 'strided':
            seeds = seeds_strided_np(first, end, low32_int)
        else:
            seeds = [_seed(i, cfg['search']) for i in range(first, end)]
        seed_seconds=time.perf_counter()-before
        sweep_kw={'retention':retention,'max_misses':max_misses} if retention=='survivors' else {}
        if cutoff is not None:sweep_kw['cutoff_score']=cutoff
        if dynamic_v3_policy(cfg):sweep_kw['refine_centers']=True
        return prototype.sweep(seeds,threads,**sweep_kw),seed_seconds
    def prepare(native_future,first,end,store):
        batch,seed_seconds=native_future.result()
        with batch:
            before=time.perf_counter()
            records=batch.retained_records(first) if retention=='survivors' else (
                fast_records(batch,first,store) if encoded and not origin_policy(cfg) else batch.records(first))
            record_seconds=time.perf_counter()-before
            if retention=='full':_validate_batch_seeds(first,end,records,cfg['search'])
            else:
                for record in records:_validate_batch_seeds(record['index'],record['index']+1,[record],cfg['search'])
            before=time.perf_counter();prepared=(store.prepare_retained_range(first,end,records,batch.retention_receipt()) if retention=='survivors' else store.prepare_range(first,end,records))
            prepare_seconds=time.perf_counter()-before
            owned_estimate=prepared.payload_bytes*2+sum(len(r)*64 for r in prepared.seed_rows+prepared.candidate_rows)
            if owned_estimate>max_prepared_bytes:
                raise RuntimeError('Prepared batch exceeds owned byte budget; retry with smaller batches')
            return prepared,{'seed_preparation_seconds':seed_seconds,'native_seconds':batch.native_seconds,
                             'record_seconds':record_seconds,'preparation_wall_seconds':prepare_seconds},owned_estimate
    def submit(store):
        nonlocal dispatched,max_pending
        budget=None if stop_after is None else stop_after-dispatched
        if budget is not None and budget<=0:return False
        assigned=store.claim_range('native-pipeline',max_seeds=batch_size if budget is None else min(batch_size,budget))
        if assigned is None:return False
        first,end=assigned
        attempt=store.db.execute('SELECT attempts FROM ranges WHERE start=?',(f'{first:020d}',)).fetchone()[0]
        # Snapshot the committed heap on its owning writer thread.
        cutoff = tracker.cutoff_score() if retention == 'survivors' and tracker is not None else None
        native_future=pool.submit(compute,first,end,cutoff);native_futures.add(native_future)
        future=None if prepare_on_writer else preparer.submit(prepare,native_future,first,end,store)
        pending.append((first,end,attempt,future,time.perf_counter(),native_future))
        dispatched+=end-first;max_pending=max(max_pending,len(pending));return True
    with _scan_lock(run,preflight,admit),_numerical_threads(),RealmStore(run,identity=identity,resume=resume) as store:
        previous_pipeline=store.get_state('native_pipeline') or {}
        if resume and 'top_k' in previous_pipeline and previous_pipeline['top_k']!=top_k:
            raise ValueError('Top-K capacity cannot change on resume; use a fresh run')
        saved_selection=store.get_state('top_selection')
        if saved_selection is not None and saved_selection!=selection:
            raise ValueError('Candidate reserve policy cannot change on resume')
        store.set_state('top_selection',selection)
        store.db.commit()
        store.configure_range(start_index,start_index+count,batch_size);store.recover_assignments()
        if tracker is not None and resume:
            # The candidate table and range receipts commit together. JSON is only
            # a presentation cache and may be stale, absent, or corrupt at restart.
            from seed_search.realm.top_tracker import replay_committed
            replay_committed(tracker,store.db)
        if tracker is not None:
            # The tracker starts dirty: this first publish repairs stale JSON and SQL.
            tracker.publish(str(top50_path),store.db,force=True)
            if publish_interval is not None:
                next_publish = time.perf_counter() + publish_interval
        completed=store.get_state('completed_seeds')
        initial_disk=disk_status(store.run,limits,remaining_seeds=count-completed,
            completed_seeds=completed,previous_sample=store.get_state('workspace_disk'))
        store.set_state('workspace_disk',initial_disk)
        def check_capacity(additional_bytes):
            completed=store.get_state('completed_seeds')
            return disk_status(store.run,limits,additional_bytes=additional_bytes,
                completed_seeds=completed,remaining_seeds=count-completed)
        pool=ThreadPoolExecutor(max_workers=1,thread_name_prefix='native-blueprint')
        preparer=ThreadPoolExecutor(max_workers=1,thread_name_prefix='native-records')
        try:
            while len(pending)<inflight and submit(store):pass
            while pending:
                first,end,attempt,future,queued,native_future=pending.popleft()
                before=time.perf_counter()
                if future is None:
                    native_future.result()
                    service['queue_wait_seconds']+=time.perf_counter()-before
                    prepared,stage_times,owned_estimate=prepare(native_future,first,end,store)
                else:
                    prepared,stage_times,owned_estimate=future.result()
                    service['queue_wait_seconds']+=time.perf_counter()-before
                service.update(stage_times)
                max_payload=max(max_payload,owned_estimate)
                before=time.perf_counter()
                store.complete_prepared(prepared,lease=('native-pipeline',attempt),
                    capacity_check=check_capacity)
                if tracker is not None and prepared.candidate_rows:
                    wanted={row[1] for row in prepared.candidate_rows}
                    seed_payloads={row[0]:row[2] for row in prepared.seed_rows if row[0] in wanted}
                    observe_committed((seed_payloads[row[1]],row[4]) for row in prepared.candidate_rows)
                service['writer_wall_seconds']+=time.perf_counter()-before
                service.update(store.last_range_timings)
                batches+=1;committed+=end-first;latencies.append(time.perf_counter()-queued)
                del prepared
                native_futures.discard(native_future)
                while len(pending)<inflight and submit(store):pass
                now=time.perf_counter()
                if now-last_monitor>=1:
                    resources=process_tree_resources() or {}
                    if not resources.get('available') and not resources.get('fallback'):raise RuntimeError('Process-tree monitoring unavailable; checkpoint retained')
                    peak=max(peak,resources['rss_bytes']);last_monitor=now
                    if resources['rss_bytes']+reserve*(1<<30)>ceiling*(1<<30):
                        raise RuntimeError('Process-tree RSS plus reserve exceeded memory ceiling')
                if progress is not None:
                    report_progress = now-last_progress>=PROGRESS_SECONDS
                    # Legacy runs publish at progress ticks. The 26.70 writer has its own deadline.
                    publish_due = report_progress if next_publish is None else now>=next_publish
                    if tracker is not None and publish_due:
                        if tracker.publish(str(top50_path),store.db) and next_publish is not None:
                            next_publish = time.perf_counter() + publish_interval
                    if report_progress:
                        progress(store.status());last_progress=now
                while len(pending)<inflight and submit(store):pass
        except KeyboardInterrupt:
            interrupted=True
        except BaseException as exc:
            failure=exc
        finally:
            before=time.perf_counter()
            # Running C calls are finite/capped and cannot be killed safely;
            # cancellation prevents queued starts, then closes every owned result.
            for first,end,attempt,future,queued,native_future in pending:
                if future is not None:future.cancel()
            for native_future in native_futures:native_future.cancel()
            pool.shutdown(wait=True,cancel_futures=True)
            preparer.shutdown(wait=True,cancel_futures=True)
            for native_future in native_futures:
                if not native_future.cancelled():
                    try:native_future.result()[0].close()
                    except BaseException:pass
            if tracker is not None and failure is None:
                # Forced final publish on completion or stop; a failure is reported, not swallowed.
                try:tracker.publish(str(top50_path),store.db,force=True)
                except Exception as exc:failure=exc
            if tracker is not None:
                service['leaderboard_publish_seconds']=tracker.publish_seconds
            service['shutdown_seconds']=time.perf_counter()-before
            store.recover_assignments()
            store.set_state('native_pipeline',{'threads':threads,'cpu_slots':threads+2,'batch_size':batch_size,
                'max_outstanding_batches':max_pending,'max_prepared_owned_estimate_bytes':max_payload,
                'max_native_buffer_bytes_per_batch':int(prototype.policy.max_buffer_bytes),
                'max_prepared_bytes':max_prepared_bytes,'service_seconds':dict(service),'batches':batches,
                'prepare_on_writer':prepare_on_writer,'top_k':top_k,
                'leaderboard_publishes':tracker.publishes if tracker is not None else 0,
                'candidate_capacity':selection['candidate_capacity'],'reserve_factor':selection['reserve_factor'],
                'retention':retention,'max_misses':max_misses,'invocation_completed_seeds':committed,'interrupted':interrupted,
                'error':str(failure) if failure else None})
            status=store.status()
        if failure is not None:raise failure
    seconds=time.perf_counter()-wall
    return {'count':count,'newly_committed':committed,'wall_seconds':seconds,
            'input_seeds_per_second':committed/seconds,'process_cpu_seconds':time.process_time()-cpu,
            **dict(service),'batches':batches,'threads':threads,'batch_size':batch_size,
            'batch_latencies_seconds':list(latencies),'batch_latency_sample_scope':'last 4096 completed batches',
            'max_outstanding_batches':max_pending,
            'max_prepared_owned_estimate_bytes':max_payload,'peak_process_tree_rss_bytes':peak,
            'status':status,'interrupted':interrupted,'encoded':encoded,'retention':retention,'max_misses':max_misses,
            'top_k':top_k,'candidate_policy':selection,'top_tracker':tracker,
            'leaderboard_publishes':tracker.publishes if tracker is not None else 0,
            'cutoff_score':tracker.cutoff_score() if tracker is not None else None,
            'scope':('complete baseline evidence and FULL SQLite' if retention=='full' else 'C-filtered survivor/near-miss evidence and FULL SQLite range checkpoints')+', startup/drain/close included; no terrain/BDS'}



def run_native_scan(cfg,output,count,start_index=0,resume=False,identity=None,*,native_build=None,
                    native_threads=16,native_batch_size=4096,stop_after=None,progress=None,
                    allow_prediction_scale=False,retention="full",max_misses=None,top_k=None,
                    catalog_root=None,catalog_sample_cap=100,compatibility=None):
    """Production opt-in; unsupported profiles fail before any input publication."""
    validate_config(cfg)
    require_supported_policy(cfg,'A native Realm scan')
    validate_sequence_range(start_index, count, cfg['search'].get('sequence', 'permutation'))
    if max_misses is None:max_misses=cfg['search']['max_misses'] if retention=='survivors' and two_group_policy(cfg) else 0
    if two_group_policy(cfg) and retention=='survivors' and max_misses!=cfg['search']['max_misses']:
        raise ValueError('V2 survivor budget must match the resolved config; set search.max_misses in the policy')
    if isinstance(count,bool) or not isinstance(count,int) or not 0<=count<=MASK64+1 or isinstance(start_index,bool) or not isinstance(start_index,int) or not 0<=start_index<=MASK64+1 or start_index+count>MASK64+1:raise ValueError('Invalid bounded full64 range')
    if count>100000 and not allow_prediction_scale:
        raise ValueError('Native ranges above 100,000 require explicit prediction scale')
    search=cfg['search']
    if search.get('numeric_threads_per_worker',1)!=1:raise ValueError('Numerical threads must equal one')
    if search.get('sequence')=='manifest':
        values=search.get('manifest_seeds')
        if (not isinstance(values,list) or not 1<=len(values)<=10000 or
            any(not isinstance(v,str) or str(parse_seed(v))!=v for v in values) or
            len(set(values))!=len(values) or start_index+count>len(values)):
            raise ValueError('Invalid or insufficient canonical full64 seed manifest')
    prototype=Prototype(native_build,cfg)
    if native_threads>1 and not prototype.identity['openmp']:raise ValueError('Native threads above one need an explicitly built OpenMP extension')
    ident=dict(identity or {'config':cfg,'count':count,'start_index':start_index,'backend':production_identity()})
    ident.update(execution='native',native=prototype.identity,
                 native_build=str(Path(native_build).resolve()) if native_build is not None else None,
                 evaluator='seed_search.realm.native_batch:run_native_scan')
    if top_k is None:top_k=search.get('top_k',0)
    if type(top_k) is not int or not 0<=top_k<=1000:raise ValueError('top_k must be an integer in 0–1000')
    harvest=None
    if catalog_root is not None:
        from ..profile import require_legacy_profile
        require_legacy_profile('The public catalog')
        from ..catalog.bridge import prepare_campaign
        harvest=prepare_campaign(search,output,start_index,count,ident,catalog_root,sample_cap=catalog_sample_cap)
        ident['catalog_harvest']={k:harvest[k] for k in ('root','sample_cap','campaign_id')}
        print(json.dumps({'catalog_handoff':harvest}),file=sys.stderr,flush=True)
    result=persist_pipeline(prototype,output,count,run_key=search['run_key'],threads=native_threads,
        batch_size=native_batch_size,resume=resume,stop_after=stop_after,progress=progress,
        start_index=start_index,identity=ident,allow_prediction_scale=allow_prediction_scale,production=True,retention=retention,max_misses=max_misses,
        top_k=top_k,compatibility=compatibility)
    status=result['status'];status['interrupted']=result['interrupted']
    if harvest is not None:status['catalog_harvest']=harvest
    if top_k>0:
        status['top_k']=top_k
        status['cutoff_score']=result['cutoff_score']
        status['leaderboard_publishes']=result['leaderboard_publishes']
        status['top_candidates_count']=min(top_k,len(result['top_tracker'])) if result['top_tracker'] is not None else 0
        status['candidate_policy']=result['candidate_policy']
        status['reserve_candidates_count']=max(0,len(result['top_tracker'])-top_k) if result['top_tracker'] is not None else 0
    status['execution']={'kind':'native','threads':native_threads,'batch_size':native_batch_size,
                         'newly_committed':result['newly_committed'],'wall_seconds':result['wall_seconds'],
                         'batch_latency_sample_scope':result['batch_latency_sample_scope'],
                         'batch_latency_p50_seconds':statistics.median(result['batch_latencies_seconds']) if result['batch_latencies_seconds'] else None,
                         'batch_latency_p95_seconds':sorted(result['batch_latencies_seconds'])[min(len(result['batch_latencies_seconds'])-1,int(.95*len(result['batch_latencies_seconds'])))] if result['batch_latencies_seconds'] else None,
                         'retention':retention,'max_misses':max_misses,
                         ('durably_persisted_inputs_per_second' if retention=='full' else 'checkpointed_scanned_inputs_per_second'):result['input_seeds_per_second']}
    if dynamic_v3_policy(cfg):
        status['execution']['center_refinement']='native-grid-16-local-8-v1'
    return status
