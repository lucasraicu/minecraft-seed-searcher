import { FinancialGateway, FinancialDraft } from './financial_gateway.js';
import { validateColumnRegistry, validateNativeWitness, columnCapacity, MAX_COLUMNS, type ColumnRegistry, type StorageColumnSpec, type NativeColumnWitnessPort } from './player_storage_columns.js';
import {readRegistryRecord,writeRegistryRecord,type RegistryRecordPort} from './column_registry_codec.js';
import { computeChecksum } from './storage.js';
import type { StallLocation, StallRecord } from './types.js';
export interface PlayerServiceBinding {
  accountId:string;columnId:string;stallId:string;marketTier:0|5|10|20;requestTier:0|1|5;revision:number;
}
const REGISTRY='bank:column_registry',BINDINGS='bank:column_bindings';
export class PlayerServices {
 constructor(readonly gateway:FinancialGateway,private readonly witness?:NativeColumnWitnessPort){}
 private registryPort(draft?:FinancialDraft):RegistryRecordPort{return {get:key=>draft?draft.data(key):this.gateway.read(key),
  set:(key,value)=>{if(!draft||!value||typeof value!=='object')throw Error('Registry publication requires an object in the existing financial transaction');draft.state(key,value);},
  remove:key=>{if(!draft)throw Error('Registry retirement requires the existing financial transaction');draft.removeEmpty(key);}};}
 registry(draft?:FinancialDraft):ColumnRegistry|undefined {
  const registry=readRegistryRecord(this.registryPort(draft),REGISTRY) as ColumnRegistry|undefined;if(registry)validateColumnRegistry(registry);return registry;
 }
 bindings(draft?:FinancialDraft):PlayerServiceBinding[]{
  const rows=draft?.data<{rows:PlayerServiceBinding[]}>(BINDINGS)?.rows??(!draft?this.gateway.read<{rows:PlayerServiceBinding[]}>(BINDINGS)?.rows:undefined)??[];
  if(!Array.isArray(rows)||rows.length>MAX_COLUMNS)throw Error('Invalid storage ownership registry');
  const registry=this.registry(draft);if(registry&&rows.length>columnCapacity(registry))throw Error('Storage ownership exceeds registered capacity');
  const owners=new Set<string>(),columns=new Set<string>();
  for(const row of rows){
   if(!row||typeof row.accountId!=='string'||!row.accountId||typeof row.columnId!=='string'||!row.columnId||typeof row.stallId!=='string'||!row.stallId||
    ![0,5,10,20].includes(row.marketTier)||![0,1,5].includes(row.requestTier)||!Number.isSafeInteger(row.revision)||row.revision<1||owners.has(row.accountId)||columns.has(row.columnId))throw Error('Invalid or duplicate storage ownership');
   if(row.marketTier){
    const stall=(draft?.stalls??this.gateway.engine.getLedger().stalls).get(row.stallId);
    if(stall&&(stall.ownerAccountId!==row.accountId||stall.columnId!==row.columnId||![5,10,20].includes(stall.tier??0)))throw Error('Market ownership does not match the storage binding');
    if(stall)row.marketTier=stall.tier as 5|10|20;
   }
   owners.add(row.accountId);columns.add(row.columnId);
  }
  return rows;
 }
 binding(accountId:string):PlayerServiceBinding|undefined{return this.bindings().find(row=>row.accountId===accountId);}
 ownership():ReadonlyArray<{columnId:string;accountId:string}>{return this.bindings().map(row=>({columnId:row.columnId,accountId:row.accountId}));}
 column(accountId:string):StorageColumnSpec{
  const binding=this.binding(accountId),registry=this.registry();
  const column=registry?.columns.find(c=>c.columnId===binding?.columnId);
  if(!column)throw Error('Enable a service at a teller to receive registered storage');return column;
 }
 register(registry:ColumnRegistry,operatorId:string,sequence:number,now:number):void{
  validateColumnRegistry(registry);
  if(registry.phase!=='READY')throw Error('All declared storage columns must be ready before registration');
  if(!this.witness)throw Error('Native storage verification unavailable');
  const old=this.registry(),oldSignature=JSON.stringify(old);
  const prefix=!!old&&old.bankId===registry.bankId&&old.dimension===registry.dimension&&columnCapacity(registry)>=columnCapacity(old)&&old.columns.every((column,index)=>JSON.stringify(column)===JSON.stringify(registry.columns[index]));
  if(old&&(!prefix||registry.columns.length<old.columns.length))throw Error('Registered storage can only be extended without moving or replacing its original columns');
  const oldUnits=new Set(old?.columns.flatMap(column=>column.units.map(unit=>unit.unitId))??[]);
  for(const column of registry.columns)for(const unit of column.units)validateNativeWitness(unit,this.witness.queryUnitWitness(registry.dimension,unit),{requireEmpty:!oldUnits.has(unit.unitId)});
  this.gateway.transact({issuer:`columns_register:${operatorId}`,sequence,body:{bankId:registry.bankId,revision:registry.revision,checksum:computeChecksum(JSON.stringify(registry))},now},draft=>{
   if(JSON.stringify(this.registry(draft))!==oldSignature)throw Error('Registered storage changed before publication');
   this.bindings(draft);writeRegistryRecord(this.registryPort(draft),REGISTRY,registry);return {registered:true};
  });
 }
 enable(accountId:string,service:'MARKET'|'REQUESTS',sequence:number,now:number,market?:{stallId:string;displayName:string;location:StallLocation}):PlayerServiceBinding{
  const registry=this.registry();if(!registry)throw Error('An operator must register upstairs storage before services can be enabled');
  return this.gateway.transact({issuer:`services:${accountId}`,sequence,body:{service,stallId:market?.stallId??null},now},draft=>{
   const account=draft.account(accountId);if(!account.bankCardActivated)throw Error('Activate your server card at a teller first');
   const rows=this.bindings(draft);let binding=rows.find(row=>row.accountId===accountId);
   const column=registry.columns.find(c=>binding?c.columnId===binding.columnId:(!rows.some(r=>r.columnId===c.columnId)&&(!market||c.stallId===market.stallId)));
   if(!column)throw Error('No unassigned registered storage column is available');
   if(!this.witness)throw Error('Native storage verification unavailable');
   for(const unit of column.units)validateNativeWitness(unit,this.witness.queryUnitWitness(registry.dimension,unit),{requireEmpty:!binding});
   if(!binding){binding={accountId,columnId:column.columnId,stallId:column.stallId,marketTier:0,requestTier:0,revision:1};rows.push(binding);}
   if(service==='MARKET'&&draft.stalls.get(column.stallId)?.status==='DRAINING')throw Error('Collect remaining market recovery and buffer stock before reopening your stall');
   if(service==='MARKET'&&!draft.stalls.has(column.stallId)){
    if(!market||market.stallId!==column.stallId)throw Error('Choose your assigned market stall');
    if(draft.stalls.has(market.stallId)||[...draft.stalls.values()].some(s=>s.ownerAccountId===accountId))throw Error('Market stall already assigned');
    if(!binding.marketTier){draft.debit(accountId,10);draft.routeFee(10,'stallOpening',now);binding.marketTier=5;}
    const stall:StallRecord={stallId:column.stallId,ownerAccountId:accountId,displayName:market.displayName.slice(0,48),location:market.location,
     status:'ACTIVE',tier:binding.marketTier as 5|10|20,columnId:column.columnId,revision:1,lotIds:[],createdAt:now,updatedAt:now};
    draft.stalls.set(stall.stallId,stall);
   }
   if(service==='REQUESTS')binding.requestTier=binding.requestTier||1;
   binding.revision++;draft.state(BINDINGS,{rows});return binding;
  });
 }
 upgradeRequests(accountId:string,sequence:number,revision:number,now:number):PlayerServiceBinding{
  return this.gateway.transact({issuer:`request_upgrade:${accountId}`,sequence,body:{revision},now},draft=>{
   const rows=this.bindings(draft),binding=rows.find(row=>row.accountId===accountId);
   if(!binding?.requestTier)throw Error('Enable Special Requests at a teller first');
   if(binding.revision!==revision||binding.requestTier!==1)throw Error('Request capacity changed; refresh the teller menu');
   draft.debit(accountId,10);draft.routeFee(10,'requestUpgrade',now);binding.requestTier=5;binding.revision++;draft.state(BINDINGS,{rows});return binding;
  });
 }
}
