import { BlockTypes, BlockPermutation } from '@minecraft/server';
// Cosmetic lookup only. Never use this key for authorization or for receipts.
function portraitKey(account:string):string {
  let a=2166136261,b=2654435769;
  for(let i=0;i<account.length;i++){
    a=Math.imul(a^account.charCodeAt(i),16777619);
    b=Math.imul(b^account.charCodeAt(account.length-1-i),1540483477);
  }
  return 'ct:portrait_'+(a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');
}
let portraitIndex:Map<string,string|null>|undefined;
const portraitType=(id:string)=>/^ct:[a-z][a-z0-9_]{0,39}_head$/.test(id);
function portrait(account:string):ItemStack{
  try {
    if(!portraitIndex){
      const index=new Map<string,string|null>();
      for(const type of BlockTypes.getAll()){
        if(!portraitType(type.id))continue;
        const tags=BlockPermutation.resolve(type.id).getTags().filter(t=>/^ct:portrait_[a-f0-9]{16}$/.test(t));
        if(tags.length!==1)continue;
        index.set(tags[0],index.has(tags[0])?null:type.id);
      }
      portraitIndex=index;
    }
    const id=portraitIndex.get(portraitKey(account));
    if(id)return new ItemStack(id,1);
  }catch{/* Missing registry or incomplete data pack. The vanilla award still works. */}
  return new ItemStack('minecraft:player_head',1);
}
