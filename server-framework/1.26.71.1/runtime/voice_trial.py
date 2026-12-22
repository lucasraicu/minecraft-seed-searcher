"""Standalone comparison, never a source of base pack files."""
from zipfile import ZipFile
from pathlib import Path
import json,os,shutil,sys
from stage import stage,DEFAULT_WORLD
from probe import BASE,R,digest,dump
def variant(label,archive):
    assert digest(archive)=='b68bbe2abb6373fba6f6948ca3ab16989c5b80bec6e18e37156b0f989e741f92'
    stage(BASE/'packages/base',label,'fresh')
    root=R/'tests'/label
    report={}
    with ZipFile(archive) as z:
        for category,uid in [('behavior_packs','3960504b'),('resource_packs','73f2c582')]:
            kind='script' if category=='behavior_packs' else 'resources'
            file=root/'worlds'/DEFAULT_WORLD/('world_'+category+'.json')
            rows=json.loads(file.read_text())
            row=next(r for r in rows if r['pack_id'].startswith(uid))
            old=root/category/('pack_'+row['pack_id'])
            old_manifest=json.loads((old/'manifest.json').read_text())
            manifests=[(p,json.loads(z.read(p))) for p in z.namelist() if p.endswith('/manifest.json')]
            name,m=next((p,m) for p,m in manifests if m['modules'][0]['type']==kind)
            assert m['header']['version']==[2,2,7]
            row.update(pack_id=m['header']['uuid'],version=m['header']['version'])
            dump(file,rows)
            folder=root/category/('pack_'+row['pack_id'])
            prefix=name[:-len('manifest.json')]
            for p in z.namelist():
                if p.startswith(prefix) and not p.endswith('/'):
                    dest=folder/p[len(prefix):]
                    assert dest.resolve().is_relative_to(folder.resolve())
                    dest.parent.mkdir(parents=True,exist_ok=True)
                    dest.write_bytes(z.read(p))
            report[kind]=dict(old=old_manifest['header']['uuid'],new=row['pack_id'])
            if kind=='script':
                config=root/'config'
                mod=m['modules'][0]
                (config/old_manifest['modules'][0]['uuid']).rename(config/mod['uuid'])
                assert '@minecraft/server-net' in json.loads((config/mod['uuid']/'permissions.json').read_text())['allowed_modules']
                for desc,path in [('custom',old),('vendor',folder)]:
                    code=(path/'scripts/logic.js').read_text()
                    report[desc]={s:code.count(s) for s in ['voicePlayers','ignoreSurveySpawn','ignoreSurveyLeave','economy:voice_linked','sendScriptEvent','@minecraft/server-net']}
                report['paired']=m['dependencies'][0]['uuid']
            else:assert report['paired']==row['pack_id']
            shutil.rmtree(old)
    dump(BASE/'verification'/'voice-comparison.json',report)
if __name__=='__main__':variant(sys.argv[1],Path(sys.argv[2]))
