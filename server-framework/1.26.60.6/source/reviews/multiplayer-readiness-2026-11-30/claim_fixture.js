// Disposable Land Claim entry. Only the survey's ordinary simulated players and
// three reserved footprints are exposed to the cross-pack acceptance test.
import {world,system} from '@minecraft/server';
import {confirmBaseSelection} from './protection-manager.js';
import {baseScope,ownsBase,mayUseBase,baseOwnerLabel} from './team-bases.js';
import {getClaimAt} from './database.js';
system.afterEvents.scriptEventReceive.subscribe(event=>{
    if(event.id!=='qualification:p2p_land'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;
    const packet=JSON.parse(event.message);
    if(!['SurveyA','SurveyB','SurveyC'].includes(packet.player)||![0,1,2,3].includes(packet.slot))return;
    const player=world.getAllPlayers().find(p=>p.name===packet.player);
    const point={x:32+packet.slot*12,y:81,z:96},min={x:point.x,z:point.z},max={x:point.x+5,z:point.z+5};
    try{
        if(!player)throw Error('Missing survey player');
        const scope=baseScope(player);
        let created=false;
        if(packet.create)created=Boolean(confirmBaseSelection(player,min,max,point.y,false,packet.expectedTeam));
        const claim=getClaimAt(point,player.dimension.id);
        system.sendScriptEvent('qualification:p2p_land_ack',JSON.stringify({serial:packet.serial,created,scope,
          baseId:claim?.baseId,owns:!!claim&&ownsBase(player,claim),uses:!!claim&&mayUseBase(player,claim),label:claim&&baseOwnerLabel(claim)}));
    }catch(error){system.sendScriptEvent('qualification:p2p_land_ack',JSON.stringify({serial:packet.serial,error:String(error)}));}
});
