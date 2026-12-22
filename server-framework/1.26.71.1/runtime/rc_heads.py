"""Data-only portrait pack. Keep stable identifiers when adding a consented skin."""
import json,re,struct,subprocess as sp
from pathlib import Path
from probe import BASE,dump
BP='40c1220b-26ac-4906-a0a2-be920d5339c5'
RP='8ba3ed25-c7b2-4a1e-89c6-23a716401a99'
V=[1,0,1]
def binding(account):
    a,b=2166136261,2654435769
    for c,d in zip(account,reversed(account)):
        a=((a^ord(c))*16777619)&0xffffffff
        b=((b^ord(d))*1540483477)&0xffffffff
    return f'ct:portrait_{a:08x}{b:08x}'

def validate(profiles,previous):
    if not profiles:raise ValueError('Missing registry')
    index={p['id']:p for p in profiles}
    if len(index)!=len(profiles) or len({binding(p['account']) for p in profiles})!=len(profiles):
        raise ValueError('Duplicate portrait or account binding')
    for old in previous:
        now=index.get(old['id'])
        if not now or now['account']!=old['account'] or (old.get('retired') and not now.get('retired')):
            raise ValueError('Keep retired portrait IDs, never delete or reassign')
    for p in profiles:
        if not re.fullmatch('[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}',p['account']):raise ValueError('Expected Economy account UUID')
        if p.get('retired'):
            if p.get('palette')!=['555555']*8:raise ValueError('Retired profile must use the neutral palette')
        elif 'palette' not in p and p.get('consentToRedistribute') is not True:
            raise ValueError('Explicit consent to distribute the skin is required')

def manifest(kind,uid,module,partner):
    return dict(format_version=2,header=dict(name='Central Town • Bounty portraits '+kind,description='Wear or display a bank-issued trophy',uuid=uid,version=V,min_engine_version=[1,26,71]),modules=[dict(type=kind,uuid=module,version=V)],dependencies=[dict(uuid=partner,version=V)])
def put(p,obj):
    p.parent.mkdir(exist_ok=True,parents=True);dump(p,obj)
def generate(out):
    bp=out/'behavior_packs'/('pack_'+BP);rp=out/'resource_packs'/('pack_'+RP)
    put(bp/'manifest.json',manifest('data',BP,'f7fc443e-9d70-4bdc-8ec5-b72fc5ab2fa7',RP))
    put(rp/'manifest.json',manifest('resources',RP,'afa84f0d-f886-454e-9464-692cc88b222f',BP))
    profiles=json.loads((BASE/'runtime/head_profiles.json').read_text())
    validate(profiles,json.loads((BASE/'runtime/portrait_history.json').read_text()))
    assert profiles and len(set(p['id'] for p in profiles))==len(set(p['name'].casefold() for p in profiles))==len(profiles)
    for profile in profiles:
        assert re.fullmatch(r'[a-z][a-z0-9_]{0,39}_head',profile['id']) and re.fullmatch('[A-Za-z0-9 _-]{1,32}',profile['name'])
        if 'palette' in profile:assert len(profile['palette'])==8 and all(re.fullmatch('[0-9a-fA-F]{6}',v) for v in profile['palette'])
    art=rp/'textures/portraits';art.mkdir(parents=True)
    sp.run(['node',BASE/'runtime/rc_art.mjs',art],check=True)
    terrain={};icons={};text=[];blocks={'format_version':[1,1,0]}
    for profile in profiles:
        key=profile['id'];uid='ct:'+key;tex='ct_'+key;path='textures/portraits/'+key
        if 'palette' not in profile:
            # Use an authorized classic skin and its matching icon verbatim, without any network lookup.
            for suffix,n in [('',64),('_icon',16)]:
                f=BASE/'runtime/local_skins'/(key+suffix+'.png');raw=f.read_bytes()
                assert raw[:8]==bytes.fromhex('89504e470d0a1a0a') and struct.unpack('>II',raw[16:24])==(n,n)
                (art/f.name).write_bytes(raw)
        terrain[tex]={'textures':path};icons[tex]={'textures':path+'_icon'}
        text.extend([f'item.{uid}.name={profile["name"]} Trophy',f'tile.{uid}.name={profile["name"]} Trophy'])
        blocks[uid]={'sound':'wood'}
        item={'description':{'identifier':uid,'menu_category':{'category':'none'}},'components':{
            'minecraft:icon':{'textures':{'default':tex}},'minecraft:display_name':{'value':f'item.{uid}.name'},
            'minecraft:max_stack_size':1,'minecraft:wearable':{'slot':'slot.armor.head','protection':0},
            'minecraft:block_placer':{'block':uid,'replace_block_item':True}}}
        put(bp/f'items/{key}.json',{'format_version':'1.21.100','minecraft:item':item})
        box={'origin':[-4,0,-4],'size':[8,8,8]}
        block={'description':{'identifier':uid,'menu_category':{'category':'none'},'traits':{'minecraft:placement_direction':{'enabled_states':['minecraft:cardinal_direction'],'y_rotation_offset':180}}},
               'components':{'minecraft:geometry':'geometry.ct.portrait','minecraft:material_instances':{'*':{'texture':tex,'render_method':'alpha_test'}},
               'minecraft:collision_box':box,'minecraft:selection_box':box,'minecraft:destructible_by_mining':{'seconds_to_destroy':0.7},
               'minecraft:loot':f'loot_tables/blocks/{key}.json'},
               'permutations':[{'condition':"q.block_state('minecraft:cardinal_direction') == '"+direction+"'",'components':{'minecraft:transformation':{'rotation':[0,angle,0]}}} for direction,angle in [('east',-90),('south',180),('west',90)]]}
        block['components']['minecraft:light_dampening']=0
        if not profile.get('retired'):block['components']['tag:'+binding(profile['account'])]={}
        put(bp/f'blocks/{key}.json',{'format_version':'1.21.100','minecraft:block':block})
        put(bp/f'loot_tables/blocks/{key}.json',{'pools':[{'rolls':1,'entries':[{'type':'item','name':uid,'weight':1}]}]})
        attach={'identifier':uid,'materials':{'default':'entity_alphatest'},'textures':{'default':path},'geometry':{'default':'geometry.ct.worn'},'render_controllers':['controller.render.ct.portrait']}
        put(rp/f'attachables/{key}.json',{'format_version':'1.10.0','minecraft:attachable':{'description':attach}})
    for worn in [False,True]:
        identifier='geometry.ct.'+('worn' if worn else 'portrait');y=24 if worn else 0
        bone={'name':'head' if worn else 'root','pivot':[0,y,0],'cubes':[{'origin':[-4,y,-4],'size':[8,8,8],'inflate':pad,'uv':[u,0]} for u,pad in [(0,0.55 if worn else 0),(32,0.8 if worn else 0.24)]]}
        desc={'identifier':identifier,'texture_width':64,'texture_height':64,'visible_bounds_width':2,'visible_bounds_height':3,'visible_bounds_offset':[0,1,0]}
        put(rp/('models/entity/worn.geo.json' if worn else 'models/blocks/portrait.geo.json'),{'format_version':'1.16.0','minecraft:geometry':[{'description':desc,'bones':[bone]}]})
    put(rp/'render_controllers/portrait.render_controllers.json',{'format_version':'1.8.0','render_controllers':{'controller.render.ct.portrait':{'geometry':'Geometry.default','materials':[{'*':'Material.default'}],'textures':['Texture.default']}}})
    put(rp/'blocks.json',blocks)
    put(rp/'textures/terrain_texture.json',dict(resource_pack_name='ct_portraits',texture_name='atlas.terrain',padding=8,num_mip_levels=4,texture_data=terrain))
    put(rp/'textures/item_texture.json',dict(resource_pack_name='ct_portraits',texture_name='atlas.items',texture_data=icons))
    put(rp/'texts/languages.json',['en_US']);(rp/'texts/en_US.lang').write_text('\n'.join(text)+'\n')
    return {'version':V,'behavior_packs':BP,'resource_packs':RP}
