import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData,FormCancelationReason} from '@minecraft/server-ui';
import {world} from './mock_minecraft.js';
import {buildMenu,buildConfirm,showMenu,showConfirm,showProfileCard,showHero,showHeroConfirm,modalTitle,customUiEnabled,CUSTOM_UI_KEY,MARKER_PREFIX,FOOTER_TAG,FACT_TAG,STAT_TAG,BAR_TAG,ART_TAG,menuTitle,orderButtons,paginate,plain,tone,truncate,buttonText,TITLE_MAX,LABEL_MAX} from '../../src/gameplay/ui/menu.js';

test('titles are "Area · Screen", plain, and fit a phone header',()=>{
 assert.equal(menuTitle('Gravestone','Recover'),'Gravestone · Recover');
 assert.equal(menuTitle('§6Bank'),'Bank');
 const long=menuTitle('Central Bank Administration','Pending Quarantined Incidents');
 assert.equal(Array.from(long).length,TITLE_MAX);assert(long.endsWith('…'));
});

test('text helpers strip formatting, truncate by character and always reset colour',()=>{
 assert.equal(plain('§cBad\u0000 name§r'),'Bad name');
 assert.equal(truncate('Diamond Sword of Doom',10),'Diamond S…');
 assert.equal(truncate('🗡️🗡️🗡️',2).length>0,true);
 assert.equal(tone('error','No'),'§cNo§r');
});

test('buttons: primary first, destructive last before exit, Back always at the end',()=>{
 const {form,ids}=buildMenu({area:'Gravestone',screen:'Recover',body:['Your items from 14:32.'],buttons:[
  {id:'discard',label:'Remove gravestone',role:'destructive'},
  {id:'view',label:'View contents (23)'},
  {id:'collect',label:'Collect items',role:'primary'},
 ]});
 assert.deepEqual(ids,['collect','view','discard','exit']);
 const f=form as any;
 assert.deepEqual(f.buttons.map((b:any)=>b.text),['Collect items','View contents (23)','§cRemove gravestone§r','Back']);
 assert.equal(f.titleText,'Gravestone · Recover');
});

test('top-level menus end with Close; exit can be omitted',()=>{
 assert.deepEqual(buildMenu({area:'Bank',buttons:[{id:'a',label:'Deposit'}],exit:'close'}).ids,['a','exit']);
 assert.equal((buildMenu({area:'Bank',buttons:[{id:'a',label:'Deposit'}],exit:'close'}).form as any).buttons.at(-1).text,'Close');
 assert.deepEqual(buildMenu({area:'Bank',buttons:[{id:'a',label:'Deposit'}],exit:'none'}).ids,['a']);
});

test('paging clamps the page and adds only the controls that apply',()=>{
 const items=Array.from({length:19},(_,i)=>i);
 assert.deepEqual(paginate(items,0),{items:[0,1,2,3,4,5,6,7],page:0,pages:3,hasPrevious:false,hasNext:true});
 assert.equal(paginate(items,99).page,2);assert.deepEqual(paginate(items,99).items,[16,17,18]);
 assert.equal(paginate([],5).pages,1);
 const first=buildMenu({area:'Requests',buttons:[{id:'r1',label:'Diamond ×3'}],pager:{page:0,pages:3}});
 assert.deepEqual(first.ids,['r1','next','exit']);
 assert.match((first.form as any).bodyText,/Page 1 of 3/);
 assert.deepEqual(buildMenu({area:'Requests',buttons:[],pager:{page:1,pages:3}}).ids,['previous','next','exit']);
});

test('long labels and details are shortened and their formatting removed',()=>{
 const text=buttonText({id:'x',label:'§kA very long custom item name that keeps going',detail:'§e12 coins · 3 left'});
 const [head,detail]=text.split('\n');
 assert(Array.from(head).length<=28&&head.endsWith('…'));
 assert.equal(detail,'§712 coins · 3 left§r');
 assert.deepEqual(orderButtons([{id:'a',label:'a',role:'destructive'},{id:'b',label:'b'}]).map(b=>b.id),['b','a']);
});

test('showMenu maps selections, window close and busy players',async()=>{
 const original=ActionFormData.prototype.show;
 try{
  (ActionFormData.prototype as any).show=async()=>({selection:1});
  assert.deepEqual(await showMenu({} as any,{area:'A',buttons:[{id:'one',label:'One'},{id:'two',label:'Two'}]}),{kind:'selected',id:'two'});
  (ActionFormData.prototype as any).show=async()=>({canceled:true,cancelationReason:FormCancelationReason.UserClosed});
  assert.deepEqual(await showMenu({} as any,{area:'A',buttons:[]}),{kind:'closed'});
  (ActionFormData.prototype as any).show=async()=>({canceled:true,cancelationReason:FormCancelationReason.UserBusy});
  assert.deepEqual(await showMenu({} as any,{area:'A',buttons:[]}),{kind:'busy'});
 }finally{ActionFormData.prototype.show=original;}
});

test('confirm screens state the action and only an explicit press confirms',async()=>{
 const form=buildConfirm({area:'Bank',screen:'Confirm transfer',lines:['Send 50 coins to Steve?','Your balance after: 120 coins'],confirmLabel:'Send 50 coins'}) as any;
 assert.equal(form.titleText,'Bank · Confirm transfer');assert.equal(form.btn1,'Send 50 coins');assert.equal(form.btn2,'Cancel');
 assert.equal((buildConfirm({area:'Grave',screen:'Discard',lines:[],confirmLabel:'Discard 12 items',destructive:true}) as any).btn1,'§cDiscard 12 items§r');
 const original=MessageFormData.prototype.show;
 try{
  for(const [response,want] of [[{selection:0},'confirmed'],[{selection:1},'cancelled'],[{canceled:true},'cancelled'],[{canceled:true,cancelationReason:FormCancelationReason.UserBusy},'busy']] as const){
   (MessageFormData.prototype as any).show=async()=>response;
   assert.equal(await showConfirm({} as any,{area:'A',screen:'B',lines:[],confirmLabel:'Do it'}),want);
  }
 }finally{MessageFormData.prototype.show=original;}
});

import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
test('house style holds across Economy menus: plain titles, no unreadable colours, input-neutral wording',()=>{
 const dir=join(process.cwd(),'src/gameplay'),problems:string[]=[];
 for(const name of readdirSync(dir).filter(n=>n.endsWith('.ts'))){
  readFileSync(join(dir,name),'utf8').split('\n').forEach((line,i)=>{
   const at=`${name}:${i+1}`;
   if(/\.title\(\s*["'`]§/.test(line))problems.push(`${at} coloured title`);
   if(/["'`][^"'`\n]*§[018][^"'`\n]*["'`]/.test(line))problems.push(`${at} dark text (§0/§1/§8)`);
   if(/["'`][^"'`\n]*\b(Tap|Right-click|Left-click)\b[^"'`\n]*["'`]/.test(line))problems.push(`${at} touch/mouse-only wording`);
  });
 }
 assert.deepEqual(problems,[]);
});

test('player copy uses Server Card and separates quantities from surrounding words',()=>{
 const problems:string[]=[];
 const glued=/\b(?:up to|for|until|needs|keep|and|last|every|all|at|saturday|enter|within|from|to)\d|\d(?:slots|seconds|minutes|hours|blocks|diamonds|characters|listing|members)\b/i;
 for(const dir of ['src/core','src/gameplay','src/runtime']){
  for(const file of readdirSync(dir).filter(file=>file.endsWith('.ts'))){
   const lines=readFileSync(join(dir,file),'utf8').split('\n');
   lines.forEach((line,i)=>{
    if(/^\s*(?:\/\/|\*|\/\*)/.test(line))return;
    for(const match of line.matchAll(/(['"`])((?:\\.|(?!\1).)*?)\1/g)){
     if(/\bbank cards?\b/i.test(match[2])||glued.test(match[2].replace(/§[0-9a-fklmnor]/gi,'')))problems.push(file+':'+(i+1)+' '+match[2].slice(0,100));
    }
   });
  }
 }
 for(const pack of ['economy_bp','economy_rp'])assert.match(readFileSync(pack+'/texts/en_US.lang','utf8'),/^item\.economy:bank_card\.name=Server Card$/m);
 assert.deepEqual(problems,[]);
});

test('full long titles and both confirmation labels remain readable in the body',()=>{
 const area='Northbank Trading and Delivery Office',action='Give Northbank Farm to LongPlayerName',cancel='Keep Northbank Farm and return to management';
 const form=buildConfirm({area,screen:'Transfer',lines:['Review this transfer.'],confirmLabel:action,cancelLabel:cancel}) as any;
 for(const value of [area+' · Transfer',action,cancel])assert.ok(form.bodyText.includes(value));
 assert.ok((buildMenu({area,buttons:[]}).form as any).bodyText.includes(area));
});

test('confirmation labels reject duplicates, truncated collisions, empty and misleading wording',()=>{
 assert.throws(()=>buildConfirm({area:'Bank',screen:'Confirm',lines:[],confirmLabel:'Cancel'}),/distinct|misleading/);
 assert.throws(()=>buildConfirm({area:'Bank',screen:'Confirm',lines:[],confirmLabel:'cancel'}),/distinct|misleading/);
 assert.throws(()=>buildConfirm({area:'Bank',screen:'Confirm',lines:[],confirmLabel:'Back',cancelLabel:'Back'}),/distinct/);
 assert.throws(()=>buildConfirm({area:'Bank',screen:'Confirm',lines:[],confirmLabel:'   '}),/non-empty/);
 assert.throws(()=>buildConfirm({area:'Bank',screen:'Confirm',lines:[],confirmLabel:'OK'}),/misleading/);
 assert.throws(()=>buildConfirm({area:'Bank',screen:'Confirm',lines:[],confirmLabel:'Yes'}),/misleading/);
 assert.throws(()=>buildConfirm({area:'Bank',screen:'Confirm',lines:[],confirmLabel:'Close'}),/misleading/);
 const prefix='A'.repeat(LABEL_MAX);
 assert.throws(()=>buildConfirm({area:'Bank',screen:'Confirm',lines:[],confirmLabel:`${prefix}1`,cancelLabel:`${prefix}2`}),/distinct/);
});

test('confirmation routing and old world switch state stay strictly stock and safe',async()=>{
 const saved=world.getDynamicProperty(CUSTOM_UI_KEY);
 world.setDynamicProperty(CUSTOM_UI_KEY,true);
 try{
  assert.equal(customUiEnabled(),false);
  assert.equal(modalTitle('Send to Bob','Transfer coins','Send to Bob',undefined,true),'Send to Bob');
  const seen:string[]=[];
  const origAction=ActionFormData.prototype.show,origMsg=MessageFormData.prototype.show;
  try{
   (ActionFormData.prototype as any).show=async function(this:any){seen.push(this.titleText);return {selection:0};};
   await showMenu({} as any,{area:'Bank',screen:'Teller',buttons:[{id:'a',label:'Deposit'}]});
   await showProfileCard({} as any,{area:'Player profile',screen:'Rowan',summary:{caption:'Independent',headline:'No title'},stats:[['Kills','1']],bars:[{label:'Milestones',done:1,total:16}],rows:['Details']});
   await showHero({} as any,{area:'Crown Auction',screen:'Lot',art:'textures/items/gold_ingot',summary:{caption:'Day 1',headline:'Lot'},facts:[['Bid','10 coins']],primary:{id:'bid',label:'Bid'}});
   for(const title of seen){
    for(const marker of [MARKER_PREFIX,'§2§9',FOOTER_TAG,FACT_TAG,STAT_TAG,BAR_TAG,ART_TAG])assert.ok(!title.includes(marker),title);
   }
   for(const [res,want] of [
    [{selection:0},'confirmed'],
    [{selection:1},'cancelled'],
    [{selection:2},'cancelled'],
    [{selection:undefined},'cancelled'],
    [{canceled:true,selection:0},'cancelled'],
    [{canceled:true,cancelationReason:FormCancelationReason.UserClosed},'cancelled'],
    [{canceled:true,cancelationReason:FormCancelationReason.UserBusy},'busy'],
    [{canceled:true,cancelationReason:'UserBusy'},'busy'],
   ] as const){
    (MessageFormData.prototype as any).show=async()=>res;
    assert.equal(await showConfirm({} as any,{area:'Bank',screen:'Confirm transfer',lines:['Send 10 coins?'],confirmLabel:'Send coins'}),want);
    assert.equal(await showHeroConfirm({} as any,{area:'Daily Lottery',screen:'Confirm',art:'textures/items/paper',summary:{caption:'Round 1',headline:'5 coins'},facts:[],confirmLabel:'Pay and enter'}),want);
   }
  }finally{
   (ActionFormData.prototype as any).show=origAction;
   (MessageFormData.prototype as any).show=origMsg;
  }
 }finally{
  world.setDynamicProperty(CUSTOM_UI_KEY,saved);
 }
});
