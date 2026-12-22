/** Native item preparation is owned by the auction presentation/item adapter.
 * The finance owner alone authorizes claims and persists intent/final receipts. */
export interface PreparedCrownDelivery {
  readonly day:number;
  /** Observed exact reward description, not client-supplied or inferred lore. */
  readonly manifest:string;
  readonly hasCapacity:boolean;
  readonly nativeQualified:boolean;
  /** Called once, only after a durable intent. No blind retry after ambiguity. */
  deliver(operationId:string):'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS';
}
export interface CrownDeliveryReceipt {
  readonly claimId:string;
  readonly operationId:string;
  readonly status:'CLAIMED'|'PENDING'|'BLOCKED';
  readonly day:number;
}
