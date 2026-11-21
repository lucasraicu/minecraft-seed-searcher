"""Reproducible source-only bay survey. Does not touch any world or template."""
from pathlib import Path
import hashlib, json, random, sys, time

OUT=Path(__file__).resolve().parent
ECONOMY=OUT.parents[1]/'server-addons/economy'
sys.path.insert(0,str(ECONOMY/'tools/packaging'))
from nbt_codec import NBTReader
from bank_template import Structure,components,neighbours

def candidates(view,y):
    floor=view.floor(y);original=components(floor);result=[]
    # Adjacent pairs may form a compact four-high stack. All four lids must
    # open natively with a chest above; that is a separate native acceptance gate.
    for shape in ['stacked','two_by_two','straight']:
      for rotate in [False,True]:
       for x in range(2,31):
        for z in range(2,27):
         transform=lambda dx,dz:(x+dz,y,z+dx) if rotate else (x+dx,y,z+dz)
         units=[];approaches=set()
         for i in range(4):
          if shape=='stacked':
           dx=0;dz=0;front=1
          elif shape=='two_by_two':
           dx=(i%2)*3;dz=(i//2)*2;front=1 if i<2 else -1
          else:dx=i*3;dz=0;front=1
          a,b=transform(dx,dz),transform(dx+1,dz)
          if shape=='stacked':a=(a[0],y+i,a[2]);b=(b[0],y+i,b[2])
          approaches.update([transform(dx,dz+front),transform(dx+1,dz+front)])
          units.append({'a':dict(zip('xyz',a)),'b':dict(zip('xyz',b)),'facing':(5 if front==1 else 4) if rotate else (3 if front==1 else 2)})
         chest={tuple(u[h][k] for k in 'xyz') for u in units for h in ['a','b']}
         if shape=='stacked':
          if not approaches<=floor or not {p for p in chest if p[1]==y}<=floor:continue
          if not all(view.air(p) and view.air((p[0],p[1]+1,p[2])) for p in chest):continue
          if not all(view.air((p[0],p[1]+dy,p[2])) for p in approaches for dy in range(5)):continue
         elif not chest|approaches<=floor:continue
         if any(len(components(c-chest))!=1 for c in original):continue
         result.append({'shape':shape,'rotate':rotate,'origin':[x,y,z],'units':units,'chest':chest,'approaches':approaches})
    return result

def solve(rows,seconds=10):
    count=len(rows);adj=[0]*count
    for i,a in enumerate(rows):
      for j in range(i):
        b=rows[j]
        if a['chest']&b['chest'] or a['approaches']&b['chest'] or b['approaches']&a['chest']:continue
        if any(neighbours(p)&b['chest'] for p in a['chest']):continue
        adj[i]|=1<<j;adj[j]|=1<<i
    best=[];deadline=time.monotonic()+seconds;complete=True
    def expand(chosen,pool):
      nonlocal best,complete
      if time.monotonic()>deadline:complete=False;return
      order=[];bounds=[];remaining=pool;color=0
      while remaining:
       color+=1;available=remaining
       while available:
        bit=available&-available;v=bit.bit_length()-1
        order.append(v);bounds.append(color);remaining&=~bit;available&=~bit;available&=~adj[v]
      for index in range(len(order)-1,-1,-1):
       if len(chosen)+bounds[index]<=len(best):return
       v=order[index];next_pool=pool&adj[v]
       if next_pool:expand(chosen+[v],next_pool)
       elif len(chosen)+1>len(best):best=chosen+[v]
       pool&=~(1<<v)
       if not complete:return
    expand([], (1<<count)-1)
    return [rows[i] for i in best],complete

def select_twenty(view,rows):
    rng=random.Random(20261028);best=[]
    originals={y:components(view.floor(y)) for y in [13,20]}
    # We need twenty accessible bays, not maximum packing. Preserve the walking
    # graph after every addition, and prefer compact stacks on the first floor.
    for attempt in range(80):
      ordered=list(rows)
      if attempt: rng.shuffle(ordered)
      ordered.sort(key=lambda r:(r['shape']!='stacked',r['origin'][1]))
      chosen=[];occupied=set();fronts=set()
      for row in ordered:
       if row['chest']&occupied or row['chest']&fronts or row['approaches']&occupied:continue
       if any(neighbours(p)&occupied for p in row['chest']):continue
       next_occupied=occupied|row['chest'];y=row['origin'][1]
       if any(len(components(c-next_occupied))!=1 for c in originals[y]):continue
       chosen.append(row);occupied=next_occupied;fronts|=row['approaches']
       if len(chosen)==20:return chosen
      if len(chosen)>len(best):best=chosen
    return best

def main():
    path=ECONOMY/'generated/bank-empty.mcstructure';data=path.read_bytes()
    _,root=NBTReader(data,tolerant=False).parse_root(strict_eof=True);view=Structure(root)
    result={'templateSha256':hashlib.sha256(data).hexdigest(),'sourceOnly':True,'worldModified':False,'floors':[],
      'scope':'Three four-pair bay shapes, including four-high stacks, with existing bottom support, source clearance, pairing gaps, shared/front aisles and per-bay walking connectivity. Native stacked-lid acceptance is required. Not a proof over every possible bank layout.'}
    rows_by_floor={y:candidates(view,y) for y in [13,20]}
    all_bays=select_twenty(view,[r for rows in rows_by_floor.values() for r in rows])
    for y in [13,20]:
      rows=rows_by_floor[y];selected=[r for r in all_bays if r['origin'][1]==y]
      chests=set().union(*(r['chest'] for r in selected)) if selected else set()
      combined_connected=all(len(components(c-chests))==1 for c in components(view.floor(y)))
      result['floors'].append({'y':y,'supportedCells':len(view.floor(y)),'candidateBays':len(rows),'selectedBays':len(selected),
        'maximumForTheseShapesProven':False,'combinedWalkingConnectivity':combined_connected})
    layout=json.loads((ECONOMY/'config/bank-layout.json').read_text())
    for ordinal,row in enumerate(sorted(all_bays,key=lambda r:(r['origin'][1],r['origin'][2],r['origin'][0])),1):
      row['bayNumber']=ordinal;row['chest']=[list(p) for p in sorted(row['chest'])];row['approaches']=[list(p) for p in sorted(row['approaches'])]
      row['stallId']=layout['shulkers'][ordinal-1]['id']
      for index,unit in enumerate(row['units']):
        unit.update(unitId=f's{ordinal:02d}'+['A','B','C','J'][index],role=['market1','market2','market3','job'][index])
    result['bays']=all_bays;result['totalBays']=len(all_bays);result['totalPairs']=len(all_bays)*4
    result['readyForWorldSetup']=len(all_bays)>=20 and all(f['combinedWalkingConnectivity'] for f in result['floors'])
    result['nextAction']='Review a revised coordinate preview; do not expand/remodel occupied fixtures automatically' if not result['readyForWorldSetup'] else 'Bind all20stable stalls and validate against actual occupied world before writes'
    (OUT/'BANK_SOURCE_SURVEY.json').write_text(json.dumps(result,indent=2)+'\n')
    markdown=['# Numbered upstairs bay preview','',f'Template SHA256: `{result["templateSha256"]}`.',
      '', 'Source survey only: no world blocks or inventories were changed. Four-high double-chest stacks keep all four purposes together. Native pairing and lid-opening qualification, the actual occupied-world preflight, label clearance and operator confirmation remain required.',
      '', '| Bay | Stable stall | Shape | Bottom pair A → B | Upper pairs | Facing |', '| --- | --- | --- | --- | --- | --- |']
    for row in sorted(all_bays,key=lambda r:r['bayNumber']):
      unit=row['units'][0];point=lambda p:','.join(str(p[k]) for k in 'xyz')
      markdown.append(f'| {row["bayNumber"]:02d} | {row["stallId"]} | {row["shape"]} | {point(unit["a"])} → {point(unit["b"])} | '+', '.join(point(u['a']) for u in row['units'][1:])+f' | {unit["facing"]} |')
    markdown.extend(['', 'Coordinates are local offsets from the registered bank origin. Bottom to top: Market A, Market B, Market C, Special Requests. The same mapping supplies the 60-pair market registry and the 20-pair request registry. Names/ownership come from the ledger, never from labels.', '', f'Source fit: {len(all_bays)} bays / {len(all_bays)*4} pairs. All selected same-floor walking components remain connected. No expansion, furniture removal or roof storage is proposed.'])
    (OUT/'BANK_FLOOR_PLAN.md').write_text('\n'.join(markdown)+'\n')
    print(json.dumps({k:result[k] for k in ['templateSha256','floors','totalBays','totalPairs','readyForWorldSetup','nextAction']},indent=2))

if __name__=='__main__':main()
