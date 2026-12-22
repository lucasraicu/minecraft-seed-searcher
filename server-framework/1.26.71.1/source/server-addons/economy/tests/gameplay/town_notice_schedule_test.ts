import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deliverTownNotices} from '../../src/gameplay/town_notice_delivery.js';
import {formatStreakMilestoneNotice} from '../../src/gameplay/town_notice_formatters.js';
import {claimDeadlineReminders,claimTownNotices,deadlineReminderMinutes,queueOfflineTownNotices,takeOfflineTownNotices,TOWN_NOTICE_PROPERTY} from '../../src/gameplay/town_notice_schedule.js';

test('deadline reminders skip missed windows and never replay at or after a cutoff',()=>{
  const close=Date.parse('2026-11-01T03:00:00Z');
  assert.equal(deadlineReminderMinutes(close-900_001,close),undefined);
  assert.equal(deadlineReminderMinutes(close-900_000,close),15);
  assert.equal(deadlineReminderMinutes(close-840_000,close),undefined);
  assert.equal(deadlineReminderMinutes(close-60_001,close),undefined);
  assert.equal(deadlineReminderMinutes(close-60_000,close),1);
  assert.equal(deadlineReminderMinutes(close-1,close),1);
  assert.equal(deadlineReminderMinutes(close,close),undefined);
  assert.equal(deadlineReminderMinutes(close+1000,close),undefined);
});

test('one saved batch deduplicates simultaneous reminders and survives a new store adapter',()=>{
  const saved=new Map<string,string>();
  let writes=0;
  const port=()=>({
    getDynamicProperty:(key:string)=>saved.get(key),
    setDynamicProperty:(key:string,value:string)=>{saved.set(key,value);writes++;},
  });
  const reminders=[
    {id:'gazebo:daily:22:1',expiresAt:22,service:'Daily'},
    {id:'gazebo:crown:22:1',expiresAt:22,service:'Crown'},
  ];
  assert.deepEqual(claimTownNotices(port(),21,reminders),reminders);
  assert.deepEqual(claimTownNotices(port(),21,reminders),[]);
  assert.deepEqual(claimTownNotices(port(),22,reminders),[]);
  assert.equal(writes,1);
  const extended={id:'gazebo:crown:30:1',expiresAt:30};
  assert.deepEqual(claimTownNotices(port(),29,[extended]),[extended]);
  assert.equal(writes,2);
  assert.deepEqual(JSON.parse(saved.get(TOWN_NOTICE_PROPERTY)!).claims,[extended]);
});

test('lost readback never dispatches claimed notices, and unreadable history stays untouched',()=>{
  let raw:string|undefined;
  let hidden=false;
  const store={
    getDynamicProperty:()=>hidden?undefined:raw,
    setDynamicProperty:(_:string,value:string)=>{raw=value;hidden=true;},
  };
  const candidate={id:'arena:match_91:start',expiresAt:20};
  assert.throws(()=>claimTownNotices(store,10,[candidate]),/write is uncertain/);
  hidden=false;
  assert.deepEqual(claimTownNotices(store,10,[candidate]),[]);
  raw='{"broken":';
  assert.throws(()=>claimTownNotices(store,10,[candidate]));
  assert.equal(raw,'{"broken":');
});

test('one-minute warnings group Daily, Crown and peace, skip unfunded Mega and keep a separate saved settlement',()=>{
  const close=Date.parse('2026-11-01T03:00:00Z');
  let bytes:string|undefined;
  let writes=0;
  const store={getDynamicProperty:()=>bytes,setDynamicProperty:(_:string,value:string)=>{writes++;bytes=value;}};
  const input={
    daily:{open:true,round:1,closesAtMs:close},
    crown:{open:true,auctionId:'crown_3',day:3,closesAtMs:close,settlesAtMs:close+30*60_000},
    mega:{open:true,funded:false,roundId:'mega-2026-10-31',closesAtMs:close},
    competitive:{enabled:true,wildernessPeaceAtMs:close},
  };
  const rows=claimDeadlineReminders(store,close-50_000,input);
  assert.equal(rows.length,1);
  const [line]=rows[0].messages;
  assert.match(line.text,/Daily Lottery and Crown bidding/);
  assert.match(line.text,/settlement at 10:30 p.m. Chicago/);
  assert.match(line.text,/wilderness peace begins/);
  assert.doesNotMatch(line.text,/Mega/);
  assert.ok(line.sound);
  assert.equal(writes,1);
  assert.deepEqual(claimDeadlineReminders(store,close-45_000,input),[]);
});

test('a failed private briefing leaves the ordered public event and information line intact',()=>{
  const seen: string[]=[];
  const packet=formatStreakMilestoneNotice({milestone:3,accountId:'offline',playerName:'Fighter'});
  deliverTownNotices({
    privateMessage:()=>{throw Error('Offline');},
    publicMessage:text=>seen.push(text),
    playSound:()=>{throw Error('Engine sound unavailable');},
  },[packet]);
  assert.equal(seen.length,2);
  assert.match(seen[0],/Wind Trail/);
  assert.match(seen[1],/Power-up Info/);
});


test('offline milestone briefing is saved before public chat and drains once to the verified account',()=>{
  const state=new Map<string,string>();
  const adapter=()=>({
    getDynamicProperty:(key:string)=>state.get(key),
    setDynamicProperty:(key:string,value:string)=>state.set(key,value),
  });
  const packet=formatStreakMilestoneNotice({milestone:3,accountId:'offline',playerName:'Fighter',eventId:'kill_test_7'});
  queueOfflineTownNotices(adapter(),100,[packet],()=>false);
  queueOfflineTownNotices(adapter(),101,[packet],()=>false);
  assert.deepEqual(takeOfflineTownNotices(adapter(),102,'another'),[]);
  const [briefing]=takeOfflineTownNotices(adapter(),102,'offline');
  assert.match(briefing,/3-kill streak/);
  assert.deepEqual(takeOfflineTownNotices(adapter(),103,'offline'),[]);
});
