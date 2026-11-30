import type {Coordinate3D} from '../runtime/combat_runtime.js';

export interface CheckpointPlayer {
  readonly id:string;readonly isValid:boolean;readonly dimension:{readonly id:string};readonly location:Coordinate3D;
  sendMessage(message:string):void;
}
export interface CheckpointTap {readonly player:CheckpointPlayer;readonly block:{readonly dimension:{readonly id:string};readonly location:Coordinate3D};cancel:boolean;}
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
}
interface Waiting {player:CheckpointPlayer;matchId:string;requestId:string;timer:number;sent:boolean;nearCheckpoint:boolean;valid:()=>boolean;resolve:()=>void;reject:(error:Error)=>void;}

/** One waiting match and correlated Grave acknowledgements. Queued duels use
 * physical readiness taps; FFA uses explicit confirmed entrance consent. */
export class ArenaCheckpoint {
  private readonly pending=new Map<string,Waiting>();
  private readonly subscriptions:Array<()=>void>;
  private disposed=false;
  private activeMatch?:string;
  private readonly activePlayers=new Set<string>();
  private readonly withdrawn=new Set<string>();
  private readonly finishing=new Map<string,{matchId:string;playerId:string;attempts:number;timer?:number}>();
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
  private isHere(player:CheckpointPlayer):boolean {
    return player.isValid&&player.dimension.id===this.dimension&&
      Math.hypot(player.location.x-this.block.x,player.location.y-this.block.y,player.location.z-this.block.z)<=6&&
      (this.ports.entranceSupported?.()??true);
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
    if(event.block.dimension.id!==this.dimension||event.block.location.x!==this.block.x||event.block.location.y!==this.block.y||event.block.location.z!==this.block.z)return;
    event.cancel=true; // A bed checkpoint must not also change spawn through vanilla sleep.
    const entry=this.pending.get(event.player.id);
    if(!entry){this.ports.defer(()=>{if(event.player.isValid)event.player.sendMessage('§e[Colosseum] Join a match first, then use this checkpoint when prompted.');});return;}
    if(entry.sent)return;
    if(entry.player!==event.player||!entry.valid()||!this.isHere(entry.player)){this.fail(entry,'Player session or arena readiness changed');return;}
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
        if(this.activeMatch===finish.matchId&&!this.activePlayers.size&&![...this.finishing.values()].some(entry=>entry.matchId===finish.matchId))this.activeMatch=undefined;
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
  async prepare(matchId:string,players:readonly CheckpointPlayer[],valid:()=>boolean):Promise<void>{
    if(this.disposed||this.activeMatch||this.pending.size||this.finishing.size||players.length<2||players.length>8||new Set(players.map(p=>p.id)).size!==players.length)
      throw Error('Arena checkpoint is unavailable or another match is preparing');
    if(!valid()||players.some(player=>!player.isValid))throw Error('Player session or arena readiness changed');
    this.activeMatch=matchId;
    this.activePlayers.clear();this.withdrawn.clear();for(const player of players)this.activePlayers.add(player.id);
    try{
      await Promise.all(players.map(player=>new Promise<void>((resolve,reject)=>{
        const entry:Waiting={player,matchId,requestId:this.ports.nonce(),timer:0,sent:false,nearCheckpoint:true,valid,resolve,reject};
        this.pending.set(player.id,entry);
        entry.timer=this.ports.schedule(()=>this.fail(entry,'Arena checkpoint timed out; reserved stakes will be refunded'),this.timeoutTicks);
        player.sendMessage(`§e[Colosseum] Your group is ready. Use the entrance checkpoint within ${Math.ceil(this.timeoutTicks/20)} seconds to accept and confirm your respawn point.`);
      })));
      if(!valid()||players.filter(player=>!this.withdrawn.has(player.id)).some(player=>!this.isHere(player)))throw Error('Return to the arena checkpoint before staging');
    }catch(error){
      for(const entry of [...this.pending.values()])if(entry.matchId===matchId)this.fail(entry,'Match preparation cancelled');
      this.finish(matchId,players.map(player=>player.id));throw error;
    }
  }
  async activate(matchId:string,players:readonly CheckpointPlayer[],valid:()=>boolean):Promise<void>{
    if(this.disposed||this.activeMatch!==matchId||this.pending.size||!valid())throw Error('Arena checkpoint is not ready for staging');
    try{
      await Promise.all(players.filter(player=>!this.withdrawn.has(player.id)).map(player=>new Promise<void>((resolve,reject)=>{
        const entry:Waiting={player,matchId,requestId:this.ports.nonce(),timer:0,sent:true,nearCheckpoint:false,valid,resolve,reject};
        this.pending.set(player.id,entry);
        entry.timer=this.ports.schedule(()=>this.fail(entry,'Arena protection acknowledgement timed out'),100);
        this.ports.defer(()=>{
          if(this.pending.get(player.id)!==entry)return;
          try{if(!valid())throw Error('Arena readiness changed');this.ports.send({version:1,action:'ACTIVATE',playerId:player.id,matchId,requestId:entry.requestId});}
          catch(error){this.fail(entry,String(error));}
        });
      })));
    }catch(error){for(const entry of [...this.pending.values()])if(entry.matchId===matchId)this.fail(entry,'Arena activation cancelled');throw error;}
  }
  async countdown(players:readonly CheckpointPlayer[],valid:()=>boolean):Promise<void>{
    for(let seconds=30;seconds>=1;seconds--){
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
  finish(matchId:string,playerIds:readonly string[]):void {
    let failure:unknown;
    for(const playerId of playerIds)try{
      if([...this.finishing.values()].some(entry=>entry.matchId===matchId&&entry.playerId===playerId))continue;
      const requestId=this.ports.nonce(),entry={matchId,playerId,attempts:0,timer:undefined as number|undefined};this.finishing.set(requestId,entry);
      const send=()=>{
        if(this.disposed||this.finishing.get(requestId)!==entry)return;
        entry.attempts++;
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
