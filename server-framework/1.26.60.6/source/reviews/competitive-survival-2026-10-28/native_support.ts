/** Review-only helpers. These never select a live world or bypass a native run grant. */
import {system} from '@minecraft/server';
import type {StoragePort} from '../../server-addons/economy/src/core/ports.js';
import {WorldStoragePort} from '../../server-addons/economy/src/runtime/storage.js';
export const wait=(ticks:number)=>new Promise<void>(resolve=>system.runTimeout(resolve,ticks));
export function assert(value:unknown,message:string):asserts value {if(!value)throw Error(message);}
/** Independent fault cases use the real native persistence adapter, with an
 * explicit test namespace so a deliberately fenced fixture cannot contaminate
 * the shared acceptance economy. No in-memory replacement financial database. */
export class QualificationStorage implements StoragePort {
 private readonly native=new WorldStoragePort();
 private readonly prefix:string;
 constructor(scope:string){assert(/^[-a-z0-9_]{1,48}$/.test(scope),'Invalid qualification storage scope');this.prefix=`qualification_${scope}:`;}
 loadShard(key:string):string|null{return this.native.loadShard(this.prefix+key);}
 saveShard(key:string,data:string):void{this.native.saveShard(this.prefix+key,data);}
 deleteShard(key:string):void{this.native.deleteShard(this.prefix+key);}
 listShardKeys(prefix=''):string[]{return this.native.listShardKeys(this.prefix+prefix).map(key=>key.slice(this.prefix.length));}
}
