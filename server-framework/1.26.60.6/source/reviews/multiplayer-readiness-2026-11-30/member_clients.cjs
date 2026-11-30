// Local offline test accounts on the disposable server's loopback interface.
const {createClient}=require('bedrock-protocol');
const target={x:34,y:82,z:98};
const air={network_id:0,count:0,metadata:0,has_stack_id:false,block_runtime_id:0,
  extra:{has_nbt:'false',can_place_on:[],can_destroy:[]}};
for(const username of ['SurveyA','SurveyB','SurveyC']){
 const client=createClient({host:'127.0.0.1',port:19132,username,version:'1.26.60',offline:true,
   transport:'nethernet',nethernet:{signalling:'lan',webrtcBackend:'werift',host:'127.0.0.1'},pingTimeout:3000,viewDistance:4,conLog:()=>{}});
 let pos,tick=0n,block=0,teleported=false,active=false,id,interval;
 const send=action=>{
   if(!pos||!active)return;
   const zero={x:0,z:0},flags=[];
   if(teleported){flags.push('handled_teleport');teleported=false;}
   if(action)flags.push('item_interact');
   client.queue('player_auth_input',{pitch:35,yaw:180,position:pos,move_vector:zero,head_yaw:180,input_data:flags,input_mode:'touch',
     play_mode:'normal',interaction_model:'touch',interact_rotation:{x:35,z:180},tick:++tick,delta:{x:0,y:0,z:0},
     analogue_move_vector:zero,camera_orientation:{x:0,y:-0.5,z:-0.86},raw_move_vector:zero,
     transaction:action&&{legacy:{legacy_request_id:0},actions:[],data:{action_type:'click_block',trigger_type:'player_input',
       block_position:target,face:3,hotbar_slot:0,hand:'main_hand',held_item:air,player_pos:pos,click_pos:{x:.5,y:.5,z:1},
       block_runtime_id:block,client_prediction:'success',client_cooldown_state:'off'}}});
 };
 client.on('start_game',p=>{pos=p.player_position;id=String(p.runtime_entity_id);tick=BigInt(p.current_tick||0);});
 client.on('move_player',p=>{if(String(p.runtime_id)===id){pos=p.position;teleported=true;}});
 client.on('update_block',p=>{if(p.position.x===target.x&&p.position.y===target.y&&p.position.z===target.z)block=p.block_runtime_id;});
 client.on('spawn',()=>{active=true;console.log(username,'spawned');interval=setInterval(()=>send(),50);});
 client.on('text',p=>{if(p.message==='P2P_CHEST'){console.log(username,'tap');send(true);}});
 client.on('container_open',p=>{console.log(username,'opened',JSON.stringify(p.coordinates));setTimeout(()=>client.queue('container_close',{window_id:p.window_id,window_type:p.window_type,server:false}),125);});
 client.on('error',e=>console.log(username,'error',e.message));
 client.on('kick',p=>console.log(username,'disconnect',p.message));
 client.on('close',()=>{active=false;clearInterval(interval);});
}
setTimeout(()=>process.exit(0),36000);
