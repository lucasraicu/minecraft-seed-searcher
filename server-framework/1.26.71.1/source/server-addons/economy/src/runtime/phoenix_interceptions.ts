import type {PhoenixRecovery} from '../core/phoenix_recovery.js';
/** Synchronous reservation fences later hits; writable flush commits each use
 * before the runtime is allowed to apply its deferred healing/effects. */
export class PhoenixInterceptions {
 private readonly pendingUses=new Map<string,{owner:string;leaseId:number}>();
 constructor(private readonly service:()=>PhoenixRecovery|undefined){}
 pending(entityId:string):boolean {return this.pendingUses.has(entityId);}
 hasPending():boolean {return this.pendingUses.size>0;}
 reserve(entityId:string,owner:string):void {
  const service=this.service(),lease=service?.current(owner);
  if(!service||!lease||!service.authorized(owner)||this.pendingUses.has(entityId))throw Error('Phoenix interception has no current durable arming lease');
  this.pendingUses.set(entityId,{owner,leaseId:lease.id});
 }
 flush(now:number):void {
  const service=this.service();
  for(const [id,use] of this.pendingUses){if(!service)throw Error('Phoenix persistence unavailable');service.consume(use.owner,use.leaseId,now);this.pendingUses.delete(id);}
 }
}
