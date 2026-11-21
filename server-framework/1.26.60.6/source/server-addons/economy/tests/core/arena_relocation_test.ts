import {test} from 'node:test';
import assert from 'node:assert/strict';
import {relocateArenaHeight,validateArenaMove,type ArenaMovePreview,type ArenaMoveRecord,type ArenaMovePort} from '../../src/core/arena_relocation.js';
async function rejects(promise:Promise<unknown>,pattern?:RegExp):Promise<void>{let caught:unknown;try{await promise;}catch(error){caught=error;}assert.ok(caught);if(pattern)assert.ok(pattern.test(String(caught)));}
function fixture(){
 const hash='a'.repeat(64),preview:ArenaMovePreview={version:1,from:{origin:{x:100,y:4,z:200},rotation:90,sourceSha256:hash},to:{origin:{x:100,y:1,z:200},rotation:90,sourceSha256:hash},geometrySignature:'saved geometry',worldSignature:'survey original+destination',cleanup:[{point:{x:100,y:27,z:200},permutation:'roof original states'},{point:{x:101,y:27,z:200},permutation:'roof original states'}]};
 let saved:ArenaMoveRecord|undefined,placed=0,published=0,guards=0,backups=0,survey=preview.worldSignature;const blocks=new Map(preview.cleanup.map(cell=>[JSON.stringify(cell.point),cell.permutation]));
 const port:ArenaMovePort={guard:()=>{guards++;},survey:async()=>survey,pairedBackup:()=>({id:'verified stopped world+BP+RP',manifestSha256:hash}),load:()=>saved,save:record=>{saved=JSON.parse(JSON.stringify(record));},createNativeBackup:async()=>{backups++;return 'economy:source-and-union-backup';},placeOriginal:async()=>{assert.equal(saved!.phase,'PLACING');placed++;},verifyTarget:async()=>{},readPermutation:point=>blocks.get(JSON.stringify(point))??'minecraft:air',clearOriginalBlock:point=>{assert.equal(saved!.pendingCleanup,saved!.cleanupCursor);blocks.delete(JSON.stringify(point));},publishGeometry:async()=>{assert.equal(saved!.phase,'PUBLISHING');published++;},yield:async()=>{}};
 return {preview,port,blocks,get saved(){return saved;},get placed(){return placed;},get published(){return published;},get backups(){return backups;},get guards(){return guards;},changeSurvey:()=>{survey='changed';}};
}
test('arena move records backups before writes, cleans only previewed source-only blocks and requires restart',async()=>{
 const f=fixture(),result=await relocateArenaHeight(f.preview,f.port,'arena_move_fixture');assert.equal(result.phase,'RESTART_REQUIRED');assert.equal(f.placed,1);assert.equal(f.published,1);assert.equal(f.backups,1);assert.equal(f.blocks.size,0);assert.ok(f.guards>=5);await rejects(relocateArenaHeight(f.preview,f.port,'arena_move_repeat'),/already/);assert.equal(f.placed,1);
});
for(const issue of ['paired','actor','changed','native backup'])test(`arena relocation refuses ${issue} before placement`,async()=>{
 const f=fixture();if(issue==='paired')f.port.pairedBackup=()=>{throw Error('No verified paired backup');};if(issue==='actor')f.port.guard=()=>{throw Error('A player or match is present');};if(issue==='changed')f.changeSurvey();if(issue==='native backup')f.port.createNativeBackup=async()=>{throw Error('Backup interrupted');};await rejects(relocateArenaHeight(f.preview,f.port,'arena_move_fixture'));assert.equal(f.placed,0);assert.equal(f.published,0);assert.equal(f.blocks.size,2);
});
for(const issue of ['placement','cleanup changed','clear reply','target verification','publication'])test(`uncertain ${issue} remains held with original backup and blocks replay`,async()=>{
 const f=fixture();if(issue==='placement')f.port.placeOriginal=async()=>{throw Error('Native write reply lost');};if(issue==='cleanup changed')f.blocks.set(JSON.stringify(f.preview.cleanup[0].point),'player changed this block');if(issue==='clear reply')f.port.clearOriginalBlock=point=>{f.blocks.delete(JSON.stringify(point));throw Error('Reply lost');};if(issue==='target verification')f.port.verifyTarget=async()=>{throw Error('Standing positions changed');};if(issue==='publication')f.port.publishGeometry=async()=>{throw Error('Protection bridge rejected');};
 await rejects(relocateArenaHeight(f.preview,f.port,'arena_move_fixture'),/held for review/);assert.equal(f.saved!.phase,'HELD');assert.equal(f.saved!.nativeBackup,'economy:source-and-union-backup');await rejects(relocateArenaHeight(f.preview,f.port,'arena_move_repeat'),/already/);
 if(issue==='cleanup changed')assert.equal(f.blocks.get(JSON.stringify(f.preview.cleanup[0].point)),'player changed this block');
});
test('arena cleanup cannot target a destination/overlap block or change footprint/rotation/source asset',()=>{
 for(const issue of ['destination','horizontal','rotation','asset','duplicate']){const f=fixture();if(issue==='destination')f.preview.cleanup[0].point.y=5;if(issue==='horizontal')f.preview.to.origin.x++;if(issue==='rotation')f.preview.to.rotation=180;if(issue==='asset')f.preview.to.sourceSha256='b'.repeat(64);if(issue==='duplicate')f.preview.cleanup.push(f.preview.cleanup[0]);assert.throws(()=>validateArenaMove(f.preview));}
});

test('exact source-only originals already durably detached are accounted without a second removal',async()=>{
 const f=fixture(),point=f.preview.cleanup[0].point;f.blocks.delete(JSON.stringify(point));f.port.isDetachedOriginal=p=>JSON.stringify(p)===JSON.stringify(point);let clears=0;const clear=f.port.clearOriginalBlock;f.port.clearOriginalBlock=p=>{clears++;clear(p);};await relocateArenaHeight(f.preview,f.port,'arena_move_detached');assert.equal(f.saved!.phase,'RESTART_REQUIRED');assert.equal(clears,1);assert.equal(f.saved!.cleanupCursor,2);
});

for(const intent of ['pendingDetach','pendingDetail'] as const)test(`uncertain ${intent} retains exact block intent and never replays source effects`,async()=>{
 const f=fixture(),point={...f.preview.from.origin};let calls=0;f.port.placeOriginal=async record=>{calls++;record[intent]=point;f.port.save(record);throw Error('Native detail write reply lost');};
 await rejects(relocateArenaHeight(f.preview,f.port,'arena_move_detail_reply'),/held for review/);assert.equal(f.saved!.phase,'HELD');assert.deepEqual(f.saved![intent],point);assert.equal(f.saved!.nativeBackup,'economy:source-and-union-backup');await rejects(relocateArenaHeight(f.preview,f.port,'arena_move_detail_repeat'),/already/);assert.equal(calls,1);
});
