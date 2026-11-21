from pathlib import Path
import json,hashlib,collections,re
OUT=Path(__file__).resolve().parent
REPO=OUT.parents[1]
STAGE=Path('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/fullstack-delivery')
def parse(p):return json.JSONDecoder().raw_decode(p.read_text().lstrip('\ufeff \n\r\t'))[0]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
lock=parse(REPO/'server-addons/economy/config/compatibility-lock.json')
archives=[]
for a in lock['archives']:
 p=Path('/Users/lucasraicu/Downloads/server-packs')/a['file'];archives.append({'file':a['file'],'sha256':sha(p),'matches_lock':sha(p)==a['sha256'],'headers':[{'name':m['header']['name'],'uuid':m['header']['uuid'],'version':m['header']['version'],'min_engine_version':m['header'].get('min_engine_version'),'dependencies':m.get('dependencies',[])} for m in a['manifests']]})
paths=collections.defaultdict(list);ids=collections.defaultdict(list);ui=[];packs=[]
for kind in ('behavior_packs','resource_packs'):
 for m in sorted((STAGE/kind).glob('*/manifest.json')):
  if m.parent.name=='economy_probe':continue
  j=parse(m);name=j['header']['name'];packs.append({'kind':kind,'name':name,'uuid':j['header']['uuid'],'root':str(m.parent),'dependencies':j.get('dependencies',[])})
  for p in m.parent.rglob('*'):
   if not p.is_file():continue
   rel=str(p.relative_to(m.parent));
   if rel not in ('manifest.json','pack_icon.png') and not rel.startswith('texts/'):paths[kind+'/'+rel].append({'pack':name,'sha256':sha(p)})
   if rel.startswith('ui/') and p.suffix=='.json':ui.append({'pack':name,'path':str(p),'bytes':p.stat().st_size})
   if p.suffix=='.json' and rel.startswith(('entities/','items/','blocks/','recipes/')):
    try:
     obj=parse(p)
     for key,val in obj.items():
      if isinstance(val,dict):
       ident=val.get('description',{}).get('identifier')
       if ident:ids[kind+':'+ident].append({'pack':name,'path':rel,'sha256':sha(p)})
    except (ValueError,UnicodeError):pass
inventory={'target':lock['target'],'archives':archives,'staged_packs':packs,'overlapping_paths':{k:v for k,v in paths.items() if len(v)>1},'duplicate_identifiers':{k:v for k,v in ids.items() if len(v)>1},'resource_ui_files':ui,'note':'Staging is exact last BDS delivery test, with only LandClaim two dependency fields retargeted; not live installation. Path overlaps are candidates, not automatically conflicts; atlas/UI definitions can merge.'}
(OUT/'INVENTORY.json').write_text(json.dumps(inventory,indent=2)+'\n')
def excerpt(p,patterns,budget):
 lines=p.read_text(errors='replace').splitlines();take=set()
 for i,line in enumerate(lines):
  if any(re.search(pat,line,re.I) for pat in patterns):take.update(range(max(0,i-2),min(len(lines),i+4)))
 out='\nFILE '+str(p)+'\n';used=0
 for i in sorted(take):
  row=f'{i+1}: {lines[i]}\n'
  if used+len(row.encode())>budget:break
  out+=row;used+=len(row.encode())
 return out
vendor='Read-only source excerpts; missing excerpts do not establish absence. Original downloads untouched.\n'
land=STAGE/'behavior_packs/pack_3a50d43c-7306-4b15-8e24-7f925e365105/scripts'
for p in [land/'config.js',STAGE/'behavior_packs/pack_0db99973-12b3-4c67-abbb-90e4726e73e1/scripts/grave.js']:
 vendor+='\nFILE '+str(p)+'\n'+p.read_text()
vendor+=excerpt(land/'ui-main.js',['teleport','dimension','overworld','nether'],3300)
vendor+=excerpt(STAGE/'behavior_packs/pack_f3a8c21e-9b4d-4e7f-a1c6-8d2e5f704931/scripts/config.js',['damage','spawn','target','light','dimension','door','cooldown','night','break'],3300)
(OUT/'VENDOR_SOURCE.txt').write_text(vendor)
compact={'target':inventory['target'],'archives':archives,'overlapping_paths':inventory['overlapping_paths'],'duplicate_identifiers':inventory['duplicate_identifiers'],'ui_files':ui}
compat=json.dumps(compact,separators=(',',':'))+'\n'+excerpt(REPO/'SERVER_SETUP_GUIDE.md',['allowed_modules','server-net','beforeEvents','permissions','keepInventory','claim','Teleport','Stalker','sleep','1.26','26.52','experimental','beta','Voice','Grave','Brewing','overworld','Nether','Signature'],11500)
compat+=excerpt(STAGE/'behavior_packs/pack_58491bdc-4370-4c04-b34e-a363969b885f/scripts/logic.js',['server-net','http.request','verify','API_URL','backend','wss:','https:'],3000)
(OUT/'COMPATIBILITY_SOURCE.txt').write_text(compat)
for p in OUT.glob('*_SOURCE.txt'):print(p.name,p.stat().st_size)
print('all9 locked originals match:',all(a['matches_lock'] for a in archives),'overlapping paths',len(inventory['overlapping_paths']),'duplicate identifiers',len(inventory['duplicate_identifiers']))
