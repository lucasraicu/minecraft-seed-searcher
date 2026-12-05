import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,FormCancelationReason,MockPlayer} from '@minecraft/server-ui';
import {
  buildBountyHallDetail,
  buildBountyHallList,
  buildBountyTrophyDetail,
  buildBountyTrophyList,
  hallRowButtonId,
  hallRowKey,
  openBountyHallMenus,
  openBountyTrophyMenus,
  trophyCheckButtonId,
  trophyClaimButtonId,
  trophyRowButtonId,
  trophyStatusIcon,
  trophyStatusLabel,
  type BountyHallRow,
  type BountyTrophyRow,
} from '../../src/gameplay/bounty_rewards_ui.js';
import {buildMenu,PAGE_SIZE,TITLE_MAX} from '../../src/gameplay/ui/menu.js';
import type {HallOfFameEntry} from '../../src/core/streak_powers.js';

interface ShownFormRecord{
  readonly titleText?:string;
  readonly bodyText?:string;
  readonly buttons:readonly {text:string;icon?:string}[];
}

async function withMockForms<T>(
  responder:(form:ShownFormRecord,index:number)=>Promise<unknown>|unknown,
  run:(shown:ShownFormRecord[])=>Promise<T>,
):Promise<T>{
  const originalShow=ActionFormData.prototype.show;
  const shown:ShownFormRecord[]=[];
  ActionFormData.prototype.show=async function(this:ActionFormData,_player:unknown){
    const record:ShownFormRecord={
      titleText:this.titleText,
      bodyText:this.bodyText,
      buttons:this.buttons.map(b=>({...b})),
    };
    const index=shown.push(record)-1;
    return await responder(record,index);
  };
  try{
    return await run(shown);
  }finally{
    ActionFormData.prototype.show=originalShow;
  }
}

function buttonIndex(form:ShownFormRecord,pattern:RegExp):number{
  const index=form.buttons.findIndex(b=>pattern.test(b.text));
  assert.notEqual(index,-1,`Expected button matching ${pattern} in [${form.buttons.map(b=>b.text).join(', ')}]`);
  return index;
}

function hallEntry(overrides:Partial<HallOfFameEntry>={}):HallOfFameEntry{
  return {
    inductionId:'ind_1',
    accountId:'acc_1',
    displayName:'Valeria',
    timestamp:Date.parse('2026-10-29T18:45:00Z'),
    streakRetired:10,
    treasuryRewardCoins:200,
    civicBountySweptCoins:50,
    playerBountySweptCoins:30,
    totalCoinsAwarded:280,
    slayerKillsTotal:23,
    ascensionNumber:2,
    ...overrides,
  };
}

test('trophy list prioritizes Ready to collect, then Held for review, then Collected without mutating input',()=>{
  const input:BountyTrophyRow[]=[
    {key:'t_del',targetName:'DeliveredTarget',status:'DELIVERED'},
    {key:'t_held',targetName:'HeldTarget',status:'HELD'},
    {key:'t_pend_1',targetName:'PendingFirst',status:'PENDING'},
    {key:'t_int',targetName:'IntentTarget',status:'INTENT'},
    {key:'t_pend_2',targetName:'PendingSecond',status:'PENDING'},
  ];
  const snapshot=input.map(row=>({...row}));
  const view=buildBountyTrophyList(input,0,'close');

  assert.deepEqual(input,snapshot);
  assert.deepEqual(view.rowKeys,['t_pend_1','t_pend_2','t_held','t_int','t_del']);
  assert.deepEqual(view.visible.map(r=>r.key),['t_pend_1','t_pend_2','t_held','t_int','t_del']);
  assert.deepEqual(
    view.spec.buttons.map(b=>({id:b.id,label:b.label,detail:b.detail,icon:b.icon})),
    [
      {id:trophyRowButtonId('t_pend_1'),label:'PendingFirst',detail:'Ready to collect',icon:'textures/items/totem'},
      {id:trophyRowButtonId('t_pend_2'),label:'PendingSecond',detail:'Ready to collect',icon:'textures/items/totem'},
      {id:trophyRowButtonId('t_held'),label:'HeldTarget',detail:'Held for review',icon:'textures/items/recovery_compass_item'},
      {id:trophyRowButtonId('t_int'),label:'IntentTarget',detail:'Held for review',icon:'textures/items/recovery_compass_item'},
      {id:trophyRowButtonId('t_del'),label:'DeliveredTarget',detail:'Collected',icon:'textures/items/book_normal'},
    ],
  );
  const built=buildMenu(view.spec);
  assert.equal(built.form.titleText,'Bounties · My bounty trophies');
  assert.ok((built.form.titleText??'').length<=TITLE_MAX);
  assert.match(built.form.bodyText??'',/one free inventory slot/i);
  assert.match(built.form.bodyText??'',/here or at a bank teller/i);
  assert.deepEqual(built.ids,[
    'trophy:t_pend_1',
    'trophy:t_pend_2',
    'trophy:t_held',
    'trophy:t_int',
    'trophy:t_del',
    'exit',
  ]);
});

test('all friendly trophy statuses and icons map cleanly without advertising automatic redelivery',()=>{
  assert.equal(trophyStatusLabel('PENDING'),'Ready to collect');
  assert.equal(trophyStatusLabel('INTENT'),'Held for review');
  assert.equal(trophyStatusLabel('HELD'),'Held for review');
  assert.equal(trophyStatusLabel('DELIVERED'),'Collected');

  assert.equal(trophyStatusIcon('PENDING'),'textures/items/totem');
  assert.equal(trophyStatusIcon('INTENT'),'textures/items/recovery_compass_item');
  assert.equal(trophyStatusIcon('HELD'),'textures/items/recovery_compass_item');
  assert.equal(trophyStatusIcon('DELIVERED'),'textures/items/book_normal');

  for(const status of ['INTENT','HELD','DELIVERED'] as const){
    const spec=buildBountyTrophyDetail({key:`k_${status}`,targetName:'Rowan',status});
    const text=[...(spec.body??[]),...spec.buttons.map(b=>`${b.label} ${b.detail??''}`)].join('\n');
    assert.doesNotMatch(text,/automatic redelivery|auto.?reissue|retry delivery|(?:will|can|may)\s+(?:re-?deliver|re-?issue|send a second)/i);
  }
});

test('trophy detail provides distinct per-row claim for PENDING, check-saved-delivery for uncertain, and read-only for DELIVERED',()=>{
  const pendingSpec=buildBountyTrophyDetail({
    key:'k_p',
    targetName:'§c/kill @a Rowan',
    status:'PENDING',
    hunterName:'§eAlice',
    streak:6,
    timestamp:Date.parse('2026-10-29T12:00:00Z'),
    receiptId:'T-42',
  });
  const pendingMenu=buildMenu(pendingSpec);
  assert.deepEqual(pendingMenu.ids,[trophyClaimButtonId('k_p'),'exit']);
  assert.equal(pendingSpec.buttons[0].label,'Collect trophy');
  assert.match(pendingMenu.form.bodyText??'',/Target: kill a Rowan/);
  assert.match(pendingMenu.form.bodyText??'',/Status: Ready to collect/);
  assert.match(pendingMenu.form.bodyText??'',/Hunter: Alice/);
  assert.match(pendingMenu.form.bodyText??'',/Target streak: 6/);
  assert.match(pendingMenu.form.bodyText??'',/Recorded date: 2026-10-29 UTC/);
  assert.match(pendingMenu.form.bodyText??'',/Receipt: T-42/);
  assert.match(pendingMenu.form.bodyText??'',/one free inventory slot/i);
  assert.match(pendingMenu.form.bodyText??'',/here or at a bank teller/i);
  assert.match(pendingMenu.form.buttons[0]?.text??'',/here or at teller/i);

  for(const uncertain of ['INTENT','HELD'] as const){
    const reviewSpec=buildBountyTrophyDetail({key:`k_${uncertain}`,targetName:'Rowan',status:uncertain});
    const reviewMenu=buildMenu(reviewSpec);
    assert.deepEqual(reviewMenu.ids,[trophyCheckButtonId(`k_${uncertain}`),'exit']);
    assert.equal(reviewSpec.buttons[0].label,'Check saved delivery');
    assert.match(reviewMenu.form.bodyText??'',/Status: Held for review/);
    assert.match(reviewMenu.form.bodyText??'',/never issues a second item automatically/i);
  }

  const deliveredSpec=buildBountyTrophyDetail({key:'k_d',targetName:'Rowan',status:'DELIVERED'},'close');
  const deliveredMenu=buildMenu(deliveredSpec);
  assert.deepEqual(deliveredMenu.ids,['exit']);
  assert.equal(deliveredMenu.form.buttons.at(-1)?.text,'Close');
  assert.match(deliveredMenu.form.bodyText??'',/Status: Collected/);
  assert.match(deliveredMenu.form.bodyText??'',/No replacement item is issued/i);
});

test('titles stay plain within TITLE_MAX and preserve long target names in body',()=>{
  const spec=buildBountyTrophyDetail({
    key:'k_long',
    targetName:'§6LongTargetDisplayName1',
    status:'PENDING',
  },'none');
  const menu=buildMenu(spec);
  assert.ok((menu.form.titleText??'').length<=TITLE_MAX);
  assert.doesNotMatch(menu.form.titleText??'',/§/);
  assert.match(menu.form.bodyText??'',/Bounty trophy · LongTargetDisplayName1/);
  assert.deepEqual(menu.ids,['claim:k_long']);
});

test('trophy list and Hall list clamp pages and handle blanks safely',()=>{
  const manyTrophies:BountyTrophyRow[]=Array.from({length:PAGE_SIZE+3},(_,i)=>({
    key:`k_${i}`,
    targetName:i===0?'   ':'§c§l',
    status:i<PAGE_SIZE+1?'PENDING':'DELIVERED',
  }));

  const negTrophy=buildBountyTrophyList(manyTrophies,-4,'back');
  assert.equal(negTrophy.page,0);
  assert.equal(negTrophy.pages,2);
  assert.equal(negTrophy.visible.length,PAGE_SIZE);
  assert.equal(negTrophy.spec.buttons[0].label,'Unknown');
  assert.equal(negTrophy.spec.buttons[1].label,'Unknown');
  assert.deepEqual(buildMenu(negTrophy.spec).ids.slice(-2),['next','exit']);

  const highTrophy=buildBountyTrophyList(manyTrophies,99,'close');
  assert.equal(highTrophy.page,1);
  assert.equal(highTrophy.pages,2);
  assert.equal(highTrophy.visible.length,3);
  assert.deepEqual(highTrophy.rowKeys,['k_8','k_9','k_10']);
  assert.deepEqual(buildMenu(highTrophy.spec).ids.slice(-2),['previous','exit']);

  const nanTrophy=buildBountyTrophyList(manyTrophies,Number.NaN,'back');
  assert.equal(nanTrophy.page,0);

  const emptyTrophy=buildBountyTrophyList([],5,'close');
  assert.equal(emptyTrophy.page,0);
  assert.equal(emptyTrophy.pages,1);
  assert.deepEqual(emptyTrophy.visible,[]);
  assert.deepEqual(emptyTrophy.rowKeys,[]);
  assert.match(emptyTrophy.spec.body?.join('\n')??'',/No bounty trophies on record yet/);
  assert.deepEqual(buildMenu(emptyTrophy.spec).ids,['exit']);

  const emptyHall=buildBountyHallList([],4,'back');
  assert.equal(emptyHall.page,0);
  assert.equal(emptyHall.pages,1);
  assert.deepEqual(emptyHall.visible,[]);
  assert.deepEqual(emptyHall.rowKeys,[]);
  assert.match(emptyHall.spec.body?.join('\n')??'',/No ascensions recorded yet/);
  assert.deepEqual(buildMenu(emptyHall.spec).ids,['exit']);

  const blankHall=buildBountyHallList(
    [{name:'  §c  ',entry:hallEntry({accountId:'acc_blank',inductionId:'ind_blank',displayName:'   '})}],
    0,
    'back',
  );
  assert.equal(blankHall.spec.buttons[0].label,'Unknown');
});

test('Hall of Fame renders real saved figures, recent stored dates, offline players, exact IDs, paging and read-only detail',()=>{
  const older=Date.parse('2026-10-15T09:00:00Z');
  const newer=Date.parse('2026-10-29T21:15:00Z');
  const rows:BountyHallRow[]=Array.from({length:PAGE_SIZE+2},(_,i)=>({
    name:i===0?'§eOfflineHero':`Gladiator_${i}`,
    entry:hallEntry({
      accountId:`acc_${String(i).padStart(2,'0')}`,
      inductionId:`ind_${i}`,
      displayName:i===0?'OfflineHero':`Gladiator_${i}`,
      timestamp:i===0?newer:older+i*1000,
      ascensionNumber:i===0?3:1,
      treasuryRewardCoins:i===0?200:100,
      civicBountySweptCoins:i===0?50:0,
      playerBountySweptCoins:i===0?40:20,
      totalCoinsAwarded:i===0?290:120,
      slayerKillsTotal:i===0?34:10+i,
    }),
  }));
  const snapshot=rows.map(r=>({name:r.name,entry:{...r.entry}}));

  const page0=buildBountyHallList(rows,0,'back');
  assert.deepEqual(rows,snapshot);
  assert.equal(page0.page,0);
  assert.equal(page0.pages,2);
  assert.equal(page0.visible.length,PAGE_SIZE);
  // Most recent timestamp (acc_00 at newer) must be first.
  const firstKey=hallRowKey(rows[0].entry);
  assert.equal(page0.rowKeys[0],firstKey);
  assert.equal(page0.spec.buttons[0].id,hallRowButtonId(firstKey));
  assert.equal(page0.spec.buttons[0].label,'OfflineHero');
  assert.equal(page0.spec.buttons[0].detail,'#3 · 290 coins · 2026-10-29 UTC');
  assert.equal(page0.spec.buttons[0].icon,'textures/items/totem');
  assert.match(page0.spec.body?.join('\n')??'',/offline players included/i);
  assert.match(page0.spec.body?.join('\n')??'',/historical receipts, not new payments/i);

  const page1=buildBountyHallList(rows,99,'back');
  assert.equal(page1.page,1);
  assert.equal(page1.visible.length,2);
  const page1Menu=buildMenu(page1.spec);
  assert.deepEqual(page1Menu.ids.slice(-2),['previous','exit']);

  const detail=buildBountyHallDetail(page0.visible[0],'back');
  const detailMenu=buildMenu(detail);
  assert.deepEqual(detailMenu.ids,['exit']);
  const detailText=detailMenu.form.bodyText??'';
  assert.match(detailText,/Player: OfflineHero/);
  assert.match(detailText,/Ascension #3 · Retired streak: 10 kills/);
  assert.match(detailText,/Recorded date: 2026-10-29 UTC/);
  assert.match(detailText,/Slayer kills on record: 34/);
  assert.match(detailText,/290 coins \(200 treasury \+ 50 civic \+ 40 player bounty\)/);
  assert.doesNotMatch(detailText,/ind_0|Induction ID/i);
  assert.doesNotMatch(JSON.stringify(detail.facts??[]),/ind_0|Induction ID/i);
  assert.match(detailText,/Historical receipt only; offline players included\. Browsing issues no new payments\./);
});

test('trophy navigation restores same page on detail Back and returns back vs closed properly',async()=>{
  const player=new MockPlayer('p1','Alice') as any;
  const rows:BountyTrophyRow[]=Array.from({length:PAGE_SIZE+2},(_,i)=>({
    key:`k_${i}`,
    targetName:`Target_${i}`,
    status:'PENDING',
  }));
  let collectCount=0;
  let checkCount=0;

  // Step 0: page 0 -> Next page
  // Step 1: page 1 -> select first item on page 1 (Target_8)
  // Step 2: detail Target_8 -> Back
  // Step 3: page 1 restored -> top Back
  const responses=[
    (f:ShownFormRecord)=>({canceled:false,selection:buttonIndex(f,/^Next page$/)}),
    (f:ShownFormRecord)=>{
      assert.match(f.bodyText??'',/Page 2 of 2/);
      return {canceled:false,selection:buttonIndex(f,/^Target_8\b/)};
    },
    (f:ShownFormRecord)=>{
      assert.equal(f.titleText,'Bounty trophy · Target_8');
      return {canceled:false,selection:buttonIndex(f,/^Back$/)};
    },
    (f:ShownFormRecord)=>{
      assert.match(f.bodyText??'',/Page 2 of 2/);
      assert.ok(f.buttons.some(b=>/^Target_8\b/.test(b.text)));
      return {canceled:false,selection:buttonIndex(f,/^Back$/)};
    },
  ];

  const backResult=await withMockForms(
    (form,idx)=>responses[idx](form),
    async shown=>{
      const res=await openBountyTrophyMenus(player,{
        valid:()=>true,
        list:()=>rows,
        onClaim:()=>{collectCount++;},
        checkSaved:()=>{checkCount++;},
        exit:'back',
      });
      assert.equal(shown.length,4);
      return res;
    },
  );
  assert.equal(backResult,'back');
  assert.equal(collectCount,0);
  assert.equal(checkCount,0);

  // Top Close button must return 'closed'
  const closeResult=await withMockForms(
    form=>({canceled:false,selection:buttonIndex(form,/^Close$/)}),
    async()=>openBountyTrophyMenus(player,{
      valid:()=>true,
      list:()=>rows,
      onClaim:()=>{collectCount++;},
      checkSaved:()=>{checkCount++;},
      exit:'close',
    }),
  );
  assert.equal(closeResult,'closed');
});

test('trophy navigation returns closed on native X, UserBusy, and guard loss without invoking callbacks',async()=>{
  const player=new MockPlayer('p1','Alice') as any;
  const rows:BountyTrophyRow[]=[{key:'k_1',targetName:'TargetOne',status:'PENDING'}];
  let collectCount=0;
  let checkCount=0;

  for(const reason of [FormCancelationReason.UserClosed,FormCancelationReason.UserBusy,undefined]){
    // Cancel on list
    const listRes=await withMockForms(
      ()=>({canceled:true,cancelationReason:reason}),
      async()=>openBountyTrophyMenus(player,{
        valid:()=>true,
        list:()=>rows,
        onClaim:()=>{collectCount++;},
        checkSaved:()=>{checkCount++;},
        exit:'back',
      }),
    );
    assert.equal(listRes,'closed');

    // Cancel on detail
    const detailRes=await withMockForms(
      (form,idx)=>idx===0
        ?{canceled:false,selection:buttonIndex(form,/^TargetOne\b/)}
        :{canceled:true,cancelationReason:reason},
      async()=>openBountyTrophyMenus(player,{
        valid:()=>true,
        list:()=>rows,
        onClaim:()=>{collectCount++;},
        checkSaved:()=>{checkCount++;},
        exit:'back',
      }),
    );
    assert.equal(detailRes,'closed');
  }

  // Invalid guard initially shows zero forms
  const initialInvalid=await withMockForms(
    ()=>{throw Error('Should not show form when invalid');},
    async shown=>{
      const res=await openBountyTrophyMenus(player,{
        valid:()=>false,
        list:()=>rows,
        onClaim:()=>{collectCount++;},
        checkSaved:()=>{checkCount++;},
        exit:'back',
      });
      assert.equal(shown.length,0);
      return res;
    },
  );
  assert.equal(initialInvalid,'closed');

  // Guard flips false after detail action is clicked -> callback must not fire
  let validCalls=0;
  const postDetailInvalid=await withMockForms(
    (form,idx)=>idx===0
      ?{canceled:false,selection:buttonIndex(form,/^TargetOne\b/)}
      :{canceled:false,selection:buttonIndex(form,/^Collect trophy\b/)},
    async()=>openBountyTrophyMenus(player,{
      valid:()=>{validCalls++;return validCalls<3;},
      list:()=>rows,
      onClaim:()=>{collectCount++;},
      checkSaved:()=>{checkCount++;},
      exit:'back',
    }),
  );
  assert.equal(postDetailInvalid,'closed');
  assert.equal(collectCount,0);
  assert.equal(checkCount,0);
});

test('trophy navigation enforces single distinct callback per status and blocks stale or unknown results',async()=>{
  const player=new MockPlayer('p1','Alice') as any;

  // PENDING -> only collect
  const collected:BountyTrophyRow[]=[];
  let checkCalls=0;
  const pendingRes=await withMockForms(
    (form,idx)=>idx===0
      ?{canceled:false,selection:buttonIndex(form,/^TargetP\b/)}
      :(assert.equal(form.buttons.length,2),{canceled:false,selection:buttonIndex(form,/^Collect trophy\b/)}),
    async()=>openBountyTrophyMenus(player,{
      valid:()=>true,
      list:()=>[{key:'k_p',targetName:'TargetP',status:'PENDING'}],
      onClaim:async quoted=>{collected.push(quoted);},
      checkSaved:async()=>{checkCalls++;},
      exit:'close',
    }),
  );
  assert.equal(pendingRes,'closed');
  assert.equal(collected.length,1);
  assert.equal(collected[0].key,'k_p');
  assert.equal(collected[0].status,'PENDING');
  assert.equal(checkCalls,0);

  // INTENT and HELD -> only checkSaved
  for(const status of ['INTENT','HELD'] as const){
    let collectCalls=0;
    const checked:BountyTrophyRow[]=[];
    const res=await withMockForms(
      (form,idx)=>idx===0
        ?{canceled:false,selection:buttonIndex(form,/^TargetU\b/)}
        :(assert.equal(form.buttons.length,2),{canceled:false,selection:buttonIndex(form,/^Check saved delivery\b/)}),
      async()=>openBountyTrophyMenus(player,{
        valid:()=>true,
        list:()=>[{key:`k_${status}`,targetName:'TargetU',status}],
        onClaim:async()=>{collectCalls++;},
        checkSaved:async quoted=>{checked.push(quoted);},
        exit:'close',
      }),
    );
    assert.equal(res,'closed');
    assert.equal(collectCalls,0);
    assert.equal(checked.length,1);
    assert.equal(checked[0].key,`k_${status}`);
    assert.equal(checked[0].status,status);
  }

  // DELIVERED -> read-only detail (only Back), Back returns to list, then Close
  let deliveredActionCalls=0;
  const deliveredRes=await withMockForms(
    (form,idx)=>{
      if(idx===0)return {canceled:false,selection:buttonIndex(form,/^TargetD\b/)};
      if(idx===1){
        assert.deepEqual(form.buttons.map(b=>b.text),['Back']);
        return {canceled:false,selection:0};
      }
      return {canceled:false,selection:buttonIndex(form,/^Close$/)};
    },
    async()=>openBountyTrophyMenus(player,{
      valid:()=>true,
      list:()=>[{key:'k_d',targetName:'TargetD',status:'DELIVERED'}],
      onClaim:()=>{deliveredActionCalls++;},
      checkSaved:()=>{deliveredActionCalls++;},
      exit:'close',
    }),
  );
  assert.equal(deliveredRes,'closed');
  assert.equal(deliveredActionCalls,0);

  // Stale status change before callback (PENDING -> HELD, INTENT -> HELD, or removed)
  for(const mutated of [[{key:'k_stale',targetName:'TargetS',status:'HELD'}] as BountyTrophyRow[],[] as BountyTrophyRow[]]){
    let staleCalls=0;
    let currentRows:BountyTrophyRow[]=[{key:'k_stale',targetName:'TargetS',status:'PENDING'}];
    const staleRes=await withMockForms(
      (form,idx)=>{
        if(idx===0)return {canceled:false,selection:buttonIndex(form,/^TargetS\b/)};
        currentRows=mutated;
        return {canceled:false,selection:buttonIndex(form,/^Collect trophy\b/)};
      },
      async()=>openBountyTrophyMenus(player,{
        valid:()=>true,
        list:()=>currentRows,
        onClaim:()=>{staleCalls++;},
        checkSaved:()=>{staleCalls++;},
        exit:'back',
      }),
    );
    assert.equal(staleRes,'closed');
    assert.equal(staleCalls,0);
  }

  let intentToHeldCalls=0;
  let intentRows:BountyTrophyRow[]=[{key:'k_i',targetName:'TargetI',status:'INTENT'}];
  const intentStaleRes=await withMockForms(
    (form,idx)=>{
      if(idx===0)return {canceled:false,selection:buttonIndex(form,/^TargetI\b/)};
      intentRows=[{key:'k_i',targetName:'TargetI',status:'HELD'}];
      return {canceled:false,selection:buttonIndex(form,/^Check saved delivery\b/)};
    },
    async()=>openBountyTrophyMenus(player,{
      valid:()=>true,
      list:()=>intentRows,
      onClaim:()=>{intentToHeldCalls++;},
      checkSaved:()=>{intentToHeldCalls++;},
      exit:'back',
    }),
  );
  assert.equal(intentStaleRes,'closed');
  assert.equal(intentToHeldCalls,0);

  // Unknown selection index on list and on detail cannot replay or fire callback
  let unknownCalls=0;
  const unknownListRes=await withMockForms(
    ()=>({canceled:false,selection:99}),
    async()=>openBountyTrophyMenus(player,{
      valid:()=>true,
      list:()=>[{key:'k_1',targetName:'TargetOne',status:'PENDING'}],
      onClaim:()=>{unknownCalls++;},
      checkSaved:()=>{unknownCalls++;},
      exit:'back',
    }),
  );
  assert.equal(unknownListRes,'closed');

  const unknownDetailRes=await withMockForms(
    (form,idx)=>idx===0?{canceled:false,selection:buttonIndex(form,/^TargetOne\b/)}:{canceled:false,selection:99},
    async()=>openBountyTrophyMenus(player,{
      valid:()=>true,
      list:()=>[{key:'k_1',targetName:'TargetOne',status:'PENDING'}],
      onClaim:()=>{unknownCalls++;},
      checkSaved:()=>{unknownCalls++;},
      exit:'back',
    }),
  );
  assert.equal(unknownDetailRes,'closed');
  assert.equal(unknownCalls,0);

  // Bounded navigation terminates cleanly
  const boundedRows:BountyTrophyRow[]=Array.from({length:PAGE_SIZE+1},(_,i)=>({
    key:`k_b_${i}`,
    targetName:`TargetB_${i}`,
    status:'PENDING',
  }));
  const boundedRes=await withMockForms(
    form=>{
      const nextIdx=form.buttons.findIndex(b=>b.text==='Next page');
      if(nextIdx!==-1)return {canceled:false,selection:nextIdx};
      return {canceled:false,selection:buttonIndex(form,/^Previous page$/)};
    },
    async shown=>{
      const res=await openBountyTrophyMenus(player,{
        valid:()=>true,
        list:()=>boundedRows,
        onClaim:()=>{unknownCalls++;},
        checkSaved:()=>{unknownCalls++;},
        exit:'back',
      });
      assert.ok(shown.length<=50);
      return res;
    },
  );
  assert.equal(boundedRes,'closed');
  assert.equal(unknownCalls,0);
});

test('Hall navigation supports paging, read-only detail without induction ID, Back restore, Close, X, busy, and guard loss',async()=>{
  const player=new MockPlayer('p1','Alice') as any;
  const baseTs=Date.parse('2026-10-29T18:45:00Z');
  const rows:BountyHallRow[]=Array.from({length:PAGE_SIZE+2},(_,i)=>({
    name:`Hero_${String(i).padStart(2,'0')}`,
    entry:hallEntry({
      accountId:`acc_${String(i).padStart(2,'0')}`,
      inductionId:`secret_ind_${i}`,
      displayName:`Hero_${String(i).padStart(2,'0')}`,
      timestamp:baseTs-i*60_000,
      ascensionNumber:i+1,
      totalCoinsAwarded:280+i,
    }),
  }));

  // Page 0 -> Next -> Page 1 -> Hero_08 detail (read-only, no induction ID) -> Back restores Page 1 -> top Back returns 'back'
  const hallBack=await withMockForms(
    (form,idx)=>{
      if(idx===0)return {canceled:false,selection:buttonIndex(form,/^Next page$/)};
      if(idx===1){
        assert.match(form.bodyText??'',/Page 2 of 2/);
        assert.doesNotMatch(form.bodyText??'',/secret_ind_/);
        return {canceled:false,selection:buttonIndex(form,/^Hero_08\b/)};
      }
      if(idx===2){
        assert.equal(form.titleText,'Hall of Fame · Hero_08');
        assert.deepEqual(form.buttons.map(b=>b.text),['Back']);
        assert.doesNotMatch(form.bodyText??'',/secret_ind_|Induction ID/i);
        return {canceled:false,selection:0};
      }
      assert.match(form.bodyText??'',/Page 2 of 2/);
      assert.ok(form.buttons.some(b=>/^Hero_08\b/.test(b.text)));
      return {canceled:false,selection:buttonIndex(form,/^Back$/)};
    },
    async shown=>{
      const res=await openBountyHallMenus(player,{
        valid:()=>true,
        list:()=>rows,
        exit:'back',
      });
      assert.equal(shown.length,4);
      return res;
    },
  );
  assert.equal(hallBack,'back');

  // Top Close returns 'closed'
  const hallClose=await withMockForms(
    form=>({canceled:false,selection:buttonIndex(form,/^Close$/)}),
    async()=>openBountyHallMenus(player,{valid:()=>true,list:()=>rows,exit:'close'}),
  );
  assert.equal(hallClose,'closed');

  // Native X and UserBusy return 'closed' even when exit='back'
  for(const reason of [FormCancelationReason.UserClosed,FormCancelationReason.UserBusy]){
    const res=await withMockForms(
      (form,idx)=>idx===0
        ?{canceled:false,selection:buttonIndex(form,/^Hero_00\b/)}
        :{canceled:true,cancelationReason:reason},
      async()=>openBountyHallMenus(player,{valid:()=>true,list:()=>rows,exit:'back'}),
    );
    assert.equal(res,'closed');
  }

  // Invalid guard returns 'closed' without showing a form
  const hallInvalid=await withMockForms(
    ()=>{throw Error('Should not open Hall form when invalid');},
    async()=>openBountyHallMenus(player,{valid:()=>false,list:()=>rows,exit:'back'}),
  );
  assert.equal(hallInvalid,'closed');
});
