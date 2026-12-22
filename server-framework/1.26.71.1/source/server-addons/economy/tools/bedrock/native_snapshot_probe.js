import {system} from '@minecraft/server';
import {StorageManager} from '../../src/core/storage.js';
import {DEFAULT_ECONOMY_CONFIG} from '../../src/core/types.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
system.run(()=>{
 try{
  const data=new StorageManager(new WorldStoragePort(),DEFAULT_ECONOMY_CONFIG).loadAll();
  if(!data)throw Error('no ledger');
  const {generation,reserveDiamonds,accounts,operations,lots,stalls,recoveries,monetary,auctions,auctionClaims,publicHolds}=data;
  const balances=accounts.map(a=>[a.coins,a.pendingCoins,a.lifetimeSalesCoins,a.revision]);
  const history=operations.slice(-9).map(o=>[o.type,o.status,o.phase,o.amountCoins]);
  const listings=lots.map(l=>[l.status,l.priceCoins,l.count,l.revision,l.escrowSlotKey]);
  const counts=[stalls.length,recoveries.length,auctions?.length,auctionClaims?.length,publicHolds?.length];
  console.warn('[ECONOMY_RECEIPT]'+JSON.stringify({status:'PASS',generation,reserveDiamonds,balances,history,listings,counts,monetary}));
 }catch(e){console.warn('[ECONOMY_RECEIPT]'+JSON.stringify({status:'FAIL',errors:[String(e)]}))}
});
