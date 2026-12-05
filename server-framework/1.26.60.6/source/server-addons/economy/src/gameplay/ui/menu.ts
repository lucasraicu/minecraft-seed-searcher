import {world,type Player} from '@minecraft/server';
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
 /** Custom UI only: 'grid' shows up to six item cards; ignored by the stock window. */
 layout?:'list'|'grid';
 /** Custom UI only: side panel text. Without it the side panel shows `body`. */
 summary?:Summary;
 /** Custom UI only: header area when the title alone doesn't name it (see areaKey). */
 theme?:AreaKey;
 /** Custom UI only: display-only label/value rows under the list rows. Stock uses `body`. */
 facts?:readonly (readonly [string,string])[];
}
export type MenuId<K extends string>=K|'previous'|'next'|'exit';
export type MenuResult<K extends string>={kind:'selected';id:MenuId<K>}|{kind:'closed'}|{kind:'busy'};

/**
 * Stage 0A stock-only mode: Economy's custom JSON-UI overlays are retired from the RP, so all
 * normal menus, confirmations, modals, profiles and hero screens render as supported stock forms
 * even on worlds with a previously saved switch property.
 */
export const CUSTOM_UI_KEY='economy:shop_grid_v1';
export const SHOP_GRID_KEY=CUSTOM_UI_KEY;
export const customUiEnabled=()=>false;
export const shopGridEnabled=customUiEnabled;
/**
 * Script dynamic properties are private to a pack, so vendor packs (Grave, Land Claim) read a
 * world scoreboard mirror instead: objective SWITCH_OBJECTIVE, fake player SWITCH_PARTICIPANT,
 * 1 = on, 0 = off. Economy drives it false (0) at startup so old vendor packs stay stock.
 */
export const SWITCH_OBJECTIVE='economy_ui';
export const SWITCH_PARTICIPANT='custom_menus';
/** Drive the legacy scoreboard mirror false (0). Returns false when the scoreboard is unavailable. */
export function syncCustomUiMirror(_on=false):boolean{
 try{
  const board=world.scoreboard;
  const objective=board.getObjective(SWITCH_OBJECTIVE)??board.addObjective(SWITCH_OBJECTIVE,'Custom menus');
  objective.setScore(SWITCH_PARTICIPANT,0);
  return true;
 }catch{return false;}
}
/** Legacy operator toggle API retained for compatibility; always keeps custom UI disabled. */
export function setCustomUiEnabled(_on:boolean):void{
 try{world.setDynamicProperty(CUSTOM_UI_KEY,false);}catch{}
 syncCustomUiMirror(false);
}

/**
 * Invisible title markers. Each names a layout defined in economy_rp/ui/town_ui.json. They all
 * start with MARKER_PREFIX, which JSON UI uses to keep marked forms away from the stock route.
 * The review spike uses §r§2§a§5§r and Advancements uses CUSTOMUI:BA; neither starts with the prefix.
 */
export const MARKER_PREFIX='§r§2§6';
export const LAYOUT_MARKERS={grid:'§r§2§6§a§r',list:'§r§2§6§b§r',confirm:'§r§2§6§c§r',modal:'§r§2§6§d§r',profile:'§r§2§6§e§r',hero:'§r§2§6§f§r'} as const;
export type LayoutName=keyof typeof LAYOUT_MARKERS;
/** Header icon and caption per add-on area. The token follows the layout marker in the title. */
export const AREAS={
 bank:{token:'§r§2§9§a§r',caption:'Central Bank',icon:'textures/items/gold_ingot'},
 market:{token:'§r§2§9§b§r',caption:'Market',icon:'textures/items/emerald'},
 requests:{token:'§r§2§9§c§r',caption:'Item Requests',icon:'textures/items/map_empty'},
 bounties:{token:'§r§2§9§d§r',caption:'Bounties',icon:'textures/items/compass_item'},
 grave:{token:'§r§2§9§e§r',caption:'Gravestone',icon:'textures/blocks/chest_front'},
 teams:{token:'§r§2§9§f§r',caption:'Teams',icon:'textures/items/paper'},
 profiles:{token:'§r§2§9§1§r',caption:'Profiles',icon:'textures/items/book_written'},
 crown:{token:'§r§2§9§3§r',caption:'Crown & Lottery',icon:'textures/items/gold_nugget'},
 arena:{token:'§r§2§9§4§r',caption:'Colosseum',icon:'textures/items/gold_sword'},
 town:{token:'§r§2§9§5§r',caption:'Central Town',icon:'textures/items/book_normal'},
 claims:{token:'§r§2§9§6§r',caption:'Land Claim',icon:'textures/items/map_filled'},
} as const;
export type AreaKey=keyof typeof AREAS;
/** Footer buttons carry this tag so list and fact rows can skip them. */
export const FOOTER_TAG='§r§2§7§r';
/** Display-only fact rows in the list layout carry this tag (MenuSpec.facts). */
export const FACT_TAG='§r§2§5§r';
/** Fixed button indices in every custom action layout. Content starts at SLOT.content. */
export const SLOT={exit:0,previous:1,next:2,page:3,action:4,content:5} as const;
/** Cards on one grid page; a grid with more falls back to the list layout. */
export const GRID_CARDS=6;
/** Longest header title in the custom frame. */
export const HEADER_MAX=40;

const AREA_RULES:readonly [AreaKey,RegExp][]=[
 ['profiles',/profile|hall of fame|trophies/],['requests',/request/],['bounties',/bount|wanted|target:/],['grave',/grave/],
 ['teams',/team/],['crown',/crown|auction|lottery|lot\b/],['arena',/colosseum|arena|gladiator|slayer|glory|elo|wager/],
 ['market',/shop|stall|market|listing|restock|stock|delist|reprice|shelf/],
 ['bank',/bank|teller|transfer|deposit|withdraw|earnings|card|coins|recover|wealth|diamond/],
];
/** Which area's icon and caption a screen shows. Unknown areas use the town header. */
export function areaKey(area:string,screen?:string):AreaKey{
 const text=plain(`${area} ${screen??''}`).toLowerCase();
 return AREA_RULES.find(([,rule])=>rule.test(text))?.[0]??'town';
}
/** Marked title: layout marker, area token, then the visible "CAPTION  Screen" header. */
export function markedTitle(layout:LayoutName,area:string,screen?:string,key:AreaKey=areaKey(area,screen)):string{
 const name=truncate(plain(screen||area),HEADER_MAX);
 return `${LAYOUT_MARKERS[layout]}${AREAS[key].token}${tone('warning',AREAS[key].caption.toUpperCase())}  ${name}`;
}
/** True when `title` starts with one of our layout markers followed by an area token. */
export function parseMarkedTitle(title:string):{layout:LayoutName;area:AreaKey}|undefined{
 const layout=(Object.keys(LAYOUT_MARKERS) as LayoutName[]).find(name=>title.startsWith(LAYOUT_MARKERS[name]));
 if(!layout)return undefined;
 const rest=title.slice(LAYOUT_MARKERS[layout].length);
 const area=(Object.keys(AREAS) as AreaKey[]).find(key=>rest.startsWith(AREAS[key].token));
 return area?{layout,area}:undefined;
}
/**
 * Title for a ModalFormData. Always returns the stock title without transport markers.
 */
export function modalTitle(stockTitle:string,_area?:string,_screen?:string,_theme?:AreaKey,_custom=false):string{
 return stockTitle;
}
/** Side panel of a custom layout: muted caption, highlighted headline, short note. */
export interface Summary{caption:string;headline:string;note?:string}
function summaryLines(summary:Summary):string[]{
 return [plain(summary.caption),tone('value',plain(summary.headline)),...(summary.note?[plain(summary.note)]:[])].filter(Boolean);
}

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
export function buildMenu<K extends string>(spec:MenuSpec<K>,_custom=false):{form:ActionFormData;ids:MenuId<K>[]}{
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

/** Grid card text: name, then the price or count line in the value colour. */
export function cardText(button:MenuButton):string{
 const label=truncate(plain(button.label),LABEL_MAX);
 return button.detail?`${label}\n${tone('value',truncate(plain(button.detail),LABEL_MAX))}`:label;
}

function cancelKind(response:{canceled?:boolean;cancelationReason?:unknown}):'busy'|'closed'{
 return response.cancelationReason===FormCancelationReason.UserBusy||response.cancelationReason==='UserBusy'?'busy':'closed';
}

/** Show a stock menu. Closing the window is {kind:'closed'}; the Back/Close button is id 'exit'. */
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
 /** Custom UI only: side panel (e.g. "Send to Rowan" / "50 coins"). Stock uses `lines`. */
 summary?:Summary;
 /** Custom UI only: label/value rows (recipient, fee, balance after). Stock uses `lines`. */
 facts?:readonly (readonly [string,string])[];
 /** Custom UI only: header area when the title alone doesn't name it (see areaKey). */
 theme?:AreaKey;
}
const AMBIGUOUS_CONFIRM_LABELS=new Set(['ok','yes','no','cancel','close']);
export function buildConfirm(spec:ConfirmSpec):MessageFormData{
 const fullTitle=[spec.area,spec.screen].filter(Boolean).map(t=>plain(t!)).join(' · ');
 const action=plain(spec.confirmLabel),cancel=plain(spec.cancelLabel??WORDS.cancel);
 if(!action||!cancel)throw Error('Confirmation buttons must have non-empty labels');
 const label=truncate(action,LABEL_MAX),cancelLabel=truncate(cancel,LABEL_MAX);
 if(action.toLocaleLowerCase()===cancel.toLocaleLowerCase()||label.toLocaleLowerCase()===cancelLabel.toLocaleLowerCase()){
  throw Error(`Confirmation labels must be distinct: "${label}" vs "${cancelLabel}"`);
 }
 if(AMBIGUOUS_CONFIRM_LABELS.has(action.toLocaleLowerCase())){
  throw Error(`Confirmation action label "${action}" is misleading; name the specific action`);
 }
 const lines=[...(Array.from(fullTitle).length>TITLE_MAX?[fullTitle]:[]),...spec.lines];
 if(label!==action)lines.push(action);
 if(cancelLabel!==cancel)lines.push(cancel);
 return new MessageFormData().title(menuTitle(spec.area,spec.screen)).body(lines.join('\n'))
  .button1(spec.destructive?tone('error',label):label).button2(cancelLabel);
}
/** Stock confirmation builder retained for legacy callers; never emits a custom form. */
export function buildCustomConfirm(spec:ConfirmSpec):{form:MessageFormData;confirmIndex:number}{
 return {form:buildConfirm(spec),confirmIndex:0};
}
/** Split text into lines of at most `max` characters, at spaces where possible. */
export function wrapText(text:string,max:number):string[]{
 const lines:string[]=[];let line='';
 for(const word of text.split(' ')){
  const candidate=line?`${line} ${word}`:word;
  if(Array.from(candidate).length<=max){line=candidate;continue;}
  if(line)lines.push(line);
  let rest=Array.from(word);
  while(rest.length>max){lines.push(rest.slice(0,max).join(''));rest=rest.slice(max);}
  line=rest.join('');
 }
 if(line||!lines.length)lines.push(line);
 return lines;
}
/** Only an explicit press of the confirm button (button1 / selection 0) confirms. Closing, busy or Cancel cannot send. */
export async function showConfirm(player:Player,spec:ConfirmSpec):Promise<'confirmed'|'cancelled'|'busy'>{
 const response=await buildConfirm(spec).show(player);
 if(response.canceled||response.selection===undefined)return cancelKind(response)==='busy'?'busy':'cancelled';
 return response.selection===0?'confirmed':'cancelled';
}

/**
 * Profile layout (custom UI only): stat cards, progress bars and a trophy case. Fixed slots after
 * the shared footer: three stat cards, two progress bars, then display-only rows. Stats and bars
 * carry tags so the row list skips them; a bar's tag also names its fill in tenths.
 */
export const STAT_TAG='§r§2§8§r';
export const BAR_TAG='§r§2§3';
export const BAR_STEPS=Array.from({length:11},(_,k)=>`${BAR_TAG}§${'0123456789a'[k]}§r`);
export const PROFILE_SLOT={stats:5,bars:8,rows:10} as const;
export const PROFILE_STATS=3;
export const PROFILE_BARS=2;
/** Rows of the trophy case per page. */
export const PROFILE_ROWS=8;
export interface ProfileBar{label:string;done?:number;total?:number}
export interface ProfileCard<K extends string=string>{
 area:string;
 screen:string;
 theme?:AreaKey;
 summary:Summary;
 stats:readonly (readonly [string,string])[];
 bars:readonly ProfileBar[];
 /** Display-only rows (trophy case, then details), already paged by the caller. */
 rows:readonly string[];
 pager?:{page:number;pages:number};
 /** Footer action, e.g. "View team profile". */
 action?:{id:K;label:string};
}
/** Tenths of a bar to fill; unknown or empty totals show an empty bar. */
export function barStep(done:number|undefined,total:number|undefined):number{
 if(done===undefined||!total||total<=0)return 0;
 return Math.min(10,Math.max(0,Math.floor(10*done/total)));
}
export function buildProfileCard<K extends string>(card:ProfileCard<K>):{form:ActionFormData;ids:MenuId<K>[]}{
 const body=[
  ...summaryLines(card.summary),
  ...card.stats.map(([label,value])=>`${tone('muted',plain(label))}: ${plain(value)}`),
  ...card.bars.map(bar=>`${tone('muted',plain(bar.label))}: ${bar.done===undefined||bar.total===undefined?'Unavailable':`${bar.done} / ${bar.total}`}`),
  ...card.rows.filter(row=>plain(row)),
 ];
 return buildMenu({
  area:card.area,
  screen:card.screen,
  body,
  buttons:card.action?[{id:card.action.id,label:card.action.label,icon:'textures/items/book_normal'}]:[],
  pager:card.pager,
  exit:'back',
 });
}
export async function showProfileCard<K extends string>(player:Player,card:ProfileCard<K>):Promise<MenuResult<K>>{
 const {form,ids}=buildProfileCard(card);
 const response=await form.show(player);
 if(response.canceled||response.selection===undefined)return {kind:cancelKind(response)};
 const id=ids[response.selection];
 return id===undefined?{kind:'closed'}:{kind:'selected',id};
}

/**
 * Hero layout spec (kept for shared view specs). Stage 0A renders hero screens and confirmations
 * through stock ActionFormData / MessageFormData without transport markers.
 */
export const ART_TAG='§r§2§4§r';
export const HERO_SLOT={secondary:5,art:7,facts:8} as const;
export const HERO_SECONDARY=2;
export interface HeroSpec<K extends string=string>{
 area:string;
 screen:string;
 theme?:AreaKey;
 /** Texture path for the large art, e.g. textures/items/gold_ingot. */
 art:string;
 summary:Summary;
 /** Label/value rows; a third `true` highlights the key figure (value colour). */
 facts:readonly (readonly [string,string]|readonly [string,string,boolean])[];
 primary?:{id:K;label:string};
 secondary?:readonly {id:K;label:string}[];
 exit?:'back'|'close';
}
export function buildHero<K extends string>(spec:HeroSpec<K>):{form:ActionFormData;ids:MenuId<K>[]}{
 const body=[
  ...summaryLines(spec.summary),
  ...spec.facts.map(([label,value,key])=>`${tone('muted',plain(label))}: ${key?tone('value',plain(value)):plain(value)}`),
 ];
 const artIcon=spec.art.startsWith('textures/')?spec.art:'textures/items/paper';
 const buttons:MenuButton<K>[]=[
  ...(spec.primary?[{id:spec.primary.id,label:spec.primary.label,role:'primary' as const,icon:artIcon}]:[]),
  ...(spec.secondary??[]).slice(0,HERO_SECONDARY).map(b=>({id:b.id,label:b.label,icon:'textures/items/paper'})),
 ];
 return buildMenu({
  area:spec.area,
  screen:spec.screen,
  body,
  buttons,
  exit:spec.exit??'back',
 });
}
export async function showHero<K extends string>(player:Player,spec:HeroSpec<K>):Promise<MenuResult<K>>{
 const {form,ids}=buildHero(spec);
 const response=await form.show(player);
 if(response.canceled||response.selection===undefined)return {kind:cancelKind(response)};
 const id=ids[response.selection];
 return id===undefined?{kind:'closed'}:{kind:'selected',id};
}
function heroConfirmSpec(spec:Omit<HeroSpec,'primary'|'secondary'|'exit'>&{confirmLabel:string;cancelLabel?:string}):ConfirmSpec{
 return {
  area:spec.area,
  screen:spec.screen,
  theme:spec.theme,
  lines:[
   ...summaryLines(spec.summary),
   ...spec.facts.map(([label,value,key])=>`${plain(label)}: ${key?tone('value',plain(value)):plain(value)}`),
  ],
  confirmLabel:spec.confirmLabel,
  cancelLabel:spec.cancelLabel,
 };
}
/** Stock confirmation dialog for hero flows; selection 0 confirms and Cancel cannot confirm. */
export function buildHeroConfirm(spec:Omit<HeroSpec,'primary'|'secondary'|'exit'>&{confirmLabel:string;cancelLabel?:string}):{form:MessageFormData;confirmIndex:number}{
 return {form:buildConfirm(heroConfirmSpec(spec)),confirmIndex:0};
}
export async function showHeroConfirm(player:Player,spec:Parameters<typeof buildHeroConfirm>[0]):Promise<'confirmed'|'cancelled'|'busy'>{
 return showConfirm(player,heroConfirmSpec(spec));
}
