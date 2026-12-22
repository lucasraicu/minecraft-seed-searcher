import type {Coordinate3D} from '../runtime/combat_runtime.js';

export interface CheckpointPlayer {
  readonly id:string;readonly isValid:boolean;readonly dimension:{readonly id:string};readonly location:Coordinate3D;
  sendMessage(message:string):void;
}
export interface CheckpointBlock {
  readonly dimension:{readonly id:string};readonly location:Coordinate3D;
  readonly typeId?:string;readonly permutation?:{getState?(name:string):unknown};
}
export interface CheckpointTap {readonly player:CheckpointPlayer;readonly block:CheckpointBlock;cancel:boolean;readonly isFirstEvent?:boolean;}
export interface CheckpointPacket {version:1;action:'ARM'|'ACTIVATE'|'FINISH';playerId:string;matchId:string;requestId:string;entrance?:Coordinate3D&{dimension:string};}
export interface CheckpointPorts {
  subscribeTap(callback:(event:CheckpointTap)=>void):()=>void;
  subscribeAck(callback:(payload:unknown,trusted:boolean)=>void):()=>void;
  send(packet:CheckpointPacket):void;
  schedule(callback:()=>void,ticks:number):number;
  clear(handle:number):void;
  defer(callback:()=>void):void;
  nonce():string;
  showCountdown(player:CheckpointPlayer,seconds:number):void;
  entranceSupported?():boolean;
  finishAcknowledged?(matchId:string,playerId:string):void;
  getRegisteredBlock?():CheckpointBlock|undefined;
  currentTick?():number;
  now?():number;
}
interface Waiting {player:CheckpointPlayer;matchId:string;requestId:string;timer:number;sent:boolean;nearCheckpoint:boolean;valid:()=>boolean;resolve:()=>void;reject:(error:Error)=>void;}

const CHECKPOINT_REACH=6;
export const ARENA_COUNTDOWN_SECONDS=30;
const FEEDBACK_THROTTLE_TICKS=20;
const FEEDBACK_THROTTLE_MS=500;
const BED_HEAD_OFFSETS:Readonly<Record<number,readonly [number,number]>>={0:[0,1],1:[-1,0],2:[0,-1],3:[1,0]};
const BED_CARDINAL_TO_DIR:Readonly<Record<string,number>>={south:0,west:1,north:2,east:3};
function readBedDirection(block:CheckpointBlock):number|undefined{
  const raw=block.permutation?.getState?.('direction')??block.permutation?.getState?.('minecraft:cardinal_direction');
  if(typeof raw==='number'&&Number.isInteger(raw)&&raw>=0&&raw<=3)return raw;
  if(typeof raw==='string')return BED_CARDINAL_TO_DIR[raw.toLowerCase()];
  return undefined;
}
function isSameRegisteredBedHalf(registeredCoord:Coordinate3D,registered:CheckpointBlock|undefined,tapped:CheckpointBlock):boolean{
  if(!registered||registered.typeId!=='minecraft:bed'||tapped.typeId!=='minecraft:bed')return false;
  if(registered.location.x!==registeredCoord.x||registered.location.y!==registeredCoord.y||registered.location.z!==registeredCoord.z)return false;
  const regDir=readBedDirection(registered),tapDir=readBedDirection(tapped);
  const regHead=registered.permutation?.getState?.('head_piece_bit'),tapHead=tapped.permutation?.getState?.('head_piece_bit');
  if(regDir===undefined||tapDir!==regDir||typeof regHead!=='boolean'||typeof tapHead!=='boolean'||regHead===tapHead)return false;
  const offset=BED_HEAD_OFFSETS[regDir];if(!offset)return false;
  const sign=regHead?-1:1;
  return tapped.location.x===registeredCoord.x+sign*offset[0]&&tapped.location.y===registeredCoord.y&&tapped.location.z===registeredCoord.z+sign*offset[1];
}

/** One waiting match and correlated Grave acknowledgements. Queued duels use
 * physical readiness taps; FFA uses explicit confirmed entrance consent. */
export class ArenaCheckpoint {
  private readonly pending=new Map<string,Waiting>();
  private readonly subscriptions:Array<()=>void>;
  private disposed=false;
  private activeMatch?:string;
  private matchDeadline?:{matchId:string;expiresAt:number;expiresTick?:number};
  private readonly activePlayers=new Set<string>();
  private readonly withdrawn=new Set<string>();
  private readonly finishing=new Map<string,{matchId:string;playerId:string;attempts:number;sentAt?:number;timer?:number}>();
  private readonly lastTapTick=new Map<string,number>();
  private readonly lastFeedbackAt=new Map<string,number>();
  constructor(private readonly ports:CheckpointPorts,readonly dimension:string,readonly block:Coordinate3D,
    readonly entrance:Coordinate3D,private readonly timeoutTicks=3600){
    if(![block.x,block.y,block.z].every(Number.isSafeInteger)||![entrance.x,entrance.y,entrance.z].every(Number.isFinite)||
      !Number.isSafeInteger(timeoutTicks)||timeoutTicks<1)throw Error('Invalid arena checkpoint configuration');
    this.subscriptions=[];
    try{
      this.subscriptions.push(ports.subscribeTap(event=>this.tap(event)));
      this.subscriptions.push(ports.subscribeAck((payload,trusted)=>this.ack(payload,trusted)));
    }catch(error){for(const dispose of this.subscriptions)try{dispose();}catch{}throw error;}
  }
  private distanceFromBlock(player:CheckpointPlayer):number {
    return Math.hypot(player.location.x-(this.block.x+0.5),player.location.y-(this.block.y+0.5),player.location.z-(this.block.z+0.5));
  }
  private isNear(player:CheckpointPlayer):boolean {
    return player.isValid&&player.dimension.id===this.dimension&&this.distanceFromBlock(player)<=CHECKPOINT_REACH;
  }
  private isHere(player:CheckpointPlayer):boolean {
    return this.isNear(player)&&(this.ports.entranceSupported?.()??true);
  }
  private isMatchingBlock(block:CheckpointBlock|undefined):boolean {
    if(!block?.dimension||!block.location||block.dimension.id!==this.dimension)return false;
    if(block.location.x===this.block.x&&block.location.y===this.block.y&&block.location.z===this.block.z)return true;
    try{return isSameRegisteredBedHalf(this.block,this.ports.getRegisteredBlock?.(),block);}catch{return false;}
  }
  private shouldSendFeedback(playerId:string,tick:number|undefined):boolean {
    if(tick!==undefined){
      const prev=this.lastFeedbackAt.get(playerId);
      if(prev!==undefined&&tick>=prev&&tick-prev<FEEDBACK_THROTTLE_TICKS)return false;
      this.lastFeedbackAt.set(playerId,tick);return true;
    }
    const now=this.ports.now?.();
    if(now===undefined)return true;
    const prev=this.lastFeedbackAt.get(playerId);
    if(prev!==undefined&&now>=prev&&now-prev<FEEDBACK_THROTTLE_MS)return false;
    this.lastFeedbackAt.set(playerId,now);return true;
  }
  checkpointBlock():Coordinate3D {return {...this.block};}
  checkpointDeadline(matchId:string,now=this.ports.now?.()??Date.now()):number|undefined {
    const deadline=this.matchDeadline;
    if(deadline?.matchId!==matchId)return undefined;
    const tick=this.ports.currentTick?.();
    return deadline.expiresTick!==undefined&&tick!==undefined
      ?now+Math.max(0,deadline.expiresTick-tick)*50
      :deadline.expiresAt;
  }
  isAwaitingTap(playerId:string,matchId:string):boolean {
    const entry=this.pending.get(playerId);
    return !!entry&&entry.matchId===matchId&&!entry.sent;
  }
  atEntrance(player:CheckpointPlayer):boolean {return !this.disposed&&this.isHere(player);}
  /** FFA consent has already been confirmed by its authenticated entrance form.
   * It still needs the same native ARM/ACTIVATE/FINISH protocol as a duel. */
  async preparePractice(matchId:string,player:CheckpointPlayer,valid:()=>boolean,timeoutTicks:number):Promise<void>{
    if(this.disposed||(this.activeMatch&&this.activeMatch!==matchId)||this.pending.has(player.id)||(this.activeMatch===matchId&&this.withdrawn.has(player.id))||
      [...this.finishing.values()].some(entry=>entry.matchId!==matchId||entry.playerId===player.id)||!Number.isSafeInteger(timeoutTicks)||timeoutTicks<1||!valid()||!this.isHere(player))throw Error('Return to the arena entrance and confirm Join Practice again');
    if(!this.activeMatch){this.activeMatch=matchId;this.activePlayers.clear();this.withdrawn.clear();}
    if(this.activePlayers.has(player.id))throw Error('Practice participant already prepared');
    this.activePlayers.add(player.id);
    await new Promise<void>((resolve,reject)=>{
      const entry:Waiting={player,matchId,requestId:this.ports.nonce(),timer:0,sent:true,nearCheckpoint:true,valid,resolve,reject};
      this.pending.set(player.id,entry);entry.timer=this.ports.schedule(()=>this.fail(entry,'Practice admission countdown ended before native readiness'),timeoutTicks);
      this.ports.defer(()=>{if(this.pending.get(player.id)!==entry)return;try{
        if(!valid()||!this.isHere(player))throw Error('Practice entrance or session changed');
        this.ports.send({version:1,action:'ARM',playerId:player.id,matchId,requestId:entry.requestId,entrance:{...this.entrance,dimension:this.dimension}});
      }catch(error){this.fail(entry,String(error));}});
    });
  }
  async activatePractice(matchId:string,player:CheckpointPlayer,valid:()=>boolean):Promise<void>{
    if(this.disposed||this.activeMatch!==matchId||!this.activePlayers.has(player.id)||this.withdrawn.has(player.id)||this.pending.has(player.id)||!valid())throw Error('Practice native readiness changed');
    await new Promise<void>((resolve,reject)=>{
      const entry:Waiting={player,matchId,requestId:this.ports.nonce(),timer:0,sent:true,nearCheckpoint:false,valid,resolve,reject};
      this.pending.set(player.id,entry);entry.timer=this.ports.schedule(()=>this.fail(entry,'Practice protection acknowledgement timed out'),100);
      this.ports.defer(()=>{if(this.pending.get(player.id)!==entry)return;try{
        if(!valid())throw Error('Practice readiness changed');this.ports.send({version:1,action:'ACTIVATE',playerId:player.id,matchId,requestId:entry.requestId});
      }catch(error){this.fail(entry,String(error));}});
    });
  }
  practiceCountdown(players:readonly CheckpointPlayer[],seconds:number):void {
    if(!Number.isSafeInteger(seconds)||seconds<1||seconds>30)throw Error('Invalid practice countdown');
    for(const player of players)if(player.isValid&&!this.withdrawn.has(player.id))this.ports.showCountdown(player,seconds);
  }
  private tap(event:CheckpointTap):void {
    if(!event?.player||!this.isMatchingBlock(event.block))return;
    event.cancel=true; // A bed checkpoint must not also change spawn through vanilla sleep.
    if(event.isFirstEvent===false)return;
    const entry=this.pending.get(event.player.id);
    if(entry&&entry.player!==event.player){this.fail(entry,'Player session or arena readiness changed');return;}
    const tick=this.ports.currentTick?.();
    if(tick!==undefined){
      if(this.lastTapTick.get(event.player.id)===tick)return;
      this.lastTapTick.set(event.player.id,tick);
    }
    if(!entry){
      if(this.shouldSendFeedback(event.player.id,tick)){
        this.ports.defer(()=>{if(event.player.isValid)event.player.sendMessage('§e[Colosseum] Join a lobby and choose Ready in the Colosseum when prompted.');});
      }
      return;
    }
    if(entry.sent)return;
    if(!entry.valid()){this.fail(entry,'Player session or arena readiness changed');return;}
    if(!(this.ports.entranceSupported?.()??true)){this.fail(entry,'Return to the arena checkpoint');return;}
    if(!this.isNear(entry.player)){
      if(this.shouldSendFeedback(event.player.id,tick)){
        const dist=Math.ceil(this.distanceFromBlock(entry.player));
        this.ports.defer(()=>{if(entry.player.isValid)entry.player.sendMessage(`§e[Colosseum] Move closer to the entrance checkpoint (${this.block.x}, ${this.block.y}, ${this.block.z}) — ${dist} blocks away (max ${CHECKPOINT_REACH}) — then tap again.`);});
      }
      return;
    }
    entry.sent=true;
    this.ports.defer(()=>{
      if(this.pending.get(entry.player.id)!==entry)return;
      try{
        if(!entry.valid()||!this.isHere(entry.player))throw Error('Return to the arena checkpoint');
        this.ports.send({version:1,action:'ARM',playerId:entry.player.id,matchId:entry.matchId,requestId:entry.requestId,
          entrance:{...this.entrance,dimension:this.dimension}});
      }catch(error){this.fail(entry,String(error));}
    });
  }
  private ack(payload:unknown,trusted:boolean):void {
    if(!trusted||!payload||typeof payload!=='object')return;
    const value=payload as {version?:unknown;playerId?:unknown;matchId?:unknown;requestId?:unknown;ready?:unknown};
    if(value.version!==1||typeof value.playerId!=='string')return;
    if(typeof value.requestId==='string'){
      const finish=this.finishing.get(value.requestId);
      if(finish&&finish.matchId===value.matchId&&finish.playerId===value.playerId&&value.ready===true){
        try{this.ports.finishAcknowledged?.(finish.matchId,finish.playerId);}catch{return;}
        if(finish.timer!==undefined)this.ports.clear(finish.timer);
        this.finishing.delete(value.requestId);
        this.activePlayers.delete(finish.playerId);
        if(this.activeMatch===finish.matchId&&!this.activePlayers.size&&![...this.finishing.values()].some(entry=>entry.matchId===finish.matchId)){
          this.activeMatch=undefined;
          if(this.matchDeadline?.matchId===finish.matchId)this.matchDeadline=undefined;
        }
        return;
      }
    }
    const entry=this.pending.get(value.playerId);
    if(!entry||!entry.sent||value.matchId!==entry.matchId||value.requestId!==entry.requestId)return;
    if(value.ready!==true||!entry.valid()||!entry.player.isValid||(entry.nearCheckpoint&&!this.isHere(entry.player))){this.fail(entry,'Entrance respawn could not be verified; match will not start');return;}
    this.pending.delete(entry.player.id);this.ports.clear(entry.timer);entry.resolve();
  }
  private fail(entry:Waiting,message:string):void {
    if(this.pending.get(entry.player.id)!==entry)return;
    this.pending.delete(entry.player.id);this.ports.clear(entry.timer);entry.reject(Error(message));
  }
  private waitForGroup(players:readonly CheckpointPlayer[],enqueue:(player:CheckpointPlayer,done:()=>void,failed:(error:Error)=>void)=>void):Promise<void>{
    return new Promise<void>((resolve,reject)=>{
      let remaining=players.length;
      if(remaining===0){resolve();return;}
      const done=()=>{if(--remaining===0)resolve();};
      for(const player of players)enqueue(player,done,reject);
    });
  }
  async prepare(matchId:string,players:readonly CheckpointPlayer[],valid:()=>boolean):Promise<void>{
    return this.prepareGroup(matchId,players,valid);
  }
  async prepareConfirmed(matchId:string,players:readonly CheckpointPlayer[],valid:()=>boolean,beforeArm:(playerId:string)=>void):Promise<void>{
    return this.prepareGroup(matchId,players,valid,beforeArm);
  }
  private async prepareGroup(matchId:string,players:readonly CheckpointPlayer[],valid:()=>boolean,beforeArm?:(playerId:string)=>void):Promise<void>{
    const confirmed=typeof beforeArm==='function';
    const attempted=new Set<string>();
    if(this.disposed||this.activeMatch||this.pending.size||this.finishing.size||players.length<2||players.length>8||new Set(players.map(p=>p.id)).size!==players.length)
      throw Error('Arena checkpoint is unavailable or another match is preparing');
    if(!valid()||players.some(player=>!player.isValid)||(confirmed&&this.ports.entranceSupported?.()===false))
      throw Error('Player readiness or the registered arena return changed');
    this.activeMatch=matchId;
    const timeout=confirmed?100:this.timeoutTicks;
    const tick=this.ports.currentTick?.();
    if(!confirmed)this.matchDeadline={matchId,expiresAt:(this.ports.now?.()??Date.now())+timeout*50,
      expiresTick:tick===undefined?undefined:tick+timeout};
    this.activePlayers.clear();this.withdrawn.clear();for(const player of players)this.activePlayers.add(player.id);
    try{
      await this.waitForGroup(players,(player,resolve,reject)=>{
        const entry:Waiting={player,matchId,requestId:this.ports.nonce(),timer:0,sent:confirmed,nearCheckpoint:!confirmed,valid,resolve,reject};
        this.pending.set(player.id,entry);
        entry.timer=this.ports.schedule(()=>this.fail(entry,'Arena readiness verification timed out'),timeout);
        if(confirmed){
          this.ports.defer(()=>{
            if(this.pending.get(player.id)!==entry)return;
            try{
              if(!valid()||this.ports.entranceSupported?.()===false)throw Error('Player readiness or the registered arena return changed');
              beforeArm(player.id);
              attempted.add(player.id);
              this.ports.send({version:1,action:'ARM',playerId:player.id,matchId,requestId:entry.requestId,
                entrance:{...this.entrance,dimension:this.dimension}});
            }catch(error){this.fail(entry,String(error));}
          });
          return;
        }
        try{
          player.sendMessage(`§e[Colosseum]§r Your match is ready. Use the Colosseum entrance checkpoint before the countdown ends (${Math.ceil(this.timeoutTicks/20)} seconds).`);
        }catch{/* The existing checkpoint timer and native acknowledgement remain active. */}
      });
      if(!valid()||(!confirmed&&players.filter(player=>!this.withdrawn.has(player.id)).some(player=>!this.isHere(player))))
        throw Error(confirmed?'Arena readiness changed before staging':'Return to the arena checkpoint before staging');
      if(this.matchDeadline?.matchId===matchId)this.matchDeadline=undefined;
    }catch(error){
      if(this.matchDeadline?.matchId===matchId)this.matchDeadline=undefined;
      for(const entry of [...this.pending.values()])if(entry.matchId===matchId)this.fail(entry,'Match preparation cancelled');
      if(confirmed){
        for(const player of players)if(!attempted.has(player.id))this.activePlayers.delete(player.id);
        if(!attempted.size)this.activeMatch=undefined;
      }
      this.finish(matchId,confirmed?[...attempted]:players.map(player=>player.id));throw error;
    }
  }
  async activate(matchId:string,players:readonly CheckpointPlayer[],valid:()=>boolean):Promise<void>{
    if(this.disposed||this.activeMatch!==matchId||this.pending.size||!valid())throw Error('Arena checkpoint is not ready for staging');
    try{
      await this.waitForGroup(players.filter(player=>!this.withdrawn.has(player.id)),(player,resolve,reject)=>{
        const entry:Waiting={player,matchId,requestId:this.ports.nonce(),timer:0,sent:true,nearCheckpoint:false,valid,resolve,reject};
        this.pending.set(player.id,entry);
        entry.timer=this.ports.schedule(()=>this.fail(entry,'Arena protection acknowledgement timed out'),100);
        this.ports.defer(()=>{
          if(this.pending.get(player.id)!==entry)return;
          try{if(!valid())throw Error('Arena readiness changed');this.ports.send({version:1,action:'ACTIVATE',playerId:player.id,matchId,requestId:entry.requestId});}
          catch(error){this.fail(entry,String(error));}
        });
      });
    }catch(error){for(const entry of [...this.pending.values()])if(entry.matchId===matchId)this.fail(entry,'Arena activation cancelled');throw error;}
  }
  async countdown(players:readonly CheckpointPlayer[],valid:()=>boolean):Promise<void>{
    for(let seconds=ARENA_COUNTDOWN_SECONDS;seconds>=1;seconds--){
      const active=players.filter(player=>!this.withdrawn.has(player.id));
      if(this.disposed||!valid()||active.some(player=>!player.isValid))throw Error('Match preparation failed during countdown');
      for(const player of active)this.ports.showCountdown(player,seconds);
      await new Promise<void>(resolve=>this.ports.schedule(resolve,20));
    }
  }
  announceFight(players:readonly CheckpointPlayer[]):void {
    for(const player of players)if(!this.withdrawn.has(player.id))this.ports.showCountdown(player,0);
  }
  withdraw(matchId:string,playerId:string):void {
    if(this.activeMatch!==matchId)return;
    this.withdrawn.add(playerId);const pending=this.pending.get(playerId);
    if(pending?.matchId===matchId){this.pending.delete(playerId);this.ports.clear(pending.timer);pending.resolve();}
    this.finish(matchId,[playerId]);
  }
  finish(matchId:string,playerIds:readonly string[],retryWhenOnline=false):void {
    let failure:unknown;
    for(const playerId of playerIds)try{
      const existing=[...this.finishing].find(([,entry])=>entry.matchId===matchId&&entry.playerId===playerId);
      const now=()=>this.ports.now?.()??Date.now();
      if(existing){
        const [requestId,entry]=existing;
        if(retryWhenOnline&&entry.attempts>=3&&now()-(entry.sentAt??0)>=5000){
          entry.sentAt=now();
          this.ports.send({version:1,action:'FINISH',playerId,matchId,requestId});
        }
        continue;
      }
      const requestId=this.ports.nonce(),entry={matchId,playerId,attempts:0,sentAt:undefined as number|undefined,timer:undefined as number|undefined};
      this.finishing.set(requestId,entry);
      const send=()=>{
        if(this.disposed||this.finishing.get(requestId)!==entry)return;
        entry.attempts++;
        entry.sentAt=now();
        try{this.ports.send({version:1,action:'FINISH',playerId,matchId,requestId});}
        finally{
          if(this.finishing.get(requestId)===entry&&entry.attempts<3)entry.timer=this.ports.schedule(()=>{try{send();}catch{}},100);
        }
      };
      send();
    }catch(error){failure=error;}
    if(failure)throw Error(`Arena spawn cleanup must be retried: ${String(failure)}`);
  }
  dispose():void {
    this.disposed=true;for(const unsubscribe of this.subscriptions)unsubscribe();
    for(const entry of this.finishing.values())if(entry.timer!==undefined)this.ports.clear(entry.timer);
    for(const entry of [...this.pending.values()])this.fail(entry,'Arena service stopped');
  }
}
