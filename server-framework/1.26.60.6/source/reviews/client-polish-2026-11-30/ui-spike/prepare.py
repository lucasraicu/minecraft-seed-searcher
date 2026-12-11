"""Stage the UI spike in a NEW directory only. No BDS, Docker, world, or live pack edits."""
import argparse
import json
from pathlib import Path
import shutil

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[2]
VERSION = SOURCE.parent
MARKER = '§r§2§a§5§r'

def read(path):
    return json.loads(path.read_text())

def validate():
    overlay = HERE/'overlay/ui'
    router = read(overlay/'server_form.json')
    namespace = read(overlay/'town_spike.json')
    assert set(router) == {'namespace', 'main_screen_content/server_form_factory'}
    assert set(router['main_screen_content/server_form_factory']['control_ids']) == {'long_form','custom_form'}
    assert read(overlay/'_ui_defs.json') == {'ui_defs':['ui/town_spike.json']}
    assert sorted(p.name for p in overlay.iterdir()) == ['_ui_defs.json','server_form.json','town_spike.json']
    assert MARKER in (HERE/'probe_bp/scripts/main.js').read_text()
    selected=VERSION/'packages/selected/resource_packs'
    ba=read(next(selected.glob('pack_c7d8*/ui/server_form.json')))
    voice=read(next(selected.glob('pack_73f2*/ui/server_form.json')))
    assert 'ba_server_form_factory' in str(ba['main_screen_content']) and 'CUSTOMUI:BA' in str(ba['ba_long_form'])
    for kind, fallback in [('action','long_form'),('modal','custom_form')]:
        assert router['main_screen_content/server_form_factory']['control_ids'][fallback]=='@town_spike.'+kind+'_router'
        original,marked=namespace[kind+'_router']['controls'][:2]
        assert 'existing@server_form.'+fallback in original and fallback in voice
        views=next(iter(original.values()))['bindings']
        assert MARKER in views[1]['source_property_name']
        assert ('CUSTOMUI:BA' in views[1]['source_property_name'])==(kind=='action')
        entry=next(iter(marked.values()))
        assert MARKER in entry['bindings'][1]['source_property_name']
        assert entry['$child_control']=='server_form.'+fallback+'_panel'
    assert MARKER in str(namespace['title'])
    market=namespace['action_router']['controls'][2]['market@common_dialogs.main_panel_no_buttons']
    assert market['$child_control']=='town_spike.market_panel'
    grid=namespace['market_panel']['controls'][2]['cards']
    assert grid['grid_dimensions']==[3,3] and grid['collection_name']=='form_buttons'
    button=namespace['market_card']['controls'][0]['button@common_buttons.underline_button']
    assert button['$pressed_button_name']=='button.form_button_click'
    assert '§r§2§6§a§r' in str(market) and '§r§2§6§a§r' in str(namespace['action_router']['controls'][0])
    return True

def stage(dest):
    validate()
    dest.mkdir(parents=False,exist_ok=False)
    # The RP keeps the Economy identity for a disposable clone of the 18-pack stack.
    shutil.copytree(SOURCE/'server-addons/economy/economy_rp',dest/'economy_rp')
    shutil.copytree(HERE/'overlay',dest/'economy_rp',dirs_exist_ok=True)
    shutil.copytree(HERE/'probe_bp',dest/'probe_bp')
    print(dest)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('output',nargs='?',type=Path)
    args=parser.parse_args()
    if args.output:stage(args.output)
    else:validate();print('Static routing, fallback and pinned vendor pack definitions checked.')
