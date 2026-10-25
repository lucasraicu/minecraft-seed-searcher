"""Ephemeral immutable read models; original CAS and scorer remain authoritative.

No query writes an index or starts extraction. Read models share CatalogService's
existing serialized-cache allowance and are expendable after a process restart.
"""
import struct
import hashlib
import marshal
import zlib
from .registry import canonical_json,digest


def cached_projection(service, store, entry, side, registry, *, mode=None, verified=None):
    """Request-local decoded copies from a bounded immutable process-local cache.

    Only validated packed rows are serialized here; marshal bytes never come from
    disk or a client. Every reuse rehashes the original source CAS bytes. The cache
    shares the existing allowance and is discarded completely on process restart.
    """
    reference = entry['summary_artifacts'][str(side)]
    key = ('verified-packed-projection-v1', digest([entry, side, mode, store._query_validator_id()]))
    cached = service._read_view_get(key)
    if cached is not None:
        header, compressed = cached
        if (not isinstance(header, dict) or not isinstance(compressed,bytes)
                or set(header) != {'revision','reference','mode','expanded_bytes','sha256'}
                or header['revision'] != 'process-local-packed-rows-v1' or header['reference'] != reference
                or header['mode'] != mode
                or type(header['expanded_bytes']) is not int or not 0 <= header['expanded_bytes'] <= 16 << 20
                or hashlib.sha256(compressed).hexdigest() != header['sha256']):
            raise ValueError('Invalid cached projection binding/checksum')
        if verified is None:
            store.artifacts._read_verified_raw(reference)
        elif (not isinstance(verified,tuple) or len(verified)!=2 or verified[0] != reference
                or not isinstance(verified[1],bytes)):
            raise ValueError('Verified source differs from cached projection')
        try:
            decoder = zlib.decompressobj()
            raw = decoder.decompress(compressed, header['expanded_bytes']+1)
            if (len(raw) != header['expanded_bytes'] or not decoder.eof
                    or decoder.unused_data or decoder.unconsumed_tail):
                raise ValueError('Cached projection expansion differs')
            packed = marshal.loads(raw)
        except (ValueError, EOFError, TypeError, zlib.error) as exc:
            raise ValueError('Invalid process-local projection encoding') from exc
        if not isinstance(packed, list) or len(packed) > 1024:
            raise ValueError('Invalid cached projection rows')
        return store._unpack_query_rows(packed, entry, registry, side, mode,
                                       validate=False, lazy_features=True)
    rows = store._projection(entry, side, mode, lazy_features=True, _verified=verified)
    if all(isinstance(getattr(row['features'], 'blocks', None), list) for row in rows):
        packed = [[r['layout_id'], r['anchor'], r['anchor_modes'], r['legacy'], r['features'].blocks]
                  for r in rows]
    else:
        packed = store._pack_query_rows(rows, registry)
    raw = marshal.dumps(packed)
    if len(raw) <= 16 << 20:
        compressed = zlib.compress(raw, 1)
        header = dict(revision='process-local-packed-rows-v1', reference=reference, mode=mode,
            expanded_bytes=len(raw), sha256=hashlib.sha256(compressed).hexdigest())
        service._read_view_put(key, (header, compressed))
    return rows


def structure_rules(request,registry):
    """Only proven complete structure failures can remove an anchor.

    Missing biome witnesses always remain unknown; a biome ANY row cannot exclude
    anything. Preferences cannot exclude anything either.
    """
    by_id={f['id']:f for f in registry['features']};rules=[]
    for row in request['rows']:
        if row['rule']!='required' or row['kind']!='structure_count':continue
        fid=row['feature'];dimension=by_id[fid]['dimension'];scope=row['scope']
        radii=registry.get('nether_radii',(64,128,256))if dimension=='nether'else registry.get('overworld_radii',(256,512,1024))
        index=3 if scope['kind']=='inside_border'else list(radii).index(scope['radius'])
        rules.append((fid,index,row['at_least']))
    return rules


def pack_masks(rows,registry):
    features=[f['id']for f in registry['features']if f['kind']=='structure_count']
    # Counts are factual uint32 values, never clipped to the UI maximum 32.
    stride=len(rows)*20;parts=[]
    for fid in features:
        for row in rows:
            blocks=getattr(row['features'],'blocks',None)
            if blocks is not None:
                slot,_=row['features'].slots[fid]
                counts,complete,_,_=blocks[slot]
            else:
                block=row['features'][fid];counts=block['counts']
                complete=sum(int(bool(v))<<i for i,v in enumerate(block['complete']))
            parts.append(struct.pack('<5I',*counts,complete))
    return dict(features=features,layouts=[r['layout_id']for r in rows],stride=stride),b''.join(parts)


def candidate_layouts(header,columns,rules):
    slots={fid:i for i,fid in enumerate(header['features'])};allowed=[]
    for i,lid in enumerate(header['layouts']):
        keep=True
        for fid,scope,minimum in rules:
            offset=slots[fid]*header['stride']+i*20
            count=struct.unpack_from('<I',columns,offset+scope*4)[0]
            complete=struct.unpack_from('<I',columns,offset+16)[0]
            if count<minimum and complete&(1<<scope):keep=False;break
        if keep:allowed.append(lid)
    return set(allowed)


def filtered_summaries(service,store,manifest,request,check):
    """Warm typed masks avoid JSON decoding worlds with no possible anchor.

    Every reused mask rehashes its bound projection, even when no rows survive.
    Snapshot pages/bindings have already been checked by _query_snapshot. Cold
    masks come through the original projection validation and are request-local.
    """
    registry=manifest.get('registry')
    if registry is None:
        from .registry import REGISTRY_V2
        registry=REGISTRY_V2
    rules=structure_rules(request,registry)
    side=request['border_side'];mode=request['anchor_mode']
    v3 = manifest.get('revision') == 'catalog-snapshot-v3'
    if not rules:
        if v3:
            for entry in manifest['worlds']:
                check()
                if 'summary_artifacts' not in entry:
                    for row in store.iter_query_summaries(dict(manifest,worlds=[entry]),side,mode,lazy_features=True):
                        check();yield row
                    continue
                for row in cached_projection(service,store,entry,side,registry,mode=mode):
                    if mode in row['anchor_modes']:check();yield row
            return
        for row in store.iter_query_summaries(manifest,side,mode,lazy_features=True):check();yield row
        return
    validator=store._query_validator_id()
    for entry in manifest['worlds']:
        check()
        if 'summary_artifacts'not in entry:
            # Old immutable snapshots retain the original fully verified path.
            for row in store.iter_query_summaries(dict(manifest,worlds=[entry]),side,mode,lazy_features=True):yield row
            continue
        reference=entry['summary_artifacts'][str(side)]
        key=('typed-structure-mask-compressed-v1' if v3 else 'typed-structure-mask-v1',digest([entry,side,mode,validator]))
        cached=service._read_view_get(key)
        rows=None
        raw=None
        if cached is not None:
            # Includes length/SHA and symlink checks. Never trust stat/mtime alone.
            raw=store.artifacts._read_verified_raw(reference)
            header,columns=cached
            if v3:
                if not isinstance(header,dict):
                    raise ValueError('Invalid cached structure mask header')
                expected = header.get('expanded_bytes')
                if (not isinstance(columns,bytes) or type(expected)is not int or not 0<=expected<=16<<20
                        or hashlib.sha256(columns).hexdigest()!=header.get('sha256')):
                    raise ValueError('Invalid cached structure mask')
                try:
                    decoder=zlib.decompressobj();columns=decoder.decompress(columns,expected+1)
                    if len(columns)!=expected or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
                        raise ValueError('Invalid structure mask expansion')
                except zlib.error as exc:raise ValueError('Invalid compressed structure mask') from exc
        else:
            rows=(cached_projection(service,store,entry,side,registry,mode=mode) if v3 else
                  store._projection(entry,side,mode,lazy_features=True))
            if v3:rows=[row for row in rows if mode in row['anchor_modes']]
            header,columns=pack_masks(rows,registry)
            if v3:
                compressed=zlib.compress(columns,1)
                bound=dict(header,expanded_bytes=len(columns),sha256=hashlib.sha256(compressed).hexdigest())
                service._read_view_put(key,(bound,compressed))
            else:service._read_view_put(key,(header,columns))
        selected=candidate_layouts(header,columns,rules)
        if not selected:continue
        if rows is None:
            rows=(cached_projection(service,store,entry,side,registry,mode=mode,verified=(reference,raw)) if v3 else
                  store._projection(entry,side,mode,lazy_features=True,_verified=(reference,raw)))
        for row in rows:
            if row['layout_id']in selected:check();yield row
