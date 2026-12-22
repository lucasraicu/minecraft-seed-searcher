"""Narrow bank-only fallback for additional known full building blocks."""
from safety import replace_one
from pathlib import Path

def apply(root):
    path=next((root/'behavior_packs').glob('pack_0db99973-*/scripts/grave.js'))
    anchor=b'function safeBankGraveLocation(dimension, location) {'
    replace_one(path,anchor,b"""// Stable API bank recovery. Never admit a partial block by suffix alone.
const bankBuildingFloors=new Set([
    'deepslate_bricks','cracked_deepslate_bricks','deepslate_tiles','cracked_deepslate_tiles',
    'tuff_bricks','polished_tuff','mud_bricks','prismarine','prismarine_bricks','dark_prismarine',
    'nether_brick','nether_bricks','red_nether_brick','red_nether_bricks','copper_block',
    ...['white','orange','magenta','light_blue','yellow','lime','pink','gray','light_gray','cyan','purple','blue','brown','green','red','black']
      .flatMap(c=>[c+'_concrete',c+'_terracotta']),
    ...['oak','spruce','birch','jungle','acacia','dark_oak','mangrove','cherry','pale_oak']
      .flatMap(t=>[t+'_log',t+'_wood','stripped_'+t+'_log','stripped_'+t+'_wood'])
].map(id=>'minecraft:'+id));
"""+anchor)
    replace_one(path,b'h?.isAir && solidFloor(floor) && !floor.isLiquid',
                b'h?.isAir && (solidFloor(floor) || bankBuildingFloors.has(floor?.typeId)) && !floor.isLiquid')
    # The held grave can finish placement while its owner is dead or absent.
    # Only relabel the retained key that was linked to this pending entity.
    anchor=b'function navigationRecords() {'
    replace_one(path,anchor,"""const pendingMarkerKey='ct:pendingMarker';
function syncPendingMarkerKey(player){
    if(!player?.isValid)return;
    const inv=player.getComponent('inventory')?.container;
    const equip=player.getComponent('equippable');
    if(!inv||!equip)return;
    for(let slot=-1;slot<Math.min(36,inv.size);slot++){
        const key=slot<0?equip.getEquipment(EquipmentSlot.Offhand):inv.getItem(slot);
        if(key?.typeId!=='effect99:key')continue;
        const id=key.getDynamicProperty(pendingMarkerKey);
        if(typeof id!=='string')continue;
        const record=navigationRecords().get(id);
        if(!record||record.pending||record.owner!==player.id)continue;
        key.setLore([`§r§9Grave location: §c${record.x}, ${record.y}, ${record.z}`,`§r§8${record.dimension}`,"§r§7Reusable: opens all YOUR gravestones"]);
        key.setDynamicProperty(pendingMarkerKey,undefined);
        if(slot<0)equip.setEquipment(EquipmentSlot.Offhand,key);
        else inv.setItem(slot,key);
        return;
    }
}
function finishPendingMarker(grave){
    const owner=navigationRecords().get(grave.id)?.owner;
    if(!owner||!grave.hasTag(owner))return;
    rememberGrave(grave,owner);
    const player=world.getAllPlayers().find(p=>p.id===owner);
    if(player)syncPendingMarkerKey(player);
}
world.afterEvents.playerSpawn.subscribe(({player})=>system.runTimeout(()=>{
    try{syncPendingMarkerKey(player);}catch(e){console.warn('[Grave] Key update deferred: '+String(e));}
},3));
""".encode()+anchor)
    for suffix in [b'continue;',b'\n        }catch(_){/* Keep real contents']:
        anchor=b"grave.setDynamicProperty('bank_placement_target',undefined);"
        replace_one(path,anchor+suffix,anchor+b'finishPendingMarker(grave);'+suffix)
    anchor=b'                    key.setLore(['
    replace_one(path,anchor,"""                    if(bankPlacementPending){
                        key.setDynamicProperty(pendingMarkerKey,graveEntity.id)
                        key.setLore(["§r§eWaiting for a safe grave location",`§r§8${dimension.id}`,"§r§7Reusable: opens all YOUR gravestones"])
                    } else {
                        if(key.getDynamicProperty(pendingMarkerKey)!==undefined)key.setDynamicProperty(pendingMarkerKey,undefined)
                    """.encode()+anchor.strip())
    anchor=b'                    if (useOffhand) equipment.setEquipment(EquipmentSlot.Offhand, key)'
    replace_one(path,anchor,b'                    }\n'+anchor)
