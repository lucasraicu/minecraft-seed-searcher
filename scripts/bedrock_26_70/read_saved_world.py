#!/usr/bin/env python3
"""Read the blocks of every chunk the physical-check world saved (post-hoc, offline).

The physical-check run (one BDS 1.26.70.3 world) saved some chunks to its LevelDB when it
stopped; this reads them without starting a server. Only the write-ahead log is read (the
run left no table files; the script refuses a database that has them). For each saved
Overworld chunk with block data it applies the frozen presence rules of
physical-check/cases.json to all blocks at every height, and names the site whose probe
or Ice Caves chunk it is. Writes physical-check/saved-chunks.json.

This analysis was not pre-registered: it was added after the run, when the shipwreck probes
missed both present control wrecks.

  read_saved_world.py [--world DIR]   (default: the world of the physical-check report)
"""
import argparse
import json
import re
import struct
from collections import Counter, defaultdict
from pathlib import Path

from paired_worlds import ROOT

CASES = ROOT / 'fixtures/bedrock-26.70/physical-check/cases.json'
RESULTS = ROOT / 'fixtures/bedrock-26.70/physical-check/results.json'
OUT = ROOT / 'fixtures/bedrock-26.70/physical-check/saved-chunks.json'
SUBCHUNK = 0x2f
# Other built blocks, outside the frozen rules (ocean ruins, trial chambers and the like).
OTHER_BUILT = re.compile(r'bricks|chiseled|copper|cobblestone|polished|_tile|vault|spawner|chest|barrel')


def log_records(data):
    """LevelDB log records, reassembled from 32 KiB blocks (FULL, FIRST, MIDDLE, LAST)."""
    pos, buf = 0, b''
    while pos + 7 <= len(data):
        left = 32768 - pos % 32768
        if left < 7:
            pos += left
            continue
        length, kind = struct.unpack_from('<HB', data, pos + 4)
        if length == 0 and kind == 0:
            pos += left
            continue
        payload = data[pos + 7:pos + 7 + length]
        pos += 7 + length
        if kind == 1:
            yield payload
        elif kind == 2:
            buf = payload
        elif kind == 3:
            buf += payload
        elif kind == 4:
            yield buf + payload
            buf = b''


def varint(b, i):
    shift = value = 0
    while True:
        c = b[i]
        i += 1
        value |= (c & 0x7f) << shift
        if c < 0x80:
            return value, i
        shift += 7


def batch_entries(record):
    """(key, value) puts and (key, None) deletes of one LevelDB write batch, in order."""
    i = 12
    for _ in range(struct.unpack_from('<I', record, 8)[0]):
        tag = record[i]
        n, i = varint(record, i + 1)
        key = record[i:i + n]
        i += n
        if tag == 1:
            n, i = varint(record, i)
            yield key, record[i:i + n]
            i += n
        else:
            yield key, None


class NBT:
    """Little-endian NBT, as Bedrock stores block palettes."""
    FIXED = {1: 'b', 2: 'h', 3: 'i', 4: 'q', 5: 'f', 6: 'd'}

    def __init__(self, data, i):
        self.data, self.i = data, i

    def take(self, fmt):
        value = struct.unpack_from('<' + fmt, self.data, self.i)[0]
        self.i += struct.calcsize('<' + fmt)
        return value

    def string(self):
        n = self.take('H')
        self.i += n
        return self.data[self.i - n:self.i].decode('utf-8', 'replace')

    def payload(self, tag):
        if tag in self.FIXED:
            return self.take(self.FIXED[tag])
        if tag == 7:
            n = self.take('i')
            self.i += n
            return self.data[self.i - n:self.i]
        if tag == 8:
            return self.string()
        if tag == 9:
            inner, n = self.take('B'), self.take('i')
            return [self.payload(inner) for _ in range(n)]
        if tag == 10:
            out = {}
            while (inner := self.take('B')) != 0:
                name = self.string()
                out[name] = self.payload(inner)
            return out
        if tag in (11, 12):
            n = self.take('i')
            return [self.take('i' if tag == 11 else 'q') for _ in range(n)]
        raise ValueError(f'unknown NBT tag {tag}')

    def root(self):
        tag = self.take('B')
        self.string()
        return self.payload(tag)


def subchunk_blocks(value):
    """(index, name) of every non-air block in the block layer of a v8/v9 sub-chunk.
    index = x << 8 | z << 4 | y within the sub-chunk."""
    if value[0] not in (8, 9):
        raise ValueError(f'sub-chunk version {value[0]}')
    i = 3 if value[0] == 9 else 2
    header, i = value[i], i + 1
    bits = header >> 1
    if header & 1:
        raise ValueError('runtime palette on disk')
    if bits:
        per_word = 32 // bits
        words = -(-4096 // per_word)
        packed = struct.unpack_from(f'<{words}I', value, i)
        i += 4 * words
    count = struct.unpack_from('<i', value, i)[0]
    reader = NBT(value, i + 4)
    palette = [reader.root()['name'] for _ in range(count)]
    if not bits:
        if palette[0] != 'minecraft:air':
            yield from ((idx, palette[0]) for idx in range(4096))
        return
    mask = (1 << bits) - 1
    for idx in range(4096):
        word, slot = divmod(idx, per_word)
        name = palette[(packed[word] >> (slot * bits)) & mask]
        if name != 'minecraft:air':
            yield idx, name


def saved_chunks(db):
    if list(db.glob('*.ldb')) or list(db.glob('*.sst')):
        raise SystemExit('the database has table files; this reader handles only the write-ahead log')
    store = {}
    for path in sorted(db.glob('*.log')):
        for record in log_records(path.read_bytes()):
            for key, value in batch_entries(record):
                store[key] = value
    chunks = defaultdict(dict)
    for key, value in store.items():
        if value is not None and len(key) == 10 and key[8] == SUBCHUNK:
            x, z = struct.unpack_from('<ii', key)
            chunks[(x, z)][struct.unpack_from('b', key, 9)[0]] = value
    return chunks


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--world', type=Path)
    args = ap.parse_args()
    cases = json.loads(CASES.read_text())
    results = json.loads(RESULTS.read_text())
    world = args.world or Path(results['report']).parent / 'worlds/check'
    rules = cases['presence']
    wood = re.compile(rules['shipwreck']['regex'])
    roles = {}
    for s in cases['seeds'][0]['sites']:
        for c in s['probe_chunks']:
            roles.setdefault(tuple(c), []).append(f"{s['id']} {s['structure']} {s['role']} probe chunk")
        if s.get('ice_witness_chunk'):
            roles.setdefault(tuple(s['ice_witness_chunk']), []).append(f"{s['id']} Ice Caves read chunk")

    def kind(name):
        if any(t in name for t in rules['monument']['contains']) or name in rules['monument']['ids']:
            return 'monument'
        if wood.match(name) or name in rules['shipwreck']['ids']:
            return 'wood'
        if name in rules['mineshaft_flags']:
            return 'mineshaft_flag'
        if OTHER_BUILT.search(name) and not name.endswith('_ore'):
            return 'other_built'
        return None

    out = []
    for (cx, cz), subs in sorted(saved_chunks(world / 'db').items()):
        found, where = Counter(), defaultdict(list)
        for sy, value in subs.items():
            for idx, name in subchunk_blocks(value):
                k = kind(name)
                if k:
                    found[name] += 1
                    where[k].append((cx * 16 + (idx >> 8), sy * 16 + (idx & 15), cz * 16 + ((idx >> 4) & 15)))
        extents = {k: dict(x=[min(p[0] for p in v), max(p[0] for p in v)], y=[min(p[1] for p in v), max(p[1] for p in v)],
                           z=[min(p[2] for p in v), max(p[2] for p in v)], blocks=len(v)) for k, v in where.items()}
        out.append(dict(chunk=[cx, cz], roles=roles.get((cx, cz), []), subchunks=[min(subs), max(subs)],
                        structure_blocks=dict(found.most_common()), extents=extents))
    doc = dict(note='Post-hoc: not pre-registered. Every block of each chunk the physical-check world saved, read '
                    'offline from its LevelDB write-ahead log after the run.',
               world=str(world), cases_sha256=results['cases_sha256'], chunks=out)
    OUT.write_text(json.dumps(doc, indent=1) + '\n')
    for c in out:
        print(c['chunk'], '; '.join(c['roles']) or '(neighbour)', c['extents'] or 'no structure blocks')


if __name__ == '__main__':
    main()
