/** Native form icons are resource paths, never live ItemStack renders. */
const ITEM_ICONS:Readonly<Record<string,string>>={
 apple:'textures/items/apple',carrot:'textures/items/carrot',potato:'textures/items/potato',diamond:'textures/items/diamond',emerald:'textures/items/emerald',iron_ingot:'textures/items/iron_ingot',gold_ingot:'textures/items/gold_ingot',coal:'textures/items/coal',stick:'textures/items/stick',paper:'textures/items/paper',book:'textures/items/book_normal',bow:'textures/items/bow_standby',arrow:'textures/items/arrow',
 cobblestone:'textures/blocks/cobblestone',stone:'textures/blocks/stone',dirt:'textures/blocks/dirt',oak_log:'textures/blocks/log_oak',oak_planks:'textures/blocks/planks_oak',sand:'textures/blocks/sand',gravel:'textures/blocks/gravel',glass:'textures/blocks/glass',
};
export function friendlyItemName(id:string):string{return id.replace(/^[^:]+:/,'').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());}
export function itemIcon(id:string):string{return ITEM_ICONS[id.replace(/^minecraft:/,'')]??'textures/items/book_normal';}
/** Full token matching avoids quietly interpreting ambiguous partial item names. */
export function searchItemCatalog(ids:readonly string[],query:string):string[]{
 const normalize=(text:string)=>text.toLowerCase().replace(/^minecraft:/,'').replace(/[_\s-]+/g,' ').trim();
 const wanted=normalize(query);if(!wanted||wanted.length>80)return [];
 const exact=ids.filter(id=>normalize(id)===wanted);if(exact.length)return exact;
 const terms=wanted.split(' ');
 return ids.filter(id=>{const words=normalize(id).split(' ');return terms.every(term=>words.includes(term));});
}
