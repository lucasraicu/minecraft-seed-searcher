import {validateListingCatalog,type ListingCatalog,type ListingComponent} from './market_listing.js';
export interface RecoveryPiece {copyId:string;component:number;escrowSlotKey:string;count:number;delivered:number;phase:'PENDING'|'INTENT'|'CLAIMED'|'BLOCKED';}
/** One existing recovery record can describe a whole purchase. Metadata is
 * stored once per component type, rather than repeated for all96physical stacks. */
export interface RecoveryCargo {version:1;name:string;components:ListingComponent[];pieces:RecoveryPiece[];}
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value)) as T;
export function validateRecoveryCargo(cargo:RecoveryCargo):void {
 if(!cargo||cargo.version!==1)throw Error('Unsupported composite recovery');
 validateListingCatalog({version:1,name:cargo.name,components:cargo.components,stock:[],offers:[]},1);
 if(!Array.isArray(cargo.pieces)||cargo.pieces.length<1||cargo.pieces.length>96)throw Error('Composite recovery requires one to 96 actual stock pieces');
 const keys=new Set<string>();
 for(const piece of cargo.pieces){
  if(!piece||typeof piece.copyId!=='string'||!piece.copyId||piece.copyId.length>128||!Number.isSafeInteger(piece.component)||piece.component<0||piece.component>=cargo.components.length||typeof piece.escrowSlotKey!=='string'||!piece.escrowSlotKey.startsWith('esc_')||piece.escrowSlotKey.length>256||keys.has(piece.escrowSlotKey))throw Error('Composite recovery custody identity changed');keys.add(piece.escrowSlotKey);
  if(piece.count!==cargo.components[piece.component].quantity||!Number.isSafeInteger(piece.delivered)||piece.delivered<0||piece.delivered>piece.count||!['PENDING','INTENT','CLAIMED','BLOCKED'].includes(piece.phase)||(piece.phase==='CLAIMED')!==(piece.delivered===piece.count))throw Error('Composite recovery quantity evidence changed');
 }
}
export function cargoFromListing(catalog:ListingCatalog):RecoveryCargo {
 const cargo:RecoveryCargo={version:1,name:catalog.name,components:clone(catalog.components),pieces:catalog.stock.flatMap(copy=>copy.escrowSlotKeys.map((escrowSlotKey,component)=>({copyId:copy.copyId,component,escrowSlotKey,count:catalog.components[component].quantity,delivered:0,phase:'PENDING' as const})))};
 validateRecoveryCargo(cargo);return cargo;
}
export function cargoRemaining(cargo:RecoveryCargo):number {validateRecoveryCargo(cargo);return cargo.pieces.reduce((sum,piece)=>sum+piece.count-piece.delivered,0);}
export function cargoClaimable(cargo:RecoveryCargo):boolean {validateRecoveryCargo(cargo);return cargo.pieces.some(piece=>piece.phase==='PENDING');}
