import {system,world,ScriptEventSource} from '@minecraft/server';

export interface AdvancementCount {done:number;total:number;}
let nextRequest=0;
/** A bounded, read-only request to the pack owning the player records. */
export async function profileProgress(accounts:readonly string[]):Promise<Map<string,AdvancementCount>>{
 const counts=new Map<string,AdvancementCount>();
 if(!accounts.length||accounts.length>4)return counts;
 const pairs=accounts.map(account=>({account,id:world.getDynamicProperty('bedrock_econ:account_binding:'+account)}))
  .filter((p):p is {account:string;id:string}=>typeof p.id==='string'&&p.id.length>0&&p.id.length<=160);
 if(!pairs.length)return counts;
 const players=pairs.map(p=>p.id),request=++nextRequest;
 return new Promise(resolve=>{
  const events=system.afterEvents.scriptEventReceive;
  const finish=()=>{events.unsubscribe(listener);resolve(counts);};
  const listener=events.subscribe(event=>{
   if(event.id!=='economy:profile_progress_reply'||event.sourceType!==ScriptEventSource.Server||event.message.length>2048)return;
   try{
    const reply=JSON.parse(event.message);
    if(reply.request!==request||JSON.stringify(reply.players)!==JSON.stringify(players)||
       !Number.isSafeInteger(reply.total)||reply.total<1||!Array.isArray(reply.counts)||reply.counts.length!==pairs.length||
       !reply.counts.every((n:unknown)=>n===null||typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=reply.total))return;
    pairs.forEach(({account},i)=>{if(reply.counts[i]!==null)counts.set(account,{done:reply.counts[i],total:reply.total});});
    system.clearRun(timer);finish();
   }catch{/* Ignore malformed or stale replies. */}
  },{namespaces:['economy']});
  const timer=system.runTimeout(finish,12);
  try{system.sendScriptEvent('economy:profile_progress_query',JSON.stringify({request,players}));}
  catch{system.clearRun(timer);finish();}
 });
}
