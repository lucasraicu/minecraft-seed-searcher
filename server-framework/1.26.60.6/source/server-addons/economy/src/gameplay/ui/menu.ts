import type {Player} from '@minecraft/server';
import {ActionFormData,FormCancelationReason,MessageFormData} from '@minecraft/server-ui';

/**
 * The one place Economy menus get their look (STYLE.md). Menu code describes what a
 * screen says and offers; this module decides titles, colours, button order, paging
 * and confirm screens. Part B's custom form UI will change only this module.
 */

/** Colours by meaning. Avoid §0 §1 §8: unreadable on the form background. */
export const TONE={success:'§a',warning:'§6',error:'§c',value:'§e',muted:'§7',text:'§f'} as const;
export type Tone=keyof typeof TONE;
export const WORDS={back:'Back',close:'Close',cancel:'Cancel',next:'Next page',previous:'Previous page'} as const;
/** Rows per page before a list pages. */
export const PAGE_SIZE=8;
/** Longest title that fits the phone form header without clipping. */
export const TITLE_MAX=32;
/** Longest single button line before it wraps awkwardly on a phone. */
export const LABEL_MAX=28;

/** Wrap `text` in a colour and always reset, so the colour can't leak into what follows. */
export function tone(kind:Tone,text:string):string{return `${TONE[kind]}${text}§r`;}
/** Remove § formatting and control characters (player names, item names, sign text). */
export function plain(text:string):string{return text.replace(/§./g,'').replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim();}
/** Shorten to `max` characters with an ellipsis, counting emoji and accents as one. */
export function truncate(text:string,max:number):string{const chars=Array.from(text);return chars.length<=max?text:chars.slice(0,Math.max(1,max-1)).join('')+'…';}
/** "Area · Screen", plain and short. Titles carry no colour (Part B routes on them). */
export function menuTitle(area:string,screen?:string):string{
 const a=plain(area),s=screen?plain(screen):'';
 return truncate(s?`${a} · ${s}`:a,TITLE_MAX);
}

export type ButtonRole='primary'|'secondary'|'destructive';
export interface MenuButton<K extends string=string>{
 id:K;
 /** What pressing it does, e.g. "Collect items", "Discard 12 items". Plain text. */
 label:string;
 role?:ButtonRole;
 /** Optional second line, e.g. "12 coins · 3 left". Shown muted. */
 detail?:string;
 icon?:string;
}
export interface MenuSpec<K extends string=string>{
 area:string;
 screen?:string;
 /** At most 2–3 short lines. Long lists belong on their own screen. */
 body?:readonly string[];
 buttons:readonly MenuButton<K>[];
 /** The last button: Back (default) for sub-screens, Close for top-level menus, or none. */
 exit?:'back'|'close'|'none';
 /** Page controls for a paged list (see paginate). */
 pager?:{page:number;pages:number};
 /** Reserved for Part B layouts; ignored by the stock window. */
 layout?:'list'|'grid';
}
export type MenuId<K extends string>=K|'previous'|'next'|'exit';
export type MenuResult<K extends string>={kind:'selected';id:MenuId<K>}|{kind:'closed'}|{kind:'busy'};

const ROLE_ORDER:Readonly<Record<ButtonRole,number>>={primary:0,secondary:1,destructive:2};

/** Primary first, destructive after everything else, original order otherwise. */
export function orderButtons<K extends string>(buttons:readonly MenuButton<K>[]):MenuButton<K>[]{
 return buttons.map((b,i)=>({b,i})).sort((x,y)=>ROLE_ORDER[x.b.role??'secondary']-ROLE_ORDER[y.b.role??'secondary']||x.i-y.i).map(x=>x.b);
}

export function buttonText(button:MenuButton):string{
 const label=truncate(plain(button.label),LABEL_MAX);
 const head=button.role==='destructive'?tone('error',label):label;
 return button.detail?`${head}\n${tone('muted',truncate(plain(button.detail),LABEL_MAX+8))}`:head;
}

export interface Page<T>{items:T[];page:number;pages:number;hasPrevious:boolean;hasNext:boolean}
/** One page of `items`, with `page` clamped into range. */
export function paginate<T>(items:readonly T[],page:number,size=PAGE_SIZE):Page<T>{
 const pages=Math.max(1,Math.ceil(items.length/size)),p=Math.min(Math.max(0,Math.floor(page)||0),pages-1);
 return {items:items.slice(p*size,p*size+size),page:p,pages,hasPrevious:p>0,hasNext:p<pages-1};
}

/** Build the stock ActionFormData and the id behind each button index. */
export function buildMenu<K extends string>(spec:MenuSpec<K>):{form:ActionFormData;ids:MenuId<K>[]}{
 const form=new ActionFormData().title(menuTitle(spec.area,spec.screen));
 const fullTitle=[spec.area,spec.screen].filter(Boolean).map(t=>plain(t!)).join(' · ');
 const body=[...(Array.from(fullTitle).length>TITLE_MAX?[fullTitle]:[]),...(spec.body??[])];
 if(spec.pager&&spec.pager.pages>1)body.push(tone('muted',`Page ${spec.pager.page+1} of ${spec.pager.pages}`));
 for(const b of spec.buttons){
  const label=plain(b.label),detail=b.detail?plain(b.detail):'';
  if(Array.from(label).length>LABEL_MAX||Array.from(detail).length>LABEL_MAX+8)body.push(detail?`${label} · ${detail}`:label);
 }
 if(body.length)form.body(body.join('\n'));
 const ids:MenuId<K>[]=[];
 for(const b of orderButtons(spec.buttons)){form.button(buttonText(b),b.icon??'textures/items/paper');ids.push(b.id);}
 if(spec.pager&&spec.pager.page>0){form.button(WORDS.previous,'textures/ui/arrow_left');ids.push('previous');}
 if(spec.pager&&spec.pager.page<spec.pager.pages-1){form.button(WORDS.next,'textures/ui/arrow_right');ids.push('next');}
 const exit=spec.exit??'back';
 if(exit!=='none'){form.button(exit==='close'?WORDS.close:WORDS.back,exit==='close'?'textures/ui/cancel':'textures/ui/arrow_left');ids.push('exit');}
 return {form,ids};
}

function cancelKind(response:{canceled?:boolean;cancelationReason?:unknown}):'busy'|'closed'{
 return response.cancelationReason===FormCancelationReason.UserBusy?'busy':'closed';
}

/** Show a menu. Closing the window is {kind:'closed'}; the Back/Close button is id 'exit'. */
export async function showMenu<K extends string>(player:Player,spec:MenuSpec<K>):Promise<MenuResult<K>>{
 const {form,ids}=buildMenu(spec);
 const response=await form.show(player);
 if(response.canceled||response.selection===undefined)return {kind:cancelKind(response)};
 const id=ids[response.selection];
 return id===undefined?{kind:'closed'}:{kind:'selected',id};
}

export interface ConfirmSpec{
 area:string;
 /** What is being confirmed, e.g. "Confirm transfer". */
 screen:string;
 /** Facts the player needs: amounts, recipient, balance after, what can't be undone. */
 lines:readonly string[];
 /** Says exactly what happens, e.g. "Send 50 coins". Never "OK" or "Yes". */
 confirmLabel:string;
 cancelLabel?:string;
 destructive?:boolean;
}
export function buildConfirm(spec:ConfirmSpec):MessageFormData{
 const fullTitle=[spec.area,spec.screen].filter(Boolean).map(t=>plain(t!)).join(' · ');
 const action=plain(spec.confirmLabel),cancel=plain(spec.cancelLabel??WORDS.cancel);
 const label=truncate(action,LABEL_MAX),cancelLabel=truncate(cancel,LABEL_MAX);
 const lines=[...(Array.from(fullTitle).length>TITLE_MAX?[fullTitle]:[]),...spec.lines];
 if(label!==action)lines.push(action);
 if(cancelLabel!==cancel)lines.push(cancel);
 return new MessageFormData().title(menuTitle(spec.area,spec.screen)).body(lines.join('\n'))
  .button1(spec.destructive?tone('error',label):label).button2(cancelLabel);
}
/** Only an explicit press of the confirm button confirms. Closing or Cancel cancels. */
export async function showConfirm(player:Player,spec:ConfirmSpec):Promise<'confirmed'|'cancelled'|'busy'>{
 const response=await buildConfirm(spec).show(player);
 if(response.canceled||response.selection===undefined)return cancelKind(response)==='busy'?'busy':'cancelled';
 return response.selection===0?'confirmed':'cancelled';
}
