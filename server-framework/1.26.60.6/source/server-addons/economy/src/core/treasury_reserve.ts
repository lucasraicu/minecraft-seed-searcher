import {FinancialGateway,ROYAL_FREE_HOLD} from './financial_gateway.js';
import type {RoyalDiamondSource} from './ports.js';
import {STAFF_RESERVE_CONFIG as CONFIG,staffRefillPlan,TREASURY_ALERT_INTERVAL_MS,STAFF_REFILL_TARGET_COINS} from './treasury_policy.js';
const MONITOR='royal:staff_reserve_monitor';
export interface StaffReserveLocation {sourceId:string;dimension:string;x:number;y:number;z:number;}
export interface StaffReserveConfig extends StaffReserveLocation {version:1;revision:number;configuredBy:string;configuredAt:number;}
interface Monitor {version:1;active:boolean;shortage:boolean;alertAt:number;}
export interface StaffRefillResult {status:'UNCONFIGURED'|'READY'|'REFILLED'|'SHORTAGE'|'HELD';diamonds:number;freeCoins:number;notice?:string;}
function location(value:StaffReserveLocation):void {
  if(!value||!/^[-a-zA-Z0-9_:./]{1,200}$/.test(value.sourceId)||!['minecraft:overworld','minecraft:nether','minecraft:the_end'].includes(value.dimension)||
    ![value.x,value.y,value.z].every(Number.isSafeInteger)||Math.abs(value.x)>30000000||Math.abs(value.z)>30000000||value.y < -2048||value.y>2048)throw Error('Invalid staff reserve location');
}
function time(now:number):void {if(!Number.isSafeInteger(now)||now<0)throw Error('Invalid reserve monitor time');}
function monitor(value:Monitor|undefined):Monitor {
  const record=value??{version:1,active:false,shortage:false,alertAt:0};
  if(record.version!==1||typeof record.active!=='boolean'||typeof record.shortage!=='boolean'||!Number.isSafeInteger(record.alertAt)||record.alertAt<0)throw Error('Invalid staff reserve monitor');
  return record;
}
/** One registered physical source; all new backing still goes through the
 * engine's existing ROYAL_DEPOSIT intent, verification and recovery fence. */
export class StaffTreasuryReserve<TItem=unknown> {
  constructor(readonly gateway:FinancialGateway<TItem>,private readonly resolve:(config:StaffReserveConfig)=>RoyalDiamondSource|undefined){}
  config():StaffReserveConfig|undefined {
    const config=this.gateway.read<StaffReserveConfig>(CONFIG);if(!config)return;
    location(config);time(config.configuredAt);
    if(config.version!==1||!Number.isSafeInteger(config.revision)||config.revision<1||!config.configuredBy)throw Error('Invalid staff reserve registration');
    return config;
  }
  /** The native authority checks OP, the exact single protected chest, no
   * customer-column overlap, current source identity and fresh preview here. */
  configure(operator:string,source:StaffReserveLocation,expectedRevision:number,now:number,assertAuthorized:()=>void):StaffReserveConfig {
    time(now);location(source);assertAuthorized();
    const previous=this.config();if((previous?.revision??0)!==expectedRevision)throw Error('Staff reserve registration changed; reopen the preview');
    const issuer='staff_reserve_config';
    return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{operator,sourceId:source.sourceId,expectedRevision},now},draft=>{
      assertAuthorized();draft.account(operator);
      const current=draft.data<StaffReserveConfig>(CONFIG);
      if((current?.revision??0)!==expectedRevision)throw Error('Staff reserve registration changed');
      const config:StaffReserveConfig={...source,version:1,revision:expectedRevision+1,configuredBy:operator,configuredAt:now};
      const port=this.resolve(config);if(!port||port.sourceId!==config.sourceId)throw Error('Staff reserve is not a verified protected source');
      port.inspect();draft.state(CONFIG,config);draft.state(MONITOR,{version:1,active:false,shortage:false,alertAt:0} satisfies Monitor);return config;
    });
  }
  verifiedStock():{status:'UNCONFIGURED'|'UNAVAILABLE'|'VERIFIED';diamonds?:number} {
    const config=this.config();if(!config)return {status:'UNCONFIGURED'};
    try{
      const port=this.resolve(config);
      if(!port||port.sourceId!==config.sourceId)return {status:'UNAVAILABLE'};
      const {diamonds}=port.inspect();
      if(!Number.isSafeInteger(diamonds)||diamonds<0||diamonds>27*64)return {status:'UNAVAILABLE'};
      return {status:'VERIFIED',diamonds};
    }catch{return {status:'UNAVAILABLE'};}
  }
  private checkpoint(value:Monitor,now:number):void {
    if(JSON.stringify(this.gateway.read<Monitor>(MONITOR))===JSON.stringify(value))return;
    const issuer='staff_reserve_monitor';
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{active:value.active,shortage:value.shortage,alertAt:value.alertAt},now},draft=>{
      draft.state(MONITOR,value);return {recorded:true};
    });
  }
  tick(now:number):StaffRefillResult {
    time(now);const free=()=>this.gateway.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0;
    const config=this.config();if(!config)return {status:'UNCONFIGURED',diamonds:0,freeCoins:free()};
    if(!this.gateway.ready)return {status:'HELD',diamonds:0,freeCoins:free()};
    const state=monitor(this.gateway.read<Monitor>(MONITOR));
    if(now<state.alertAt)throw Error('Staff reserve monitor clock regressed');
    const initial=staffRefillPlan(free(),0,state.active);
    if(initial.complete){this.checkpoint({...state,active:false,shortage:false},now);return {status:'READY',diamonds:0,freeCoins:free()};}
    let port:RoyalDiamondSource|undefined,stock=0,unavailable=false;
    try{
      port=this.resolve(config);if(!port||port.sourceId!==config.sourceId)throw Error('Registered staff source unavailable');
      stock=port.inspect().diamonds;if(!Number.isSafeInteger(stock)||stock<0)throw Error('Staff diamond stock is unverified');
    }catch{unavailable=true;}
    this.checkpoint({...state,active:true},now);
    const plan=staffRefillPlan(free(),stock,true);let deposited=0;
    if(!unavailable&&plan.diamonds){
      const result=this.gateway.engine.refillFromStaffChest(config.configuredBy,plan.diamonds,port!);
      if(!result.ok){
        // An ambiguous transfer is already fenced by the engine. No new
        // sequence or second removal is attempted while that fence remains.
        if(!this.gateway.ready)return {status:'HELD',diamonds:0,freeCoins:free()};
        unavailable=true;
      }else deposited=result.value.depositedDiamonds;
    }
    const complete=staffRefillPlan(free(),0,true).complete,shortage=!complete;
    const notify=shortage&&(!state.shortage||now>=state.alertAt+TREASURY_ALERT_INTERVAL_MS);
    this.checkpoint({version:1,active:!complete,shortage,alertAt:notify?now:state.alertAt},now);
    return {status:unavailable?'HELD':shortage?'SHORTAGE':deposited?'REFILLED':'READY',diamonds:deposited,freeCoins:free(),
      ...(notify?{notice:`Staff Treasury reserve ${unavailable?'is unavailable':'has insufficient ordinary diamonds'}. Free reserve: ${free()} coins; target: ${STAFF_REFILL_TARGET_COINS}. Existing reward commitments remain protected.`}:{})};
  }
}
