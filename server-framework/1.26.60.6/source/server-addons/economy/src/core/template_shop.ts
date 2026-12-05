import {FinancialGateway} from './financial_gateway.js';
export const NETHERITE_TEMPLATE_ITEM='minecraft:netherite_upgrade_smithing_template';
export const NETHERITE_TEMPLATE_PRICE=100;
export interface TemplatePurchasePlan {hasCapacity:boolean;manifest:string;deliver:()=> 'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS';}
export interface TemplatePurchase {sequence:number;phase:'INTENT'|'DELIVERED'|'REFUNDED';manifest:string;}
/** Uses the existing financial root. Native intent is durable before a single item write. */
export class TemplateShop {
 constructor(readonly gateway:FinancialGateway){}
 issuer(account:string):string{return `template_shop:${account}`;}
 record(account:string):TemplatePurchase|undefined{return this.gateway.read(`template:purchase:${account}`);}
 reconcileDelivered(account:string,manifest:string,now:number):void{
  const saved=this.record(account);if(!saved||saved.phase!=='INTENT'||saved.manifest!==manifest)throw Error('No matching saved template intent');
  const issuer=this.issuer(account);this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{reconcile:saved.sequence,manifest},now},draft=>{
   const current=draft.data<TemplatePurchase>(`template:purchase:${account}`);if(current?.phase!=='INTENT'||current.manifest!==manifest)throw Error('Template intent changed');
   draft.reduce(`template:escrow:${account}`,100);draft.routeFee(100,'templatePurchase');draft.state(`template:purchase:${account}`,{...current,phase:'DELIVERED'});return {confirmed:true};
  });
 }
 purchase(account:string,sequence:number,plan:TemplatePurchasePlan,now:number):Readonly<TemplatePurchase>{
  const previous=this.record(account);
  if(previous?.sequence===sequence){if(previous.phase==='DELIVERED')return previous;throw Error('This purchase already has a saved outcome; do not retry delivery');}
  if(previous?.phase==='INTENT')throw Error('An earlier template delivery needs operator review; payment is held safely');
  if(!plan.hasCapacity)throw Error('Keep one inventory slot empty; no coins were charged');
  if(!plan.manifest||plan.manifest.length>256)throw Error('Invalid template delivery manifest');
  const issuer=this.issuer(account),key=`template:purchase:${account}`,hold=`template:escrow:${account}`;
  const intent=this.gateway.transact({issuer,sequence,body:{item:NETHERITE_TEMPLATE_ITEM,price:100,manifest:plan.manifest},now},draft=>{
   draft.debit(account,NETHERITE_TEMPLATE_PRICE);
   draft.put(hold,'SALE_ESCROW',NETHERITE_TEMPLATE_PRICE,{kind:'TEMPLATE_PURCHASE',sequence},account);
   const record:TemplatePurchase={sequence,phase:'INTENT',manifest:plan.manifest};draft.state(key,record);return record;
  });
  let delivery:'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS'='AMBIGUOUS';
  try{delivery=plan.deliver();}catch{/* A native exception is not proof of no item delivery. */}
  if(delivery==='AMBIGUOUS')throw Error('Template delivery could not be confirmed. The 100 coins remain held for operator review; do not retry');
  return this.gateway.transact({issuer,sequence:sequence+1,body:{settle:sequence,delivery},now},draft=>{
   const saved=draft.data<TemplatePurchase>(key);
   if(saved?.sequence!==intent.sequence||saved.phase!=='INTENT'||saved.manifest!==plan.manifest)throw Error('Template purchase state changed');
   if(delivery==='DELIVERED'){draft.reduce(hold,NETHERITE_TEMPLATE_PRICE);draft.routeFee(NETHERITE_TEMPLATE_PRICE,'templatePurchase');}
   else draft.pay(hold,account,NETHERITE_TEMPLATE_PRICE,`template:refund:${account}:${sequence}`);
   const result:TemplatePurchase={...saved,phase:delivery==='DELIVERED'?'DELIVERED':'REFUNDED'};draft.state(key,result);return result;
  });
 }
}
