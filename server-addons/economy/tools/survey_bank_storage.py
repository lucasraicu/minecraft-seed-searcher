#!/usr/bin/env python3
"""Offline, deterministic candidate survey. Never edits world or source structure."""
from pathlib import Path
from collections import deque, Counter
import json, random, hashlib, sys
sys.path.insert(0, str(Path(__file__).resolve().parent / "packaging"))
from nbt_codec import NBTReader
from layout_overlay import SELECTED_18_STALLS

BASE=Path(__file__).resolve().parents[1]
def survey():
    data=(BASE/'generated/bank.mcstructure').read_bytes()
    root=NBTReader(data).parse_root()[1]
    def g(c,k):return c[k][1]
    st=g(root,'structure'); names=[g(e,'name') for e in g(g(g(st,'palette'),'default'),'block_palette')[1]]
    indices=g(st,'block_indices')[1][0]
    def at(x,y,z):
        if not(0<=x<33 and 0<=y<32 and 0<=z<37):return 'outside'
        return names[indices[x*32*37+y*37+z]]
    full={'minecraft:quartz_block','minecraft:chiseled_quartz_block','minecraft:quartz_pillar','minecraft:iron_block'}
    nodes={(x,y,z) for x in range(33) for y in range(1,30) for z in range(37) if at(x,y,z)==at(x,y+1,z)=='minecraft:air' and at(x,y-1,z) in full}
    def neighbours(p):
        x,y,z=p
        return [(x+dx,y,z+dz) for dx,dz in [(1,0),(-1,0),(0,1),(0,-1)]]
    def connected(ns):
        todo=set(ns);comps=[]
        while todo:
            start=min(todo);todo.remove(start);comp={start};q=deque([start])
            while q:
                for n in neighbours(q.popleft()):
                    if n in todo:todo.remove(n);comp.add(n);q.append(n)
            comps.append(comp)
        return comps
    # Only actual supported internal upper floors, not exterior roofs.
    floors={y:{p for p in nodes if p[1]==y and 2<=p[0]<=31 and 2<=p[2]<=26} for y in [13,20]}
    best=[]
    for seed in range(16):
        rng=random.Random(seed);chosen=[];reserved=set();occupied=set()
        for y in [13,20]:
            for component in sorted(connected(floors[y]),key=lambda c:-len(c)):
                if len(component)<6:continue
                remain=set(component); candidates=[]
                for a in sorted(component):
                    for d,front,facing in [((1,0,0),(0,0,-1),2),((0,0,1),(1,0,0),5)]:
                        b=tuple(a[i]+d[i] for i in range(3))
                        fronts=[tuple(p[i]+front[i] for i in range(3)) for p in [a,b]]
                        if b in component and all(p in component for p in fronts):candidates.append((a,b,fronts,facing))
                rng.shuffle(candidates)
                candidates.sort(key=lambda c:sum(n in component for p in c[:2] for n in neighbours(p)))
                for a,b,fronts,facing in candidates:
                    pair={a,b}
                    if not pair<=remain or pair&reserved or not set(fronts)<=remain:continue
                    if any(n in occupied for p in pair for n in neighbours(p)):continue
                    after=remain-pair
                    if len(connected(after))!=1:continue
                    chosen.append({'a':list(a),'b':list(b),'facing':facing,'approach':list(fronts[0])})
                    remain=after;occupied|=pair;reserved.update(fronts)
        if len(chosen)>len(best):best=chosen
    result={'sourceSha256':hashlib.sha256(data).hexdigest(),'foundPairs':len(best),'floorCandidates':{str(y):len(ns) for y,ns in floors.items()},'pairs':best,'limitations':['Offline geometry only; mobile path and visibility review pending.']}
    print(json.dumps(result,indent=2))
if __name__=='__main__':survey()
