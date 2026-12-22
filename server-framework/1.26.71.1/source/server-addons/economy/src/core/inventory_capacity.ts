/** Read-only simulation of a complete checkout. Each input is a real native
 * stack; callers supply native stackability, including opaque metadata. */
export interface CapacityItemPort<T> {amount(item:T):number;maximum(item:T):number;stackable(left:T,right:T):boolean;}
export function canFitCheckout<T>(slots:readonly (T|undefined)[],deliveries:readonly T[],port:CapacityItemPort<T>):boolean {
 if(slots.length<1||slots.length>256||deliveries.length<1||deliveries.length>96)return false;
 try{
  const valid=(count:number,max:number)=>Number.isSafeInteger(max)&&max>=1&&max<=255&&Number.isSafeInteger(count)&&count>=1&&count<=max;
  const virtual:Array<{item:T;count:number;max:number}|undefined>=slots.map(item=>{if(item===undefined)return undefined;const count=port.amount(item),max=port.maximum(item);if(!valid(count,max))throw Error('Invalid inventory stack');return {item,count,max};});
  for(const item of deliveries){
   const max=port.maximum(item);let remaining=port.amount(item);if(!valid(remaining,max))return false;
   for(const slot of virtual){
    if(!slot||slot.max!==max||slot.count>=max||!port.stackable(slot.item,item))continue;
    const moved=Math.min(remaining,max-slot.count);slot.count+=moved;remaining-=moved;if(!remaining)break;
   }
   if(remaining){const empty=virtual.findIndex(slot=>slot===undefined);if(empty<0)return false;virtual[empty]={item,count:remaining,max};}
  }
  return true;
 }catch{return false;}
}
