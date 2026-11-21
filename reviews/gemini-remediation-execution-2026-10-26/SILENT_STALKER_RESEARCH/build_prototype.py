"""Approved TEST-only player-definition generator. Never writes shipped packs."""
from pathlib import Path
import argparse
import copy
import hashlib
import json
import io
import uuid
import zipfile
BASE=Path(__file__).resolve().parent
PIN='91d833706b33477293053921af7604c29c687b33e7064130342b37e3b6614434'
GROUP='qualification:silent_movement'
NORMAL='qualification:normal_movement'
ON='qualification:silent_movement_on'
OFF='qualification:silent_movement_off'
def test_pack(source):
    player=generate(source)
    header=str(uuid.uuid5(uuid.NAMESPACE_URL,'minecraft-seed-searcher/silent-movement-research/header'))
    module=str(uuid.uuid5(uuid.NAMESPACE_URL,'minecraft-seed-searcher/silent-movement-research/data'))
    manifest={'format_version':2,'header':{'name':'TEST ONLY - Silent Movement Prototype','description':'Unqualified experiment; disabled by default. Disposable worlds only. Not the economy release.',
        'uuid':header,'version':[0,0,1],'min_engine_version':[1,26,50]},'modules':[{'type':'data','uuid':module,'version':[0,0,1]}]}
    output=io.BytesIO()
    with zipfile.ZipFile(output,'w',compression=zipfile.ZIP_DEFLATED) as archive:
        for name,data in [('manifest.json',manifest),('entities/player.json',player)]:
            info=zipfile.ZipInfo(name,date_time=(2026,10,27,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED
            archive.writestr(info,(json.dumps(data,indent=2)+'\n').encode())
    return output.getvalue()
def generate(source):
    result=copy.deepcopy(source)
    entity=result.get('minecraft:entity',{})
    if entity.get('description',{}).get('identifier')!='minecraft:player':raise ValueError('Expected pinned vanilla player definition')
    groups=entity.setdefault('component_groups',{});events=entity.setdefault('events',{})
    if GROUP in groups or NORMAL in groups or ON in events or OFF in events:raise ValueError('Prototype namespace conflict')
    groups[GROUP]={
        'minecraft:game_event_movement_tracking':{'emit_move':False,'emit_swim':False,'emit_flap':False},
        'minecraft:movement_sound_distance_offset':{'value':1000000},
    }
    defaults=entity.get('components',{})
    groups[NORMAL]={
        'minecraft:game_event_movement_tracking':copy.deepcopy(defaults.get('minecraft:game_event_movement_tracking',{'emit_move':True,'emit_swim':True,'emit_flap':False})),
        'minecraft:movement_sound_distance_offset':copy.deepcopy(defaults.get('minecraft:movement_sound_distance_offset',{'value':1})),
    }
    events[ON]={'sequence':[{'remove':{'component_groups':[NORMAL]}},{'add':{'component_groups':[GROUP]}}]}
    events[OFF]={'sequence':[{'remove':{'component_groups':[GROUP]}},{'add':{'component_groups':[NORMAL]}}]}
    # Independent round-trip: removing additions must recover all original fields.
    original=copy.deepcopy(result);body=original['minecraft:entity'];del body['component_groups'][GROUP];del body['component_groups'][NORMAL];del body['events'][ON];del body['events'][OFF]
    if original!=source:raise ValueError('Prototype changed vanilla player behavior outside its additions')
    return result

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path,default=BASE/'generated/player.json');args=parser.parse_args()
    output=args.output.resolve()
    if not output.is_relative_to(BASE) or output==BASE/'mojang-player-v1.26.50.4.json':raise ValueError('Prototype output must stay in this research directory and preserve source')
    raw=(BASE/'mojang-player-v1.26.50.4.json').read_bytes()
    if hashlib.sha256(raw).hexdigest()!=PIN:raise ValueError('Mojang research source hash changed')
    result=generate(json.loads(raw));output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(result,indent=2)+'\n')
    metadata={'status':'TEST_ONLY_UNQUALIFIED_NOT_SHIPPED','sourceSha256':PIN,'prototypeSha256':hashlib.sha256(output.read_bytes()).hexdigest(),
      'sourceTag':'v1.26.50.4','exactPinnedServerMatch':False,'nativeTested':False,'audioTested':False,
      'limitations':['Large movement sound offset may reduce frequency rather than eliminate footsteps','No broad sound_volume or vibration_damper','Native/player compatibility and two-client audio proof required before production review']}
    output.with_suffix('.manifest.json').write_text(json.dumps(metadata,indent=2)+'\n')
    package=output.parent/'Silent_Movement_TEST_ONLY.mcpack';package.write_bytes(test_pack(json.loads(raw)))
    package.with_suffix('.receipt.json').write_text(json.dumps({**metadata,'archiveSha256':hashlib.sha256(package.read_bytes()).hexdigest(),'installed':False,'defaultEnabled':False,'runtimeLicenseControllerIncluded':False},indent=2)+'\n')
    print('Generated TEST-only unqualified player prototype under research directory')
if __name__=='__main__':main()
