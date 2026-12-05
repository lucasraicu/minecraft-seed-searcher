import {readFileSync} from 'node:fs';
import {StorageManager} from '../src/core/storage.js';
import {Ledger} from '../src/core/ledger.js';
import {DEFAULT_ECONOMY_CONFIG} from '../src/core/types.js';
import {extractPairedCutoffEvidence} from '../src/core/weekly_competition.js';
import {validateSpecialRequest,type SpecialRequest} from '../src/core/special_requests_engine.js';
import {checkedCoinSum,type PublicHoldRecord} from '../src/core/financial_state.js';

function readHold<T>(hold:PublicHoldRecord|undefined):T|undefined {
  if(!hold?.payload)return;
  return JSON.parse(hold.payload).data;
}

function requestOwners(ledger:Ledger):Map<string,number> {
  const index=readHold<{ids:string[]}>(ledger.publicHolds.get('requests:index'));
  const ids=index?.ids??[];
  if(!Array.isArray(ids)||ids.length>1000||new Set(ids).size!==ids.length)throw Error('Historical request index is invalid');
  const accounts=new Map<string,number>();
  for(const id of ids){
    if(typeof id!=='string'||!id.startsWith('request:'))throw Error('Historical request identity is invalid');
    const job=validateSpecialRequest(readHold<SpecialRequest>(ledger.publicHolds.get(id))!);
    if(job.id!==id||!ledger.accounts.has(job.poster))throw Error('Historical request owner or id changed');
    if(job.rewardState==='FUNDED')accounts.set(job.poster,checkedCoinSum([accounts.get(job.poster)??0,job.reward],'historical request ownership'));
  }
  return accounts;
}

const input=JSON.parse(readFileSync(0,'utf8'));
if(typeof input?.manifest!=='string'||!/^[a-f0-9]{64}$/.test(input.manifest)||typeof input.week!=='string'||
  typeof input.shards!=='object'||!input.shards||Array.isArray(input.shards))throw Error('Expected verified paired backup shards');
const pairs=Object.entries(input.shards);
if(pairs.length>65_536||pairs.some(([k,v])=>!k.startsWith('econ_')||typeof v!=='string'))throw Error('Invalid historical shards');
const shards=new Map<string,string>(pairs as [string,string][]);
const config={...DEFAULT_ECONOMY_CONFIG,storageBackend:'cow' as const};
const rejectWrite=()=>{throw Error('Historical ledger load must be read-only');};
const storage=new StorageManager({
  loadShard:key=>shards.get(key)??null,saveShard:rejectWrite,deleteShard:rejectWrite,
  listShardKeys:(prefix='')=>[...shards.keys()].filter(k=>k.startsWith(prefix)),
},config);
const data=storage.loadAll();
if(data?.schemaVersion!==3)throw Error('No compatible published COW root in the paired backup');
const ledger=new Ledger(config);
ledger.loadFromParsed(data);
const evidence=extractPairedCutoffEvidence(ledger,input.week,`backup_${input.manifest}`,requestOwners(ledger));
const encoded=JSON.stringify(evidence).replace(/[^\x20-\x7e]/g,ch=>'\\u'+ch.charCodeAt(0).toString(16).padStart(4,'0'));
const parts=encoded.match(/.{1,650}/g)??[];
if(parts.length>512)throw Error('Verified evidence exceeds the current host transport limit');
for(const [index,part] of parts.entries()){
  const packet={version:1,week:evidence.weekKey,manifest:input.manifest,digest:evidence.witness.evidenceDigest,total:parts.length,index,part};
  process.stdout.write(`scriptevent economy:held_standings_evidence ${JSON.stringify(packet)}\n`);
}
