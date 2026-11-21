/** Native-observed falling critical state, including sprinting. Unknown states
 * and alternate movement modes are not proof. */
export interface CriticalState {onGround?:boolean;falling?:boolean;climbing?:boolean;inWater?:boolean;flying?:boolean;gliding?:boolean;sprinting?:boolean;blindness?:boolean;riding?:boolean;velocityY?:number;}
export function qualifiedFallingCritical(state:CriticalState):boolean {
 return state.onGround===false&&state.falling===true&&state.climbing===false&&state.inWater===false&&state.flying===false&&state.gliding===false&&typeof state.sprinting==='boolean'&&state.blindness===false&&state.riding===false&&typeof state.velocityY==='number'&&Number.isFinite(state.velocityY)&&state.velocityY<0;
}
interface Sample {damage:number;tick:number;critical:boolean;}
export class MeleeEvidence {
 private readonly samples=new Map<string,Sample[]>();
 capture(attacker:string,target:string,damage:number,tick:number,state:CriticalState):void {
  if(!Number.isFinite(damage)||damage<=0||!Number.isSafeInteger(tick)||tick<0)return;
  for(const [key,rows] of this.samples){const current=rows.filter(r=>tick>=r.tick&&tick-r.tick<=2);if(current.length)this.samples.set(key,current);else this.samples.delete(key);}
  const key=JSON.stringify([attacker,target]),rows=this.samples.get(key)??[];
  if(rows.length>=8||!this.samples.has(key)&&this.samples.size>=256)return;
  rows.push({damage,tick,critical:qualifiedFallingCritical(state)});this.samples.set(key,rows);
 }
 consume(attacker:string,target:string,damage:number,tick:number):boolean {
  const key=JSON.stringify([attacker,target]),rows=this.samples.get(key)??[],matches=rows.filter(row=>row.damage===damage&&tick>=row.tick&&tick-row.tick<=2);
  if(!matches.length)return false;
  const selected=matches[0],ambiguous=matches.some(row=>row.critical!==selected.critical);
  this.samples.set(key,rows.filter(row=>ambiguous?!matches.includes(row):row!==selected));
  return !ambiguous&&selected.critical;
 }
}
