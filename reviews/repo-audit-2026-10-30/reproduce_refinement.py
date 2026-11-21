"""One qualifying coarse center must still receive the advertised local 8-block search."""
from pathlib import Path
import json,sys
ROOT=Path(__file__).resolve().parents[2]
sys.path[:0]=[str(ROOT/'src'),str(ROOT/'tests')]
from test_native_refinement_parity import make_case,native_rank
from seed_search.realm.native_batch import NAMES

p,inp,owned,inventory,palette,variants=make_case(witness=True)
arrays=[]
def points(target,values):
    data=p.ffi.new('int[]',[v for point in values for v in point]);arrays.append(data)
    target.n=len(values);target.xz=data
for k,name in enumerate(NAMES):
    n=p.cfg['structures']['hard_floors'].get(name,0)
    if name=='ancient_city': values=[(-1016,-1016),(1023,1023)]
    else: values=[(i*8,0) for i in range(n)]
    points(inp.macro[k].viable,values)
points(inp.strong,[(0,0)])
for k in range(5): points(inp.optional[k].viable,[(1024,0)] if k==0 else [])
results={}
for step in (0,8,16):
    out=p.ffi.new('NBRefinementResult *')
    rc=p.lib.nb_dynamic_v3_refine_center(inp,step,1,out)
    results[str(step)]={'rc':rc,'found':bool(out.found),'rank':native_rank(out),'coarse_points':out.coarse_points,'fine_points':out.fine_points}
print(json.dumps(results,indent=2))
assert results['0']['found'] and results['8']['found']
assert results['0']['fine_points']==0
assert results['8']['rank']<results['0']['rank']
