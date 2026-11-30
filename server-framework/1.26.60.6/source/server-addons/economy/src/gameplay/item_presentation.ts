import {BLOCK_DIRECT,ECONOMY_ICONS,EXPLICIT_ICONS,ITEM_DIRECT} from './item_icons.generated.js';
export function friendlyItemName(id:string):string{return id.replace(/^[^:]+:/,'').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());}
/**
 * Form button icon for an item: the texture its inventory slot shows, from the generated
 * vanilla table (tools/packaging/item_icons.py). Unknown or modded IDs get no icon,
 * because a wrong icon misleads more than a missing one.
 */
export function itemIcon(id:string):string|undefined{
 if(ECONOMY_ICONS[id])return ECONOMY_ICONS[id];
 if(!/^minecraft:/.test(id)&&id.includes(':'))return undefined;
 const short=id.replace(/^minecraft:/,'');
 if(ITEM_DIRECT.has(short))return `textures/items/${short}`;
 if(BLOCK_DIRECT.has(short))return `textures/blocks/${short}`;
 return EXPLICIT_ICONS[short];
}
/** Full token matching avoids quietly interpreting ambiguous partial item names. */
export function searchItemCatalog(ids:readonly string[],query:string):string[]{
 const normalize=(text:string)=>text.toLowerCase().replace(/^minecraft:/,'').replace(/[_\s-]+/g,' ').trim();
 const wanted=normalize(query);if(!wanted||wanted.length>80)return [];
 const exact=ids.filter(id=>normalize(id)===wanted);if(exact.length)return exact;
 const terms=wanted.split(' ');
 return ids.filter(id=>{const words=normalize(id).split(' ');return terms.every(term=>words.includes(term));});
}
