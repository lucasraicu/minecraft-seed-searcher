// Native custody receiver. A persisted execution is never permission to kill twice.
const PREFIX='economy:combat_log:';
function validRequest(request) {
    const text=(value,max=128)=>typeof value==='string'&&value.length>0&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value);
    if(!request||request.version!==1||!text(request.accountId)||!text(request.entityId)||!text(request.sessionId)||!text(request.consequenceId,240)||
        !Number.isSafeInteger(request.lifeSequence)||request.lifeSequence<1||
        !request.location||!['minecraft:overworld','minecraft:nether','minecraft:the_end'].includes(request.location.dimension)||
        ![request.location.x,request.location.y,request.location.z].every(Number.isFinite)||
        Math.abs(request.location.x)>30000000||Math.abs(request.location.z)>30000000||request.location.y < -2048||request.location.y>2048)throw Error('Invalid combat-log execution request');
}
function sameRequest(left,right) {
    return ['consequenceId','accountId','entityId','sessionId','lifeSequence'].every(key=>left[key]===right[key])&&
        ['dimension','x','y','z'].every(key=>left.location[key]===right.location[key]);
}
export class CombatLogGraves {
    constructor(world,port) {this.world=world;this.port=port;}
    read(accountId) {
        const raw=this.world.getDynamicProperty(PREFIX+accountId);if(raw===undefined)return;
        const record=JSON.parse(String(raw));validRequest(record.request);
        if(record.request.accountId!==accountId||!['EXECUTING','GRAVE_READY','HELD','COMPLETE'].includes(record.phase))throw Error('Invalid combat-log custody record');
        return record;
    }
    save(record) {
        const key=PREFIX+record.request.accountId,raw=JSON.stringify(record);
        if(raw.length>28000)throw Error('Combat-log custody record exceeds bound');
        this.world.setDynamicProperty(key,raw);if(this.world.getDynamicProperty(key)!==raw)throw Error('Combat-log custody save unverified');
    }
    execute(request) {
        validRequest(request);
        const saved=this.read(request.accountId);
        // A later-life request is emitted only after the authoritative owner
        // completed the prior consequence. Do not require an optional COMPLETE
        // transport message that could be lost after both verified receipts.
        const previousFinished=saved?.phase==='COMPLETE'||saved?.phase==='GRAVE_READY'&&saved.retrievalUnlocked===true;
        if(saved&&!(previousFinished&&request.lifeSequence>saved.request.lifeSequence)){
            if(!sameRequest(saved.request,request))throw Error('Combat-log native identity already belongs to another execution');
            return saved; // Even EXECUTING/HELD cannot retry the native death.
        }
        const player=this.world.getAllPlayers().find(value=>value.id===request.entityId);
        if(!player||player.isValid!==true||player.typeId!=='minecraft:player'||this.port.inArena(player))throw Error('Combat-log native player is unavailable or in arena');
        const target=this.port.safeLocation(request.location);
        if(!target||target.dimension!==request.location.dimension||![target.x,target.y,target.z].every(Number.isFinite)||
            Math.hypot(target.x-request.location.x,target.y-request.location.y,target.z-request.location.z)>8)throw Error('No verified nearby safe combat-log destination');
        const record={request:JSON.parse(JSON.stringify(request)),phase:'EXECUTING',destination:target,items:this.port.captureCustody(player)};
        this.save(record); // Before teleport or native death. No inventory copies.
        try{
            this.port.teleport(player,target);
            if(player.dimension.id!==target.dimension||Math.hypot(player.location.x-target.x,player.location.y-target.y,player.location.z-target.z)>.25)throw Error('Combat-log destination readback failed');
            if(player.kill()===false)throw Error('Native combat-log death was rejected');
            return this.read(request.accountId);
        }catch(error){
            const current=this.read(request.accountId);
            // A synchronous death may already have completed custody.
            if(current?.phase==='GRAVE_READY')return current;
            record.phase='HELD';record.reason=String(error).slice(0,512);this.save(record);throw error;
        }
    }
    complete(request) {
        validRequest(request);const record=this.read(request.accountId);
        if(!record||!sameRequest(record.request,request)||!['GRAVE_READY','COMPLETE'].includes(record.phase)||record.retrievalUnlocked!==true)throw Error('Combat-log native completion has no verified custody');
        record.phase='COMPLETE';this.save(record);return record;
    }
    status(request) {
        validRequest(request);const record=this.read(request.accountId);
        if(record&&!sameRequest(record.request,request))throw Error('Combat-log native status identity mismatch');
        return record;
    }
    forPlayer(playerId) {
        // Receiver iteration is bounded by world-property count; the installed
        // adapter indexes by authenticated account before native execution.
        const keys=this.world.getDynamicPropertyIds().filter(key=>key.startsWith(PREFIX));
        if(keys.length>1024)throw Error('Combat-log custody index requires operator review');
        for(const key of keys){const record=this.read(key.slice(PREFIX.length));if(record?.request.entityId===playerId&&record.phase==='EXECUTING')return record;}
    }
    bindGrave(player,grave) {
        const record=this.forPlayer(player.id);if(!record)return;
        if(record.graveId&&record.graveId!==grave.id)throw Error('Combat-log grave already bound');
        // Retrieval stays blocked until the producer proves the entire native
        // move completed; a crash between equipment copy and clear stays held.
        grave.setDynamicProperty('economy:grave_recovery',JSON.stringify({version:1,revision:0,phase:'HELD'}));
        grave.setDynamicProperty('economy:combat_log_consequence',record.request.consequenceId);
        record.graveId=grave.id;this.save(record);
    }
    confirmCustody(player,grave) {
        const record=this.forPlayer(player.id);if(!record)return;
        if(record.graveId!==grave.id||grave.getDynamicProperty('economy:combat_log_consequence')!==record.request.consequenceId||
            !grave.hasTag(player.id)||!this.port.verifyCustody(player,grave,record.items))throw Error('Combat-log grave custody is not verified');
        record.phase='GRAVE_READY';record.retrievalUnlocked=false;this.save(record);
        // If unlock fails after receipt persistence, retry is read-only evidence;
        // it never creates another grave or invokes native death again.
        grave.setDynamicProperty('economy:grave_recovery',JSON.stringify({version:1,revision:1,phase:'READY'}));
        const unlocked=JSON.parse(String(grave.getDynamicProperty('economy:grave_recovery')));
        if(unlocked.phase!=='READY'||unlocked.revision!==1)throw Error('Combat-log grave unlock unverified');
        record.retrievalUnlocked=true;this.save(record);
        return record;
    }
}
