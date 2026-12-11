import type {EconomyPlatform} from './types.js';
/** All authorization and native selection must be refreshed inside action after
 * the asynchronous recall, before the synchronous financial commit. */
export async function withListingStock<T>(platform:EconomyPlatform,stall:string,guard:()=>void,action:()=>T):Promise<T>{
 if(platform.listingShelves)return platform.listingShelves.withStockReady(stall,guard,action);
 guard();return action();
}

export async function withNewListing<T>(platform:EconomyPlatform,stall:string,guard:()=>void,action:()=>T):Promise<T>{
 if(platform.listingShelves)return platform.listingShelves.withStockReady(stall,guard,action,true);
 guard();return action();
}
