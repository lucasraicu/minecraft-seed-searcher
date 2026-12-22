// Part B5 automated checks: markers ↔ RP layouts, static JSON UI validation, kill switch and
// coexistence. Client rendering, focus and touch still need the device checklist.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {ActionFormData,FormCancelationReason,MessageFormData,ModalFormData} from '@minecraft/server-ui';
import {world} from './mock_minecraft.js';
import {
 AREAS,CUSTOM_UI_KEY,FOOTER_TAG,GRID_CARDS,LABEL_MAX,LAYOUT_MARKERS,MARKER_PREFIX,SLOT,areaKey,buildCustomConfirm,buildMenu,
 markedTitle,modalTitle,parseMarkedTitle,shopGridEnabled,showConfirm,showMenu,type AreaKey,type LayoutName,type MenuSpec,
 FACT_TAG,ART_TAG,HERO_SLOT,HERO_SECONDARY,buildHero,buildHeroConfirm,showHero,showHeroConfirm,STAT_TAG,BAR_TAG,BAR_STEPS,PROFILE_SLOT,PROFILE_STATS,PROFILE_BARS,barStep,buildProfileCard,showProfileCard,
 SWITCH_OBJECTIVE,SWITCH_PARTICIPANT,syncCustomUiMirror,setCustomUiEnabled,customUiEnabled,
} from '../../src/gameplay/ui/menu.js';
import {handleTransferFlow} from '../../src/gameplay/transfers_ui.js';
import {BANK_CARD_OWNER_PROPERTY} from '../../src/gameplay/bank_access.js';
import {requestConfirmSpec} from '../../src/gameplay/special_requests_ui.js';
import {buildConfirm,menuTitle,TITLE_MAX,wrapText} from '../../src/gameplay/ui/menu.js';

const root=process.cwd(),rpUiDir=resolve(root,'economy_rp/ui'),uiDir=resolve(root,'../../reviews/client-polish-2026-11-30/legacy-economy-ui');
const read=(name:string)=>JSON.parse(readFileSync(resolve(uiDir,name),'utf8'));
const townUi=read('town_ui.json'),spike=read('town_spike.json'),router=read('server_form.json');
/** Vanilla/vendor-provided controls the layouts reference; nothing else outside our namespaces. */
const EXTERNAL=new Set(['server_form.long_form','server_form.custom_form','server_form.long_form_panel','server_form.custom_form_panel',
 'common_dialogs.main_panel_no_buttons','common.scrolling_panel','common_buttons.underline_button']);
const BINDINGS=new Set(['#title_text','#form_text','#form_button_text','#form_button_texture','#form_button_texture_file_system','#form_button_length']);
const PREVIEW='§r§2§a§5§r';

/** Every element of a namespace file, nested controls included, as [name, base, body]. */
function walk(file:any,visit:(name:string,base:string|undefined,body:any,top:boolean)=>void){
 const each=(key:string,body:any,top:boolean)=>{
  const [name,base]=key.split('@');visit(name,base,body,top);
  for(const child of body?.controls??[])for(const [k,v] of Object.entries(child))each(k,v,false);
 };
 for(const [key,body] of Object.entries(file))if(key!=='namespace')each(key,body,true);
}
const defined=(file:any)=>new Set(Object.keys(file).filter(k=>k!=='namespace').map(k=>`${file.namespace}.${k.split('@')[0]}`));
const sources=(body:any)=>(body.bindings??[]).filter((b:any)=>b.binding_type==='view').map((b:any)=>String(b.source_property_name));
const routes=(name:'action_router'|'modal_router')=>townUi[name].controls.map((c:any)=>Object.entries(c)[0]) as [string,any][];

test('the generator reproduces town_ui.json and shares every constant with the helper',()=>{
 const out=JSON.parse(execFileSync(process.execPath,[resolve(root,'tools/town_ui_generate.mjs'),'--check'],{cwd:root,encoding:'utf8'}));
 assert.deepEqual(out.LAYOUTS,LAYOUT_MARKERS);assert.equal(out.FOOTER_TAG,FOOTER_TAG);assert.deepEqual(out.SLOT,SLOT);
 assert.equal(out.GRID_CARDS,GRID_CARDS);assert.equal(out.PREFIX,MARKER_PREFIX);assert.equal(out.PREVIEW,PREVIEW);
 assert.equal(out.FACT_TAG,FACT_TAG);assert.equal(out.ART_TAG,ART_TAG);assert.deepEqual(out.HERO_SLOT,HERO_SLOT);assert.equal(out.HERO_SECONDARY,HERO_SECONDARY);
 assert.equal(out.STAT_TAG,STAT_TAG);assert.equal(out.BAR_TAG,BAR_TAG);assert.deepEqual(out.BAR_STEPS,BAR_STEPS);
 assert.deepEqual(out.PROFILE_SLOT,PROFILE_SLOT);assert.equal(out.PROFILE_STATS,PROFILE_STATS);assert.equal(out.PROFILE_BARS,PROFILE_BARS);
 assert.deepEqual(out.AREAS,Object.fromEntries(Object.entries(AREAS).map(([k,v])=>[k,{token:v.token,icon:v.icon}])));
});

test('every layout marker maps to a frame the RP defines, and markers cannot collide',()=>{
 const all=[...Object.values(LAYOUT_MARKERS),...Object.values(AREAS).map(a=>a.token),FOOTER_TAG,STAT_TAG,ART_TAG,FACT_TAG,...BAR_STEPS];
 assert.equal(new Set(all).size,all.length);
 for(const a of all)for(const b of all)if(a!==b)assert.ok(!a.includes(b),`${a} contains ${b}`);
 for(const marker of Object.values(LAYOUT_MARKERS))assert.ok(marker.startsWith(MARKER_PREFIX));
 for(const other of [PREVIEW,'CUSTOMUI:BA','VCMC',FOOTER_TAG,STAT_TAG,ART_TAG,FACT_TAG,...BAR_STEPS,...Object.values(AREAS).map(a=>a.token)])assert.ok(!other.includes(MARKER_PREFIX));
 for(const other of [PREVIEW,FOOTER_TAG,STAT_TAG,...Object.values(LAYOUT_MARKERS),...Object.values(AREAS).map(a=>a.token)])assert.ok(!other.includes(BAR_TAG),other);
 const names=defined(townUi);
 for(const [layout,marker] of Object.entries(LAYOUT_MARKERS)){
  const table=layout==='modal'?routes('modal_router'):routes('action_router');
  const hits=table.filter(([,body])=>sources(body).some(s=>s===`(not ((#title_text - '${marker}') = #title_text))`));
  assert.equal(hits.length,1,`${layout} needs exactly one route`);
  const [key,body]=hits[0];assert.equal(key,`${layout}@town_ui.frame`);
  const child=body.$child_control as string;
  assert.ok(names.has(child)||EXTERNAL.has(child),`${layout} child ${child} undefined`);
  if(layout==='modal')assert.equal(child,'server_form.custom_form_panel');else assert.equal(child,`town_ui.${layout}_body`);
  assert.ok(layout==='modal'||names.has(child),`${layout} body defined`);
 }
 const header=JSON.stringify(townUi.header);
 for(const [key,area] of Object.entries(AREAS)){
  const icon=townUi.header.controls.find((c:any)=>c.icons).icons.controls.find((c:any)=>c[key])?.[key];
  assert.equal(icon?.texture,area.icon);assert.ok(sources(icon).includes(`(not ((#title_text - '${area.token}') = #title_text))`));
  assert.ok(header.includes(`- '${area.token}')`),`header strips ${key}`);
 }
 for(const marker of Object.values(LAYOUT_MARKERS))assert.ok(header.includes(`- '${marker}')`));
});

test('static JSON UI validation: references, bindings, slots and ui_defs',()=>{
 const files=readdirSync(uiDir).filter(n=>n.endsWith('.json'));
 const listed=read('_ui_defs.json').ui_defs as string[];
 assert.deepEqual([...listed].sort(),files.filter(n=>n!=='_ui_defs.json'&&n!=='server_form.json').map(n=>'ui/'+n).sort());
 for(const n of listed)assert.ok(existsSync(resolve(uiDir,n.replace(/^ui\//,''))));
 const known=new Set([...defined(townUi),...defined(spike)]);
 const resolveRef=(ref:string,where:string)=>{
  const name=ref.replace(/^@/,'');assert.ok(known.has(name)||EXTERNAL.has(name),`${where}: unresolved ${name}`);
 };
 for(const file of [townUi,spike])walk(file,(name,base,body,top)=>{
  const where=`${file.namespace}.${name}`;
  if(base)resolveRef(base,where);
  for(const v of ['$child_control','$title_panel','$scrolling_content'])if(typeof body[v]==='string')resolveRef(body[v],where);
  if(body.factory)resolveRef(body.factory.control_name,where);
  const bound=new Set<string>(['#title_text','#form_text']);
  for(const b of body.bindings??[]){
   if(b.binding_type==='view'){
    for(const v of String(b.source_property_name).match(/#\w+/g)??[])assert.ok(bound.has(v)||BINDINGS.has(v)&&v.startsWith('#title'),`${where}: ${v} not bound`);
    assert.ok(['#visible','#text'].includes(b.target_property_name),`${where}: target ${b.target_property_name}`);
    const src=String(b.source_property_name);assert.equal((src.match(/\(/g)??[]).length,(src.match(/\)/g)??[]).length,`${where}: parentheses`);
    continue;
   }
   if(b.binding_name){assert.ok(BINDINGS.has(b.binding_name),`${where}: unknown binding ${b.binding_name}`);bound.add(b.binding_name);}
   if(b.binding_collection_name!==undefined)assert.equal(b.binding_collection_name,'form_buttons');
  }
  if(body.collection_name!==undefined)assert.equal(body.collection_name,'form_buttons');
  if(typeof body.text==='string'&&body.text.startsWith('#'))assert.ok(body.text==='#text'?(body.bindings??[]).some((b:any)=>b.target_property_name==='#text'):bound.has(body.text),`${where}: text ${body.text}`);
  if(top&&!base)assert.ok(body.type,`${where}: top-level element needs a type`);
 });
 // Fixed slots: footer buttons and grid cards bind the indices the helper writes.
 const slots:Record<string,number[]>={};
 walk(townUi,(name,_base,body)=>{if(body.collection_index!==undefined)(slots[name]??=[]).push(body.collection_index);});
 assert.deepEqual(slots.exit,[SLOT.exit,SLOT.exit,SLOT.exit]);assert.deepEqual(slots.action,[SLOT.action,SLOT.action,SLOT.action]);
 assert.deepEqual(slots.art,[HERO_SLOT.art]);
 assert.deepEqual(Array.from({length:HERO_SECONDARY},(_,i)=>slots[`secondary${i}`]),Array.from({length:HERO_SECONDARY},(_,i)=>[HERO_SLOT.secondary+i]));
 assert.equal(HERO_SLOT.secondary,SLOT.content);assert.equal(HERO_SLOT.art,HERO_SLOT.secondary+HERO_SECONDARY);assert.equal(HERO_SLOT.facts,HERO_SLOT.art+1);
 assert.ok(sources(townUi.row)[0].includes(`'${FACT_TAG}'`),'list rows skip fact rows');
 assert.equal(sources(townUi.list_fact)[0],`(not ((#form_button_text - '${FACT_TAG}') = #form_button_text))`,'list facts show only tagged rows');
 assert.ok(JSON.stringify(townUi.list_fact).includes(`(#form_button_text - '${FACT_TAG}')`),'the tag is stripped from the label');
 assert.ok(sources(townUi.hero_fact)[0].includes(`'${ART_TAG}'`)&&sources(townUi.hero_fact)[0].includes(`'${FOOTER_TAG}'`),'hero facts skip the art and footer slots');
 assert.deepEqual(slots.previous,[SLOT.previous]);assert.deepEqual(slots.next,[SLOT.next]);assert.deepEqual(slots.page,[SLOT.page]);
 assert.deepEqual(slots.card,Array.from({length:GRID_CARDS},(_,i)=>SLOT.content+i));
 assert.deepEqual(slots.stat,Array.from({length:PROFILE_STATS},(_,i)=>PROFILE_SLOT.stats+i));
 assert.deepEqual(slots.bar,Array.from({length:PROFILE_BARS},(_,i)=>PROFILE_SLOT.bars+i));
 assert.equal(PROFILE_SLOT.stats,SLOT.content);assert.equal(PROFILE_SLOT.bars,PROFILE_SLOT.stats+PROFILE_STATS);assert.equal(PROFILE_SLOT.rows,PROFILE_SLOT.bars+PROFILE_BARS);
 // Every bar step has exactly one fill and the label strips every step tag.
 const bar=JSON.stringify(townUi.progress_bar);
 for(const [k,token] of BAR_STEPS.entries()){assert.ok(bar.includes(`- '${token}')`),`label strips step ${k}`);
  const fill=townUi.progress_bar.controls.find((c:any)=>c[`fill${k}`])?.[`fill${k}`];
  if(k===0)assert.equal(fill,undefined);else{assert.equal(fill.size[0],`${k*10}%`);assert.equal(sources(fill)[0],`(not ((#form_button_text - '${token}') = #form_button_text))`);}
 }
 const profileRow=sources(townUi.profile_row)[0];
 for(const tag of [FOOTER_TAG,STAT_TAG,BAR_TAG])assert.ok(profileRow.includes(`'${tag}'`),`profile rows skip ${tag}`);
 // List and fact rows skip tagged footers and empty slots.
 for(const row of [townUi.row,townUi.fact_row])assert.ok(sources(row)[0].includes(`'${FOOTER_TAG}'`));
});

test('coexistence: only the factory entry changes; VCMC, Advancements and unmarked forms keep their route',()=>{
 assert.deepEqual(Object.keys(router).sort(),['main_screen_content/server_form_factory','namespace']);
 assert.equal(router.namespace,'server_form');
 assert.deepEqual(router['main_screen_content/server_form_factory'],{control_ids:{long_form:'@town_ui.action_router',custom_form:'@town_ui.modal_router'}});
 const rpFiles=existsSync(rpUiDir)?readdirSync(rpUiDir):[];
 const hud=JSON.parse(readFileSync(resolve(rpUiDir,'hud_screen.json'),'utf8'));
 const popup='item_name_text_root/item_text_aligner/item_text_control/item_text_label';
 assert.deepEqual(Object.keys(hud),['namespace',popup,'hud_actionbar_text']);
 const bar=hud.hud_actionbar_text;
 assert.equal(bar.anchor_from,'$ct_actionbar_anchor');
 assert.equal(bar.anchor_to,'$ct_actionbar_anchor');
 assert.equal(bar['$ct_actionbar_anchor|default'],'center');
 assert.deepEqual(bar.variables.map((route: any)=>route['$ct_actionbar_anchor']),['bottom_middle','bottom_middle','center']);
 assert.deepEqual(bar.variables.map((route: any)=>route['$ct_actionbar_offset']),[[0,-62],[0,-52],[0,'50%-65px']]);
 assert.equal(hud.namespace,'hud');
 const modification=hud[popup].modifications[0];
 assert.equal(modification.array_name,'bindings');
 assert.equal(modification.operation,'insert_back');
 assert.equal(modification.value[0].target_property_name,'#visible');
 for(const name of ['Server Card','Book of Advancements','Grave Key','Rules Guide'])
   assert.ok(modification.value[0].source_property_name.includes(`(#text - '${name}')`));
 for(const retired of ['_ui_defs.json','server_form.json','town_ui.json','town_spike.json'])assert.ok(!rpFiles.includes(retired),`retired ${retired} must be absent from economy_rp/ui`);
 for(const file of [townUi,spike])for(const key of Object.keys(file)){
  const name=key.split('@')[0];
  assert.ok(!['long_form','custom_form','main_screen_content','server_form_factory'].includes(name)&&!/^(vcmc|ba)_/.test(name),`${file.namespace} redefines ${name}`);
 }
 const [stockAction,stockModal]=[routes('action_router')[0],routes('modal_router')[0]];
 assert.equal(stockAction[0],'existing@server_form.long_form');assert.deepEqual(Object.keys(stockAction[1]),['bindings']);
 assert.equal(sources(stockAction[1])[0],`((((#title_text - '${PREVIEW}') = #title_text) and ((#title_text - 'CUSTOMUI:BA') = #title_text)) and ((#title_text - '${MARKER_PREFIX}') = #title_text))`);
 assert.equal(stockModal[0],'existing@server_form.custom_form');assert.deepEqual(Object.keys(stockModal[1]),['bindings']);
 assert.equal(sources(stockModal[1])[0],`(((#title_text - '${PREVIEW}') = #title_text) and ((#title_text - '${MARKER_PREFIX}') = #title_text))`);
 // The reviewed spike namespace (preview harness) is kept byte-identical.
 const reviewed=resolve(root,'../../reviews/client-polish-2026-11-30/ui-spike/overlay/ui/town_spike.json');
 if(existsSync(reviewed))assert.equal(readFileSync(resolve(uiDir,'town_spike.json'),'utf8'),readFileSync(reviewed,'utf8'));
});

const specs:MenuSpec<string>[]=[
 {area:'Bank',screen:'Teller',exit:'close',summary:{caption:'Available balance',headline:'148 coins'},buttons:[{id:'deposit',label:'Deposit',role:'primary',detail:'Diamonds → coins'},{id:'drop',label:'Close account',role:'destructive'}]},
 {area:'Shop',screen:"Rowan's stall",layout:'grid',pager:{page:0,pages:2},buttons:Array.from({length:6},(_,i)=>({id:'lot'+i,label:'Item '+i,detail:'1 for 5 coins'}))},
 {area:'Shop',screen:'Short page',layout:'grid',pager:{page:1,pages:2},buttons:[{id:'only',label:'Last item'}]},
 {area:'Gravestone',screen:'Recover items',layout:'grid',buttons:[{id:'collect',label:'Collect items',role:'primary'},{id:'s1',label:'Arrows',detail:'32 items'}]},
 {area:'Shop',screen:'Too many',layout:'grid',buttons:Array.from({length:7},(_,i)=>({id:'x'+i,label:'Item '+i}))},
 {area:'Item Requests',screen:'My requests',exit:'none',buttons:[]},
 {area:'Northbank [NTH]',theme:'teams',buttons:[{id:'members',label:'Team members'}]},
];

const TRANSPORT_MARKERS=[MARKER_PREFIX,'§2§9',FOOTER_TAG,FACT_TAG,STAT_TAG,BAR_TAG,ART_TAG];
function assertNoTransportMarkers(text:string,where:string){
 for(const marker of TRANSPORT_MARKERS)assert.ok(!text.includes(marker),`${where} leaked marker ${marker}`);
}

test('Stage 0A stock menu rendering: shared view specs and archived markers work, but all menu builders emit stock forms',()=>{
 for(const spec of specs){
  const {form,ids}=buildMenu(spec,true),f=form as any;
  assert.equal(parseMarkedTitle(f.titleText),undefined,`stock title for ${spec.screen??spec.area}`);
  assertNoTransportMarkers(f.titleText,'menu title');
  for(const b of f.buttons){
   assert.ok(b.text!=='','no empty slot buttons');
   assertNoTransportMarkers(b.text,'menu button');
   assert.ok(typeof b.icon==='string'&&b.icon.startsWith('textures/'),`native icon ${b.icon}`);
  }
  assert.equal(ids.length,f.buttons.length);
 }
 const teller=buildMenu(specs[0],true);
 assert.deepEqual(teller.ids,['deposit','drop','exit']);
 assert.equal((teller.form as any).buttons.at(-1).text,'Close');
 assert.equal((teller.form as any).buttons.at(-1).icon,'textures/ui/cancel');
 const pagerFirst=buildMenu(specs[1],true);
 assert.deepEqual(pagerFirst.ids,['lot0','lot1','lot2','lot3','lot4','lot5','next','exit']);
 assert.equal((pagerFirst.form as any).buttons.at(-1).text,'Back');
 const pagerSecond=buildMenu(specs[2],true);
 assert.deepEqual(pagerSecond.ids,['only','previous','exit']);
 const grave=buildMenu(specs[3],true);
 assert.deepEqual(grave.ids,['collect','s1','exit']);
 assert.equal((grave.form as any).buttons[0].text,'Collect items');
 const confirm=buildCustomConfirm({area:'Confirm transfer',screen:'',lines:['Send 5?'],confirmLabel:'Send coins',facts:[['Recipient','Bob']]});
 assert.ok(confirm.form instanceof MessageFormData);
 assert.equal(confirm.confirmIndex,0);
 assert.equal((confirm.form as any).btn1,'Send coins');
 assert.equal((confirm.form as any).btn2,'Cancel');
 assertNoTransportMarkers((confirm.form as any).titleText,'confirm title');
 assert.equal(modalTitle('Send to Bob','Transfer coins','Send to Bob',undefined,true),'Send to Bob');
 // Shared archive header helpers remain intact for future stages.
 const shown=(t:string)=>[...Object.values(LAYOUT_MARKERS),...Object.values(AREAS).map(a=>a.token)].reduce((s,m)=>s.split(m).join(''),t);
 for(const layout of Object.keys(LAYOUT_MARKERS) as LayoutName[])for(const key of Object.keys(AREAS) as AreaKey[]){
  const visible=shown(markedTitle(layout,'Area','A §cnamed§r screen',key));
  assert.ok(!visible.includes('§2§6')&&!visible.includes('§2§9'));assert.match(visible,/^§6[A-Z &]+§r {2}A named screen$/);
 }
 assert.deepEqual(['Bank','Shop','Item Requests','Royal Bounty Board','Gravestone','Create Team','Player profile','Crown Auction','Imperial Colosseum','Start here']
  .map(a=>areaKey(a)),['bank','market','requests','bounties','grave','teams','profiles','crown','arena','town']);
});

async function withSwitch<T>(on:boolean,run:()=>Promise<T>):Promise<T>{
 const get=world.getDynamicProperty;world.getDynamicProperty=(key:string)=>key===CUSTOM_UI_KEY?on:get(key);
 try{return await run();}finally{world.getDynamicProperty=get;}
}
async function transfer(on:boolean,confirmResponse:any={canceled:false,selection:0}){
 const accounts=new Map<string,any>([['alice',{accountId:'alice',displayName:'Alice',coins:100,revision:2,bankCardActivated:true}],['bob',{accountId:'bob',displayName:'Bob',coins:0,revision:3}]]);
 const calls:any[]=[],shown:{kind:string;title:string;btn1?:string;btn2?:string}[]=[];
 const card={typeId:'economy:bank_card',getDynamicProperty:(key:string)=>key===BANK_CARD_OWNER_PROPERTY?'alice':undefined};
 const player:any={id:'town-ui',name:'Alice',isValid:true,sendMessage:()=>{},getComponent:(n:string)=>n==='minecraft:inventory'?{container:{size:1,getItem:()=>card}}:undefined};
 const platform:any={account:()=>'alice',bank:{canUseTeller:()=>true,cardAllowed:()=>true},engine:{getConfig:()=>({storageBackend:'cow'}),getAccount:(id:string)=>accounts.get(id),
  getLedger:()=>({accounts}),transferCoins:(...args:any[])=>{calls.push(args);return {ok:true,value:{opId:'op',amountCoins:25,senderAvailableCoins:75}};}}};
 const original=[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show];
 ActionFormData.prototype.show=async function(this:any){
  const returningToRecipients=shown.length>0;
  shown.push({kind:'action',title:this.titleText});
  const label=returningToRecipients?'Back':'Bob';
  const index=this.buttons.findIndex((b:any)=>b.text===label);
  assert.ok(index>=0,`Missing ${label} action`);
  return {canceled:false,selection:index} as any;
 };
 ModalFormData.prototype.show=async function(this:any){shown.push({kind:'modal',title:this.titleText});return {canceled:false,formValues:['25']} as any;};
 MessageFormData.prototype.show=async function(this:any){shown.push({kind:'message',title:this.titleText,btn1:this.btn1,btn2:this.btn2});return confirmResponse as any;};
 try{await withSwitch(on,()=>handleTransferFlow(player,platform,'teller'));}
 finally{ActionFormData.prototype.show=original[0] as any;ModalFormData.prototype.show=original[1] as any;MessageFormData.prototype.show=original[2] as any;}
 return {calls,shown};
}

test('old world switch state still renders stock transfer forms with distinct confirm labels and safe cancel/close/busy routing',async()=>{
 for(const worldFlag of [true,false]){
  const {calls,shown}=await transfer(worldFlag,{canceled:false,selection:0});
  assert.deepEqual(shown.map(s=>s.kind),['action','modal','message']);
  for(const s of shown)assertNoTransportMarkers(s.title,'transfer title');
  assert.deepEqual(shown.map(s=>s.title),['Bank · Transfer coins','Send to Bob','Bank · Confirm transfer']);
  assert.equal(shown[2].btn1,'Send 25 coins');assert.equal(shown[2].btn2,'Cancel');
  assert.equal(calls.length,1);
  assert.deepEqual(calls,[['alice','bob',25,'1',{sender:2,recipient:3}]]);
 }
 for(const cancelResp of [{canceled:false,selection:1},{canceled:true,selection:0},{canceled:true,cancelationReason:FormCancelationReason.UserClosed},{canceled:true,cancelationReason:FormCancelationReason.UserBusy}]){
  const {calls,shown}=await transfer(true,cancelResp);
  assert.equal(calls.length,0,'Cancel, close and busy must never send coins');
  assert.deepEqual(shown.map(s=>s.kind),cancelResp.canceled
   ? ['action','modal','message']
   : ['action','modal','message','action']);
 }
 for(const spec of specs){const t=(buildMenu(spec).form as any).titleText as string;assert.ok(!t.includes('§'),t);}
 assert.equal(modalTitle('Send to Bob','Transfer coins','Send to Bob',undefined,false),'Send to Bob');
});

test('confirmations: only explicit button1 confirms; Cancel, closing, stray slots and busy cannot confirm',async()=>{
 for(const [response,expected] of [[{selection:0},'confirmed'],[{selection:1},'cancelled'],[{selection:2},'cancelled'],[{canceled:true,selection:0},'cancelled'],[{canceled:true},'cancelled'],[{canceled:true,cancelationReason:FormCancelationReason.UserBusy},'busy']] as const){
  const original=MessageFormData.prototype.show;MessageFormData.prototype.show=async()=>response as any;
  try{assert.equal(await withSwitch(true,()=>showConfirm({} as any,{area:'Bounties',screen:'Confirm bounty',lines:['x'],confirmLabel:'Pay 11 coins'})),expected);}
  finally{MessageFormData.prototype.show=original;}
 }
 const original=ActionFormData.prototype.show;ActionFormData.prototype.show=async()=>({selection:99}) as any;
 try{assert.deepEqual(await withSwitch(true,()=>showMenu({} as any,{area:'Bank',buttons:[{id:'a',label:'A'}],pager:{page:0,pages:2}})),{kind:'closed'});}
 finally{ActionFormData.prototype.show=original;}
});

test('profile layout: renders stock ActionFormData without markers, keeps facts in body and preserves action/pager/exit ids',()=>{
 assert.deepEqual([barStep(9,16),barStep(36,82),barStep(undefined,16),barStep(5,0),barStep(20,16),barStep(0,10)],[5,4,0,0,10,0]);
 const {form,ids}=buildProfileCard({area:'Player profile',screen:'Rowan',summary:{caption:'Northbank [NTH] · officer',headline:'Top Merchant',note:'Wealth rank #3 · 148 coins'},
  stats:[['Weekly kills','4'],['Glory Elo','1042'],['Best streak','7']],bars:[{label:'Server milestones',done:9,total:16},{label:'Advancements'}],
  rows:['Trophy case','Top Merchant · Week 2026-W47',''],pager:{page:0,pages:2},action:{id:'team',label:'View team profile'}});
 const f=form as any;
 assert.equal(f.titleText,'Player profile · Rowan');
 assertNoTransportMarkers(f.titleText,'profile title');
 assert.match(f.bodyText,/Top Merchant/);
 assert.match(f.bodyText,/Weekly kills.*4/);
 assert.match(f.bodyText,/Server milestones.*9 \/ 16/);
 assert.match(f.bodyText,/Advancements.*Unavailable/);
 assert.match(f.bodyText,/Top Merchant · Week 2026-W47/);
 assertNoTransportMarkers(f.bodyText,'profile body');
 assert.deepEqual(ids,['team','next','exit']);
 assert.deepEqual(f.buttons.map((b:any)=>b.text),['View team profile','Next page','Back']);
 const sparse=buildProfileCard({area:'Team profile',screen:'Northbank',summary:{caption:'x',headline:'y'},stats:[['Team wealth','436 coins']],bars:[],rows:[]});
 assert.deepEqual(sparse.ids,['exit']);
 assert.deepEqual((sparse.form as any).buttons.map((b:any)=>b.text),['Back']);
});

test('profile card results: Back exits, action maps to its id, out-of-range and busy are safe',async()=>{
 const card={area:'Player profile',screen:'Rowan',summary:{caption:'a',headline:'b'},stats:[],bars:[],rows:['Trophy case'],action:{id:'team' as const,label:'View team profile'}};
 for(const [response,want] of [[{selection:0},{kind:'selected',id:'team'}],[{selection:1},{kind:'selected',id:'exit'}],[{selection:99},{kind:'closed'}],[{canceled:true},{kind:'closed'}],[{canceled:true,cancelationReason:FormCancelationReason.UserBusy},{kind:'busy'}]] as const){
  const original=ActionFormData.prototype.show;ActionFormData.prototype.show=async()=>response as any;
  try{assert.deepEqual(await showProfileCard({} as any,card),want);}finally{ActionFormData.prototype.show=original;}
 }
});

test('vendor switch mirror: always stays off and drives economy_ui/custom_menus false at startup; operator switch removed from admin_ui',()=>{
 const scores=new Map<string,number>();let objectives=0;
 const objective={setScore:(p:string,v:number)=>{scores.set(p,v);}};
 const w=world as any,saved=w.scoreboard,savedProp=world.getDynamicProperty(CUSTOM_UI_KEY);
 w.scoreboard={getObjective:(id:string)=>id===SWITCH_OBJECTIVE&&objectives?objective:undefined,addObjective:(id:string)=>{assert.equal(id,SWITCH_OBJECTIVE);objectives++;return objective;}};
 try{
  world.setDynamicProperty(CUSTOM_UI_KEY,true);
  assert.equal(customUiEnabled(),false,'old world switch property cannot enable custom UI');
  assert.equal(shopGridEnabled(),false);
  assert.equal(syncCustomUiMirror(),true);assert.equal(scores.get(SWITCH_PARTICIPANT),0,'startup drives mirror false');assert.equal(objectives,1);
  setCustomUiEnabled(true);assert.equal(customUiEnabled(),false);assert.equal(scores.get(SWITCH_PARTICIPANT),0);assert.equal(objectives,1,'objective reused');
  w.scoreboard={getObjective:()=>{throw Error('unavailable');}};
  assert.equal(syncCustomUiMirror(),false);
 }finally{w.scoreboard=saved;world.setDynamicProperty(CUSTOM_UI_KEY,savedProp);}
 const admin=readFileSync(resolve(root,'src/gameplay/admin_ui.ts'),'utf8'),index=readFileSync(resolve(root,'src/gameplay/index.ts'),'utf8');
 assert.ok(!admin.includes('Enable custom menus')&&!admin.includes('Use stock menus')&&!admin.includes('setCustomUiEnabled'),'operator switch prompt removed from admin_ui');
 assert.match(admin,/\.button\("Close"\);\s*const response=await showAdminFormWithRetry\(player,form\);\s*if\(!response\|\|response\.selection===undefined\|\|response\.selection===12\)return;/);
 assert.match(index,/gameplayStarted = true;\n[^\n]*\n\s*syncCustomUiMirror\(\);/);
});

test('stock profile keeps only reachable stock routing and viewer-only accepted hunts guard',()=>{
 // The stock profile path preserves the single viewer-only private hunts guard with no dead custom-UI routing.
 const source=readFileSync(resolve(root,'src/gameplay/profiles_ui.ts'),'utf8');
 assert.equal(source.includes('customUiEnabled'),false);
 assert.equal(source.includes('showProfileCard'),false);
 assert.equal((source.match(/acceptedHunts/g)??[]).length,1);
 assert.equal((source.match(/viewer===id\?/g)??[]).length,1);
});

test('request confirm: stock buildConfirm and buildCustomConfirm both show max damage and every exact enchantment',()=>{
 const spec=requestConfirmSpec({typeId:'minecraft:diamond_pickaxe',count:1,maxDamage:8,enchantments:{'minecraft:fortune':3}},20,1);
 const stock=(buildConfirm(spec) as any).bodyText as string;
 const custom=(buildCustomConfirm(spec).form as any).bodyText as string;
 for(const text of [stock,custom]){
  assertNoTransportMarkers(text,'request confirm');
  assert.match(text,/8/);assert.match(text,/Fortune 3/);assert.match(text,/Damage no worse than 8/);assert.match(text,/Exact enchantments: Fortune 3/);
 }
 const many=requestConfirmSpec({typeId:'minecraft:diamond_pickaxe',count:1,enchantments:{'minecraft:fortune':3,'minecraft:efficiency':5,'minecraft:unbreaking':3,'minecraft:mending':1}},20,1);
 const manyBody=(buildConfirm(many) as any).bodyText as string;
 for(const name of ['Fortune 3','Efficiency 5','Unbreaking 3','Mending 1'])assert.match(manyBody,new RegExp(name));
 assert.deepEqual(wrapText('aaaa bbbb cccc',9),['aaaa bbbb','cccc']);assert.deepEqual(wrapText('x'.repeat(10),4),['xxxx','xxxx','xx']);assert.deepEqual(wrapText('',5),['']);
});

test('hero layout: stock ActionFormData/MessageFormData without markers; confirm only on explicit selection 0',async()=>{
 const {form,ids}=buildHero({area:'Crown Auction',screen:'Daily Crown Auction',art:'textures/items/book_enchanted',
  summary:{caption:'Day 9 · Today’s lot',headline:'Fortune III Book'},facts:[['Current bid','64 coins'],['Bidding closes','22:00 Chicago']],
  primary:{id:'bid',label:'Review a bid'},secondary:[{id:'peek',label:'Sneak peek'},{id:'more',label:'More'},{id:'extra',label:'Dropped'}],exit:'close'});
 const f=form as any;
 assert.equal(f.titleText,menuTitle('Crown Auction','Daily Crown Auction'));
 assert.equal(Array.from(f.titleText).length,TITLE_MAX);
 assert.ok(f.bodyText.includes('Crown Auction · Daily Crown Auction'));
 assertNoTransportMarkers(f.titleText,'hero title');
 assert.match(f.bodyText,/Fortune III Book/);
 assert.match(f.bodyText,/Current bid.*64 coins/);
 assert.match(f.bodyText,/Bidding closes.*22:00 Chicago/);
 assert.deepEqual(ids,['bid','peek','more','exit']);
 assert.deepEqual(f.buttons.map((b:any)=>b.text),['Review a bid','Sneak peek','More','Close']);
 assert.equal(f.buttons[0].icon,'textures/items/book_enchanted');
 const none=buildHero({area:'Lottery',screen:'x',art:'a',summary:{caption:'c',headline:'h'},facts:[]});
 assert.deepEqual((none.form as any).buttons.map((b:any)=>b.text),['Back']);
 const confirm=buildHeroConfirm({area:'Daily Lottery',screen:'Confirm Daily entries',art:'textures/items/map_empty',summary:{caption:'Daily round 14',headline:'15 coins',note:'Draw 22:00 Chicago'},
  facts:[['Balance after purchase','133 coins']],confirmLabel:'Pay and enter'});
 assert.equal(confirm.confirmIndex,0);
 assert.ok(confirm.form instanceof MessageFormData);
 assert.equal((confirm.form as any).titleText,menuTitle('Daily Lottery','Confirm Daily entries'));
 assert.ok((confirm.form as any).bodyText.includes('Daily Lottery · Confirm Daily entries'));
 assert.match((confirm.form as any).bodyText,/Balance after purchase.*133 coins/);
 assert.equal((confirm.form as any).btn1,'Pay and enter');
 assert.equal((confirm.form as any).btn2,'Cancel');
 assert.throws(()=>buildHeroConfirm({area:'Daily Lottery',screen:'Confirm',art:'textures/items/paper',summary:{caption:'c',headline:'h'},facts:[],confirmLabel:'OK'}),/misleading/);
 for(const [response,want] of [[{selection:0},'confirmed'],[{selection:1},'cancelled'],[{selection:2},'cancelled'],[{canceled:true,selection:0},'cancelled'],[{canceled:true,cancelationReason:FormCancelationReason.UserBusy},'busy']] as const){
  const original=MessageFormData.prototype.show;MessageFormData.prototype.show=async()=>response as any;
  try{assert.equal(await showHeroConfirm({} as any,{area:'Daily Lottery',screen:'Confirm',art:'textures/items/paper',summary:{caption:'c',headline:'h'},facts:[],confirmLabel:'Pay'}),want);}
  finally{MessageFormData.prototype.show=original;}
 }
 const original=ActionFormData.prototype.show;
 try{
  ActionFormData.prototype.show=async()=>({selection:1}) as any;
  assert.deepEqual(await showHero({} as any,{area:'Crown Auction',screen:'s',art:'textures/items/paper',summary:{caption:'c',headline:'h'},facts:[],secondary:[{id:'peek',label:'P'},{id:'more',label:'M'}]}),{kind:'selected',id:'more'});
  ActionFormData.prototype.show=async()=>({selection:2}) as any;
  assert.deepEqual(await showHero({} as any,{area:'Crown Auction',screen:'s',art:'textures/items/paper',summary:{caption:'c',headline:'h'},facts:[],secondary:[{id:'peek',label:'P'},{id:'more',label:'M'}]}),{kind:'selected',id:'exit'});
 }finally{ActionFormData.prototype.show=original;}
});
