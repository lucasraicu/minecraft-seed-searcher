import type {FinancialDraft} from './financial_gateway.js';
import type {TeamRecord} from './teams.js';

/** Geometry and its serial belong to Land Claim. Solo-to-team title changes
 * commit in the same financial transaction as the accepted roster change. */
export interface BasePlot {serial:number; owner:string; team:number;name?:string;published?:boolean;}
export interface TeamBasePort {
  plots():BasePlot[];
  nativeOwner(account:string):string|undefined;
  assertChestClosed(account:string):void;
  invalidate():void;
  publish():void;
}
export function teamNumber(id:string):number {
  if(!/^team_[1-9]\d*$/.test(id))throw Error('Invalid team identity for land ownership');
  const value=Number(id.slice(5));
  if(!Number.isSafeInteger(value)||value>134217726)throw Error('Team identity exceeds the land registry');
  return value;
}
export function baseTitle(draft:FinancialDraft,plot:BasePlot):number {
  return plot.team || draft.data<{team:number}>(`base:title:${plot.serial}`)?.team || 0;
}
export function ownedSoloPlots(plots:BasePlot[],native:string|undefined,name:string,priorGrace:(plot:BasePlot)=>boolean):BasePlot[] {
  return plots.filter(plot=>{
    if(native&&plot.owner==='id:'+native)return true;
    if(plot.owner!=='name:'+name)return false;
    if(priorGrace(plot))return true;
    throw Error('Land Claim still needs to verify your name-owned house. Reopen Teams after it links your player ID, or ask an operator to review the owner.');
  });
}
export interface BaseGrace{serial:number;account:string;owner:string;teamId:string;until:number;}
export const graceKey=(serial:number)=>'base:grace:'+serial;
export function beginBaseGrace(port:TeamBasePort,draft:FinancialDraft,team:TeamRecord,account:string,approved:readonly number[],now:number):void{
  port.assertChestClosed(account);
  const plots=ownedSoloPlots(port.plots().filter(plot=>!baseTitle(draft,plot)),port.nativeOwner(account),draft.account(account).displayName,plot=>{
    const grace=draft.data<BaseGrace>(graceKey(plot.serial));return grace?.account===account&&grace.owner===plot.owner;
  });
  if(JSON.stringify(plots.map(plot=>plot.serial))!==JSON.stringify(approved))throw Error('Your protected land changed. Review the team invitation or submit a new application.');
  for(const plot of plots){
    const key=graceKey(plot.serial),previous=draft.data<BaseGrace>(key);
    // A subsequent roster change never extends an existing protection window.
    const until=previous?.owner===plot.owner?previous.until:now+86_400_000;
    draft.state(key,{serial:plot.serial,account,owner:plot.owner,teamId:team.id,until});
  }
}
