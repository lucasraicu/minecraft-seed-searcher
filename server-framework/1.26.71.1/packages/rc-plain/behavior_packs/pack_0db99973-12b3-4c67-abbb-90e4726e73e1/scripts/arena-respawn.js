// The Grave pack owns this record because it owns XP handling and item custody
// at death. Other packs must receive an acknowledgement before starting combat.
const PREFIX='economy:arena_respawn:';
function location(value) {
    if (!value || typeof value.dimension!=='string' || !value.dimension.startsWith('minecraft:') ||
        ![value.x,value.y,value.z].every(Number.isFinite)) throw Error('Invalid arena respawn location');
    return {dimension:value.dimension,x:value.x,y:value.y,z:value.z};
}
function nativeLocation(value) {
    return value ? location({...value,dimension:value.dimension.id}) : undefined;
}
function equal(a,b) {
    return a===undefined&&b===undefined || !!a&&!!b&&a.dimension===b.dimension&&
        Math.abs(a.x-b.x)<0.001&&Math.abs(a.y-b.y)<0.001&&Math.abs(a.z-b.z)<0.001;
}
function spawnLocation(value) {
    return value?{...value,x:Math.floor(value.x),y:Math.floor(value.y),z:Math.floor(value.z)}:undefined;
}
export class ArenaRespawns {
    constructor(world) {this.world=world;}
    read(playerId) {
        const raw=this.world.getDynamicProperty(PREFIX+playerId);
        if(raw===undefined)return undefined;
        const saved=JSON.parse(String(raw));
        if(saved.version!==1||saved.playerId!==playerId||typeof saved.matchId!=='string'||!saved.matchId||
            !['ARMING','READY','DEAD','RESTORING'].includes(saved.phase))throw Error('Invalid saved arena respawn');
        location(saved.entrance);if(saved.previous)location(saved.previous);
        return saved;
    }
    save(record) {
        const key=PREFIX+record.playerId,raw=JSON.stringify(record);
        this.world.setDynamicProperty(key,raw);
        if(this.world.getDynamicProperty(key)!==raw)throw Error('Arena respawn save not verified');
    }
    setSpawn(player,value) {
        value=spawnLocation(value);
        player.setSpawnPoint(value?{...value,dimension:this.world.getDimension(value.dimension)}:undefined);
        if(!equal(nativeLocation(player.getSpawnPoint()),value))throw Error('Arena respawn native readback failed');
    }
    arm(player,matchId,entrance) {
        if(typeof matchId!=='string'||!matchId||matchId.length>128||!player?.id)throw Error('Invalid arena admission');
        const old=this.read(player.id),target=location(entrance);
        if(old){
            if(old.matchId===matchId&&old.phase==='READY'&&equal(old.entrance,target)){
                if(!equal(nativeLocation(player.getSpawnPoint()),spawnLocation(target)))throw Error('Arena entrance spawn was changed');
                return old;
            }
            throw Error('Previous arena respawn must be resolved first');
        }
        const record={version:1,playerId:player.id,matchId,entrance:target,
            previous:nativeLocation(player.getSpawnPoint()),phase:'ARMING',active:false};
        this.save(record); // Preserve home before touching the actual spawn point.
        this.setSpawn(player,target);
        record.phase='READY';this.save(record);return record;
    }
    activate(player,matchId) {
        const record=this.read(player.id);
        if(!record||record.matchId!==matchId||record.phase!=='READY')throw Error('Arena spawn was not prepared');
        record.active=true;this.save(record);
    }
    beforeDeath(player) {
        const record=this.read(player.id);
        if(!record)return false;
        if(record.phase==='ARMING'||record.phase==='RESTORING')throw Error('Arena respawn is unresolved');
        if(record.phase==='READY'){record.phase='DEAD';this.save(record);}
        // Grave's producer uses this to skip XP-orb creation/level reset. Native
        // keepInventory must already be verified during arena admission.
        return record.active===true;
    }
    afterSpawn(player) {
        const record=this.read(player.id);if(!record)return false;
        if(record.phase!=='DEAD'&&record.phase!=='RESTORING')return false;
        if(record.phase==='DEAD'){
            // Readback also covers missing/obstructed native spawn fallbacks.
            const destination={...record.entrance,dimension:this.world.getDimension(record.entrance.dimension)};
            player.teleport(destination,{dimension:destination.dimension});
            if(!equal(nativeLocation({...player.location,dimension:player.dimension}),record.entrance))throw Error('Arena entrance return not verified');
            record.phase='RESTORING';this.save(record);
        }
        this.setSpawn(player,record.previous);
        this.world.setDynamicProperty(PREFIX+player.id,undefined);
        if(this.world.getDynamicProperty(PREFIX+player.id)!==undefined)throw Error('Arena respawn completion not verified');
        return true;
    }
    finish(player,matchId) {
        const record=this.read(player.id);if(!record||record.matchId!==matchId)return false;
        if(record.phase==='DEAD')return false; // A settled match must not steal the pending entrance respawn.
        record.phase='RESTORING';this.save(record);
        this.setSpawn(player,record.previous);
        this.world.setDynamicProperty(PREFIX+player.id,undefined);
        if(this.world.getDynamicProperty(PREFIX+player.id)!==undefined)throw Error('Arena spawn restoration not verified');
        return true;
    }
    finishOffline(playerId,matchId) {
        const record=this.read(playerId);if(!record||record.matchId!==matchId||record.phase==='DEAD')return false;
        record.phase='RESTORING';this.save(record);
        return true; // Restore on the next real playerSpawn, never invent a player object.
    }
}
