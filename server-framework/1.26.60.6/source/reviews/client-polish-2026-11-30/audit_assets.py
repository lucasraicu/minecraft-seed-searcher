"""Read the release inputs. Optional --vanilla-cache downloads Mojang sample indices to scratch."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
RELEASE = HERE.parent / 'competitive-survival-2026-10-28'
BASE = HERE.parents[2]
TAG = 'v1.26.60.5'
args = argparse.ArgumentParser()
args.add_argument('--vanilla-cache', type=Path, required=True)
cache = args.parse_args().vanilla_cache
cache.mkdir(exist_ok=True, parents=True)

def download(url, dest):
    if not dest.exists():
        with urlopen(url, timeout=45) as response:
            data = response.read()
        dest.write_bytes(data)
    return dest

def load_json(path):
    text = path.read_text(encoding='utf-8-sig').strip().strip('\x00')
    # Bedrock permits comments and trailing commas. Preserve escaped strings.
    text = re.sub(r'"(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/',
                  lambda m: m[0] if m[0][0]=='"' else '',text)
    return json.loads(re.sub(r',\s*([}\]])',r'\1',text))

def lang(path):
    return {k.strip():v.partition('##')[0].strip() for s in path.read_text(encoding='utf-8-sig').splitlines()
            if '=' in s and not s.startswith('#') for k,v in [s.split('=',1)]}

tree = json.loads(download(f'https://api.github.com/repos/Mojang/bedrock-samples/git/trees/{TAG}?recursive=1',cache/'tree.json').read_text())
assert not tree['truncated']
vanilla = {r['path'].removeprefix('resource_pack/') for r in tree['tree'] if r['path'].startswith('resource_pack/')}
inputs = sorted(p for p in vanilla if p.startswith('texts/') and p.endswith('.lang') or p in ('textures/item_texture.json','textures/terrain_texture.json'))
def fetch(p):
    return download(f'https://raw.githubusercontent.com/Mojang/bedrock-samples/{TAG}/resource_pack/{p}',cache/Path(p).name)
with ThreadPoolExecutor(max_workers=6) as pool:
    list(pool.map(fetch,inputs))
vanilla_lang = {Path(p).stem:lang(cache/Path(p).name) for p in inputs if p.endswith('.lang')}
definitions = defaultdict(list)
assets = set()
references = []
langrefs = []
aliases = []
atlas = set()
for name in ('item_texture','terrain_texture'):
    atlas.update((name,k) for k in load_json(cache/(name+'.json'))['texture_data'])
report = {'packs':{},'parseIssues':[],'ui':{},'missingPaths':[],'dynamicPaths':[],'missingAtlas':[],
          'missingKeys':[],'localeGaps':{},'overrides':[],'commandHUD':[]}
paths = set()
lang_tables = {}
rows = json.loads((RELEASE/'RELEASE_STACK.json').read_text())['packs']
def scan(obj,loc):
    if isinstance(obj,dict):
        for key,v in obj.items():
            if key=='translate' and isinstance(v,str):
                langrefs.append((loc,v))
            if key=='minecraft:icon':
                value = v.get('texture',v.get('textures',{})) if isinstance(v,dict) else v
                if isinstance(value,dict): value=value.get('default')
                if isinstance(value,str): aliases.append((loc,'item_texture',value))
            if key=='minecraft:material_instances' and isinstance(v,dict):
                for val in v.values():
                    if isinstance(val,dict) and isinstance(val.get('texture'),str): aliases.append((loc,'terrain_texture',val['texture']))
            if key=='minecraft:display_name':
                val=v.get('value') if isinstance(v,dict) else v
                if isinstance(val,str) and re.fullmatch(r'[\w:-]+(?:\.[\w:-]+)+',val): langrefs.append((loc,val))
            scan(v,loc)
    elif isinstance(obj,list):
        for val in obj: scan(val,loc)
    elif isinstance(obj,str) and obj.startswith('textures/'):
        references.append((loc,obj))

for row in rows:
    pack=row['uuid'][:8]
    folder=BASE/row['folder']
    rp=row['category']=='resource_packs'
    info=report['packs'][pack]={'category':row['category'],'types':{},'locales':[]}
    for name,digest in sorted(row['hashes'].items()):
        f=folder/name
        assert hashlib.sha256(f.read_bytes()).hexdigest()==digest,(pack,name)
        loc=pack+'/'+name
        if rp: paths.add(name)
        if rp and name.startswith('textures/') and f.suffix.lower() in ('.png','.tga','.jpg'):
            k=str(Path(name).with_suffix(''));assets.add(k);definitions['texture',k].append(pack)
        if f.suffix=='.lang' and name.startswith('texts/') and rp:
            table=lang(f);lang_tables[pack,f.stem]=table;info['locales'].append(f.stem)
            for k in table: definitions['lang '+f.stem,k].append(pack)
        if name.startswith('structures/') and f.suffix=='.mcstructure': info['types'].setdefault('structures',[]).append(name)
        if f.suffix in ('.mcfunction','.js'):
            source=f.read_text(encoding='utf-8-sig')
            for m in re.finditer(r'''["'`](textures/[^"'`\r\n]+)["'`]''',source):
                references.append((loc,m[1]))
            for m in re.finditer(r'''\btranslate["']?\s*:\s*["']([^"']+)''',source):
                langrefs.append((loc,m[1]))
            if pack=='b8e4f9c2':
                for key in re.findall(r'''["']((?:ba|advancements|achievement)\.[\w.:-]+)["']''',source):
                    langrefs.append((loc,key))
            for m in re.finditer(r'\b(?:title|titleraw)\s+@\w[^\n;]{0,120}?\s+(?:title|subtitle|actionbar|clear|reset)\b',source):
                report['commandHUD'].append([loc,source.count('\n',0,m.start())+1,m[0]])
        if f.suffix not in ('.ui','.json'): continue
        try: obj=load_json(f)
        except (ValueError,UnicodeError) as exc:
            report['parseIssues'].append([loc,str(exc)]);continue
        if not isinstance(obj,dict):continue
        scan(obj,loc)
        if name=='manifest.json' and rp:
            for v in (obj['header']['name'],obj['header'].get('description','')):
                if re.fullmatch(r'pack\.[\w.]+',v):langrefs.append((loc,v))
        if name.startswith('textures/') and f.stem in ('terrain_texture','item_texture'):
            for k in obj.get('texture_data',{}):
                atlas.add((f.stem,k));definitions[f.stem,k].append(pack)
        if name.startswith(('items/','blocks/','entities/','entity/')):
            for key,entry in obj.items():
                if not isinstance(entry,dict):continue
                ident=entry.get('description',{}).get('identifier')
                if ident:
                    info['types'].setdefault(key,[]).append(ident)
                    definitions[row['category']+' '+key,ident].append(pack)
                    if key in ('minecraft:item','minecraft:block') and 'minecraft:display_name' not in entry.get('components',{}):
                        prefix='item.' if key=='minecraft:item' else 'tile.'
                        langrefs.append((loc,prefix+ident+('.name' if prefix=='tile.' else '')))
        if name.startswith('uibt/') or name.startswith('ui/'):
            for key in re.findall(r'["\x27]((?:bt\.bg|ba)\.[\w.-]+)["\x27]',f.read_text(encoding='utf-8-sig')):
                langrefs.append((loc,key))
        if name in ('ui/server_form.json','ui/hud_screen.json','ui/_ui_defs.json'):
            report['ui'][loc]=obj.get('ui_defs') or [k for k in obj if k!='namespace']
for pack,info in report['packs'].items():
    en=lang_tables.get((pack,'en_US'),{})
    for locale in info['locales']:
        gap=sorted(en.keys()-lang_tables[pack,locale].keys())
        if gap: report['localeGaps'][pack+'/'+locale]=gap
all_en=set().union(*(table.keys() for (p,l),table in lang_tables.items() if l=='en_US'),vanilla_lang['en_US'])
for loc,key in sorted(set(langrefs)):
    if not key.endswith('.') and key not in all_en and key+'.name' not in all_en:
        report['missingKeys'].append([loc,key])
# Expand the selector matrix actually offered by the World Border DDUI.
border = next(row for row in rows if row['uuid'].startswith('3e821d0f'))
constants=(BASE/border['folder']/'scripts/constants.js').read_text()
def options(table):
    expr=re.search(r'export const '+table+r' = \{\s*OPTIONS: \[([^\]]+)\]',constants)
    return re.findall(r"'([^']+)'",expr[1])
for style in options('PARTICLE_STYLES'):
    for color in options('BORDER_COLORS'):
        references.append(('3e821d0f/scripts/constants.js',f'textures/ui/worldborder/preview/{style}_{color}.png'))
for loc,p in sorted(set(references)):
    if any(c in p for c in '$+{}') or p.endswith('/'):
        report['dynamicPaths'].append([loc,p]);continue
    if p not in paths and p not in vanilla and p not in assets and not any(p+ext in vanilla for ext in ('.png','.tga','.jpg')):
        report['missingPaths'].append([loc,p])
for loc,name,key in sorted(set(aliases)):
    if (name,key) not in atlas: report['missingAtlas'].append([loc,name,key])
for (kind,key),owners in sorted(definitions.items()):
    if len(set(owners))>1:report['overrides'].append({'kind':kind,'key':key,'owners':owners,'firstListed':owners[0]})
(HERE/'assets.json').write_text(json.dumps(report,indent=1,ensure_ascii=False)+'\n')
