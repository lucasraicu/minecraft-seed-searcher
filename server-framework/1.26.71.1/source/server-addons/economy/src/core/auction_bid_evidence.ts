import {validatePublicHold,type PublicHoldRecord} from './financial_state.js';
export interface AcceptedCrownBid {amount:number;at:number;revision:number;}
export interface CrownBidderEvidence {kind:'CROWN_BIDDER';auctionId:string;accountId:string;highest:number;acceptedCount:number;recent:AcceptedCrownBid[];}
const key=(auctionId:string,accountId:string)=>`crown-bidder:${auctionId}:${accountId}`;
function read(record:PublicHoldRecord):CrownBidderEvidence{
 validatePublicHold(record);
 const value=JSON.parse(record.payload??'{}').data as CrownBidderEvidence;
 if(record.kind!=='SERVICE_STATE'||record.coins!==0||!value||value.kind!=='CROWN_BIDDER'||typeof value.auctionId!=='string'||!value.auctionId||typeof value.accountId!=='string'||!value.accountId||record.holdId!==key(value.auctionId,value.accountId)||record.ownerAccountId!==value.accountId||!Number.isSafeInteger(value.acceptedCount)||value.acceptedCount<1||!Number.isSafeInteger(value.highest)||value.highest<10||!Array.isArray(value.recent)||!value.recent.length||value.recent.length>16||value.recent.length>value.acceptedCount||value.recent.some((bid,i)=>![bid.amount,bid.at,bid.revision].every(Number.isSafeInteger)||bid.amount<10||bid.at<0||bid.revision<2||i>0&&(bid.amount<=value.recent[i-1].amount||bid.revision<=value.recent[i-1].revision))||value.recent.at(-1)!.amount!==value.highest)throw Error('Accepted auction bidder evidence is corrupt');
 return value;
}
/** Prepare before the bid intent; persist with that bid's one financial commit.
 * Each bidder retains their highest bid and last16 accepted raises, bounded by
 * the existing global8192service-record limit. No cosmetic cap on bidder count.
 */
export function prepareAcceptedCrownBid(records:ReadonlyMap<string,PublicHoldRecord>,auctionId:string,accountId:string,amount:number,revision:number,now:number):PublicHoldRecord{
 const id=key(auctionId,accountId),previous=records.get(id),old=previous?read(previous):undefined;
 if(!previous&&records.size>=8191)throw Error('Financial service capacity reached; auction history needs operator review before further bids');
 const data:CrownBidderEvidence={kind:'CROWN_BIDDER',auctionId,accountId,highest:amount,acceptedCount:(old?.acceptedCount??0)+1,recent:[...(old?.recent??[]),{amount,at:now,revision}].slice(-16)};
 const proposed=validatePublicHold({holdId:id,kind:'SERVICE_STATE',ownerAccountId:accountId,coins:0,status:'HELD',revision:(previous?.revision??0)+1,createdAt:previous?.createdAt??now,payload:JSON.stringify({version:1,data})});
 read(proposed);return proposed;
}
export function crownBidderEvidence(records:ReadonlyMap<string,PublicHoldRecord>,auctionId:string):CrownBidderEvidence[]{
 const rows:CrownBidderEvidence[]=[];
 for(const [id,record] of records)if(id.startsWith(`crown-bidder:${auctionId}:`))rows.push(read(record));
 return rows.sort((a,b)=>b.highest-a.highest||a.accountId.localeCompare(b.accountId)).map(row=>({...row,recent:row.recent.map(bid=>({...bid}))}));
}
