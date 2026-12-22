// Readable metadata is evidence only; original native stacks provide custody.
// This module never reconstructs an item from its serialized observation.
// Block.isSolid is preview-only and absent in the Grave pack's stable2.10
// context. Its fallback accepts only known vanilla full cubes, never arbitrary
// non-air blocks (fences, plants, liquids and unknown addon blocks stay unsafe).
const fullCubeFloors=new Set([
    'stone','cobblestone','mossy_cobblestone','smooth_stone','stonebrick','stone_bricks','dirt','coarse_dirt','rooted_dirt',
    'grass','grass_block','podzol','mycelium','sand','red_sand','gravel','sandstone','red_sandstone','terracotta','hardened_clay',
    'andesite','polished_andesite','diorite','polished_diorite','granite','polished_granite','tuff','calcite','deepslate','cobbled_deepslate','polished_deepslate',
    'netherrack','blackstone','polished_blackstone','basalt','smooth_basalt','soul_sand','soul_soil','end_stone','end_bricks',
    'quartz_block','smooth_quartz','quartz_pillar','chiseled_quartz_block','bricks','brick_block','obsidian','crying_obsidian',
    'oak_planks','spruce_planks','birch_planks','jungle_planks','acacia_planks','dark_oak_planks','mangrove_planks','cherry_planks','bamboo_planks','pale_oak_planks','crimson_planks','warped_planks',
].map(name=>'minecraft:'+name));
export function solidFloor(block) {
    if(!block)return false;
    try{if(typeof block.isSolid==='boolean')return block.isSolid;}catch{/* Stable API context may not expose the preview property. */}
    return fullCubeFloors.has(block.typeId);
}
function identity(item) {
    const durability=item.getComponent('durability'),enchantable=item.getComponent('enchantable');
    return JSON.stringify({type:item.typeId,amount:item.amount,name:item.nameTag,lore:item.getLore(),
        damage:durability?.damage,enchants:enchantable?.getEnchantments().map(e=>[e.type.id,e.level]).sort(),
        dynamic:item.getDynamicPropertyIds().sort().map(key=>[key,item.getDynamicProperty(key)]),
        canDestroy:item.getCanDestroy().sort(),canPlace:item.getCanPlaceOn().sort(),tags:item.getTags().sort(),lock:item.lockMode,keep:item.keepOnDeath});
}
export function createCombatLogPort(world,arenaRespawns,insideBank,equipmentSlots,portableItems,staysWithPlayer=item=>portableItems.has(item.typeId)) {
    const capture=player=>{
        const container=player.getComponent('inventory')?.container,equipment=player.getComponent('equippable');
        if(!container||container.size<36||!equipment)throw Error('Combat-log player custody unavailable');
        const result=[];
        for(let slot=0;slot<36;slot++){const item=container.getItem(slot);if(item&&!staysWithPlayer(item))result.push({slot,identity:identity(item)});}
        for(let index=0;index<equipmentSlots.length;index++){
            const item=equipment.getEquipment(equipmentSlots[index]);
            if(item&&!staysWithPlayer(item))result.push({slot:37+index,identity:identity(item)});
        }
        return result;
    };
    return {
        inArena:player=>!!arenaRespawns.read(player.id),
        safeLocation:original=>{
            const dimension=world.getDimension(original.dimension),base={x:Math.floor(original.x),y:Math.floor(original.y),z:Math.floor(original.z)};
            for(let radius=0;radius<=2;radius++)for(let dy=0;dy<=2;dy++)for(let dx=-radius;dx<=radius;dx++)for(let dz=-radius;dz<=radius;dz++){
                if(Math.max(Math.abs(dx),Math.abs(dz))!==radius)continue;
                const target={x:base.x+dx+.5,y:base.y+dy,z:base.z+dz+.5};
                try{
                    if(insideBank(dimension,target))continue;
                    const feet=dimension.getBlock(target),head=dimension.getBlock({...target,y:target.y+1}),floor=dimension.getBlock({...target,y:target.y-1});
                    if(feet?.isAir===true&&head?.isAir===true&&solidFloor(floor)&&
                        !['minecraft:magma','minecraft:cactus','minecraft:campfire','minecraft:soul_campfire'].includes(floor.typeId))return {...target,dimension:dimension.id};
                }catch{/* Unloaded/invalid candidates are never assumed safe. */}
            }
        },
        teleport:(player,target)=>player.teleport({x:target.x,y:target.y,z:target.z},{dimension:world.getDimension(target.dimension)}),
        captureCustody:capture,
        verifyCustody:(player,grave,expected)=>{
            if(!Array.isArray(expected)||capture(player).length!==0)return false;
            const container=grave.getComponent('inventory')?.container;if(!container)return false;
            const actual=[];for(let slot=0;slot<container.size;slot++){const item=container.getItem(slot);if(item)actual.push({slot,identity:identity(item)});}
            return JSON.stringify(actual)===JSON.stringify(expected);
        },
    };
}
