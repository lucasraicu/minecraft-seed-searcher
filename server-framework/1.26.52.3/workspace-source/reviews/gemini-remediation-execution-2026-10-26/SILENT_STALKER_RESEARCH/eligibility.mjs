// TEST-only desired-state controller. Not imported by released economy code.
const ON='qualification:silent_movement_on',OFF='qualification:silent_movement_off';
const position=value=>value&&typeof value.dimension==='string'&&[value.x,value.y,value.z].every(Number.isFinite);
export function eligible(hunter,targets){
 if(!hunter?.account||!hunter.session||hunter.inArena||!position(hunter.location))return false;
 return targets.some(target=>target?.accepted===true&&target.online===true&&!target.inArena&&target.account!==hunter.account&&
  position(target.location)&&hunter.location.dimension===target.location.dimension&&
  (hunter.location.x-target.location.x)**2+(hunter.location.y-target.location.y)**2+(hunter.location.z-target.location.z)**2<=10000);
}
export class SilentMovementPrototype {
 #states=new Map();
 constructor(send){this.send=send;}
 update(hunter,targets){
  if(!hunter?.account||!hunter.session)throw Error('Authenticated prototype owner/session missing');
  const key=hunter.account,previous=this.#states.get(key),desired=eligible(hunter,targets);
  // A replacement entity must establish OFF even if the old session was idle.
  if(!previous||previous.session!==hunter.session){this.send(hunter,OFF);this.#states.set(key,{session:hunter.session,enabled:false});}
  const current=this.#states.get(key);
  if(current.enabled!==desired){this.send(hunter,desired?ON:OFF);current.enabled=desired;}
  return desired;
 }
 logout(account,session){if(this.#states.get(account)?.session===session)this.#states.delete(account);}
}
