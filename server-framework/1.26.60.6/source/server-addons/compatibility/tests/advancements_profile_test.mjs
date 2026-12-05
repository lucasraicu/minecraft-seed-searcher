import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../vendor/advancements/scripts/server-profile.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '').replace('export function', 'function');

function fixture(failOnce = false) {
  const properties = new Map([['progress-sentinel', 'unchanged']]);
  const settings = { achievements: false, javaAdvancements: false, builtinTabs: 'hide', revealAll: false, creativeProgress: false, announce: false };
  const writes = [];
  const context = vm.createContext({
    world: { getDynamicProperty: k => properties.get(k), setDynamicProperty: (k, v) => properties.set(k, v) },
    getSetting: k => settings[k],
    setSetting: (k, v) => {
      if (failOnce && k === 'builtinTabs') { failOnce = false; throw new Error('write failed'); }
      writes.push(k); settings[k] = v;
    },
    console: { warn() {} },
  });
  vm.runInContext(source, context);
  return { properties, settings, writes, apply: () => vm.runInContext('applyServerAdvancementProfile()', context) };
}

test('profile enables and reveals all built-in goals without granting progress or changing other preferences', () => {
  const f = fixture(); f.apply();
  assert.deepEqual(f.settings, { achievements: true, javaAdvancements: true, builtinTabs: 'show', revealAll: true, creativeProgress: false, announce: false });
  assert.deepEqual([...f.properties], [['progress-sentinel', 'unchanged'], ['economy:all_advancements_profile', 1]]);
});

test('completed profile is idempotent and preserves later admin choices', () => {
  const f = fixture(); f.apply(); f.settings.revealAll = false; f.apply();
  assert.equal(f.settings.revealAll, false);
  assert.equal(f.writes.length, 4);
});

test('interrupted profile is retried instead of marking incomplete settings as applied', () => {
  const f = fixture(true);
  assert.throws(f.apply, /write failed/);
  assert.equal(f.properties.has('economy:all_advancements_profile'), false);
  f.apply();
  assert.equal(f.settings.builtinTabs, 'show');
  assert.equal(f.settings.revealAll, true);
});

test('server profile queries return only aggregate enabled advancement counts and leave absent records unavailable',()=>{
 const source=readFileSync(new URL('../vendor/advancements/scripts/profile-progress.js',import.meta.url),'utf8')
  .replace(/^import .*;\n/gm,'').replace('export function','function');
 let listener;const replies=[],reads=[];
 const context=vm.createContext({ScriptEventSource:{Server:'Server'},system:{afterEvents:{scriptEventReceive:{subscribe:fn=>{listener=fn;}}},
  sendScriptEvent:(id,text)=>replies.push([id,JSON.parse(text)])},allAdvancements:()=>[
   {id:'vanilla:a',tab:'enabled'},{id:'vanilla:b',tab:'enabled'},{id:'vanilla:c',tab:'disabled'},{id:'server_milestones:x',tab:'enabled'}],
  isTabEnabled:tab=>tab==='enabled',hasRecord:id=>id==='p1',peekRecord:id=>{reads.push(id);return {isDone:id=>id==='vanilla:a'};}});
 vm.runInContext(source+'\ninstallProfileProgress();',context);
 const event={id:'economy:profile_progress_query',message:JSON.stringify({request:2,players:['p1','offline']})};
 listener({...event,sourceType:'Entity'});assert.equal(replies.length,0);
 listener({...event,sourceType:'Server'});
 assert.deepEqual(reads,['p1']);assert.deepEqual(replies,[['economy:profile_progress_reply',{request:2,players:['p1','offline'],counts:[1,null],total:2}]]);
});
