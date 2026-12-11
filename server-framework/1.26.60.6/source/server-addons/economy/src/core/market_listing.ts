import type {ItemPreview,LotRecord} from './types.js';

export const MAX_PACK_COMPONENTS=6,MAX_CHECKOUT_COPIES=16,MAX_QUANTITY_OFFERS=3;
/** Legacy saved offers. New purchases always use the listing base price. The total applied at minimumCopies. Larger checkouts use that same rate,
 * rounded up to a whole coin. One eligible rate is selected; offers never stack. */
export interface QuantityOffer {minimumCopies:number;totalCoins:number;}
export interface ListingComponent {quantity:number;nativeMaxStack:number;identity:string;preview:ItemPreview;}
export interface ListingCopy {copyId:string;escrowSlotKeys:string[];}
export interface ListingCatalog {version:1;kind?:'PACK'|'LOT';name:string;components:ListingComponent[];stock:ListingCopy[];offers:QuantityOffer[];}
export interface ListingQuote {
 lotId:string;revision:number;copies:number;priceCoins:number;baseCoins:number;savingCoins:number;
 components:Array<{quantity:number;identity:string;preview:ItemPreview}>;stock:ListingCopy[];
}
const integer=(value:number,min:number,max:number,label:string)=>{if(!Number.isSafeInteger(value)||value<min||value>max)throw Error(`Invalid ${label}`);};
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value)) as T;
function total(base:number,copies:number,offers:readonly QuantityOffer[]):number {
 let result=base*copies;
 for(const offer of offers)if(copies>=offer.minimumCopies)result=Math.min(result,Math.ceil(offer.totalCoins*copies/offer.minimumCopies));
 return result;
}
export function validateQuantityOffers(base:number,offers:readonly QuantityOffer[]):void {
 integer(base,1,9999,'whole-listing price');
 if(!Array.isArray(offers)||offers.length>MAX_QUANTITY_OFFERS)throw Error('At most three quantity offers are allowed');
 const seen=new Set<number>();let previousQuantity=1,previousTotal=base;
 for(const offer of offers){
  if(!offer||typeof offer!=='object')throw Error('Invalid quantity offer');
  integer(offer.minimumCopies,2,MAX_CHECKOUT_COPIES,'offer quantity');integer(offer.totalCoins,1,9999*MAX_CHECKOUT_COPIES,'offer total');
  if(seen.has(offer.minimumCopies)||offer.minimumCopies<=previousQuantity||offer.totalCoins<previousTotal||offer.totalCoins*previousQuantity>=previousTotal*offer.minimumCopies||offer.totalCoins>=base*offer.minimumCopies)throw Error('Offers must have increasing quantities and totals below the base price');
  seen.add(offer.minimumCopies);previousQuantity=offer.minimumCopies;previousTotal=offer.totalCoins;
 }
 let previous=0;
 for(let quantity=1;quantity<=MAX_CHECKOUT_COPIES;quantity++){
  const current=total(base,quantity,offers);if(current<previous)throw Error('A larger checkout cannot cost less than a smaller checkout');previous=current;
 }
}
export function validateListingCatalog(catalog:ListingCatalog,base:number):void {
 if(!catalog||catalog.version!==1||catalog.kind!==undefined&&!['PACK','LOT'].includes(catalog.kind)||typeof catalog.name!=='string'||!catalog.name.trim()||Array.from(catalog.name).length>48||/[\x00-\x1f\x7f§]/.test(catalog.name))throw Error('Choose a listing name of at most48plain characters');
 if(!Array.isArray(catalog.components)||catalog.components.length<1||catalog.components.length>MAX_PACK_COMPONENTS)throw Error('A listing requires one to six exact components');
 for(const component of catalog.components){
  if(!component||typeof component.identity!=='string'||!component.identity||component.identity.length>12000||!component.preview||typeof component.preview.typeId!=='string'||!component.preview.typeId)throw Error('Exact component identity is unavailable');
  integer(component.nativeMaxStack,1,255,'native maximum stack');integer(component.quantity,1,component.nativeMaxStack,'component quantity');
  if(component.preview.amount!==component.quantity)throw Error('Component preview quantity changed');
 }
 if(!Array.isArray(catalog.stock)||catalog.stock.length>MAX_CHECKOUT_COPIES)throw Error('A listing holds at most16complete copies');
 const copyIds=new Set<string>(),addresses=new Set<string>();
 for(const copy of catalog.stock){
  if(!copy||typeof copy.copyId!=='string'||!copy.copyId||copy.copyId.length>128||copyIds.has(copy.copyId)||!Array.isArray(copy.escrowSlotKeys)||copy.escrowSlotKeys.length!==catalog.components.length)throw Error('Every stock copy needs one distinct custody address per component');copyIds.add(copy.copyId);
  for(const key of copy.escrowSlotKeys){if(typeof key!=='string'||!key.startsWith('esc_')||key.length>256||addresses.has(key))throw Error('Sale stock cannot share custody addresses or use display samples');addresses.add(key);}
 }
 validateQuantityOffers(base,catalog.offers);
}
/** Old lots remain one complete copy in their existing physical slot. This is a
 * read-only shape conversion: no item moves, inferred stock or new custody. */
export function normalizeListing(lot:Readonly<LotRecord>,catalog?:ListingCatalog):ListingCatalog {
 if(catalog){validateListingCatalog(catalog,lot.priceCoins);return clone(catalog);}
 return {version:1,name:lot.itemPreview.nameTag||lot.itemPreview.typeId,components:[{quantity:lot.count,nativeMaxStack:lot.count,identity:'legacy-native-slot',preview:{...clone(lot.itemPreview),amount:lot.count}}],stock:lot.status==='ACTIVE'?[{copyId:lot.lotId,escrowSlotKeys:[lot.escrowSlotKey]}]:[],offers:[]};
}
export function quoteListing(lot:Readonly<LotRecord>,copies:number,catalog?:ListingCatalog):ListingQuote {
 integer(copies,1,MAX_CHECKOUT_COPIES,'checkout quantity');
 if(lot.status!=='ACTIVE')throw Error('This listing is no longer available');
 const listing=normalizeListing(lot,catalog);if(listing.stock.length<copies)throw Error('Not enough complete listing copies remain');
 const priceCoins = lot.priceCoins * copies;
 return {lotId:lot.lotId,revision:lot.revision,copies,priceCoins,baseCoins:priceCoins,savingCoins:0,
  components:listing.components.map(c=>({quantity:c.quantity*copies,identity:c.identity,preview:{...clone(c.preview),amount:c.quantity*copies}})),stock:clone(listing.stock.slice(0,copies))};
}
