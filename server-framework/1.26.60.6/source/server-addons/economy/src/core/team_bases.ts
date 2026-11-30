import type {FinancialDraft} from './financial_gateway.js';
import type {TeamRecord} from './teams.js';

/** Geometry and its serial belong to Land Claim. Solo-to-team title changes
 * commit in the same financial transaction as the accepted roster change. */
export interface BasePlot {serial:number; owner:string; team:number;}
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
export function soloPlots(port:TeamBasePort,draft:FinancialDraft,account:string):BasePlot[] {
  const native=port.nativeOwner(account),legacy='name:'+draft.account(account).displayName;
  return port.plots().filter(p=>(p.owner===legacy||p.owner==='id:'+native)&&!baseTitle(draft,p));
}
export function adoptSoloBases(port:TeamBasePort,draft:FinancialDraft,team:TeamRecord,account:string,approved:readonly number[]):void {
  port.assertChestClosed(account);
  const solo=soloPlots(port,draft,account), n=teamNumber(team.id);
  if(JSON.stringify(solo.map(p=>p.serial))!==JSON.stringify(approved))throw Error('Your protected land changed. Review the team invitation or submit a new application.');
  const occupied=port.plots().filter(p=>baseTitle(draft,p)===n).length;
  if(occupied+solo.length>2)throw Error('These bases would exceed the two-base team limit. Your land and membership are unchanged. Free a team slot or resolve your solo claims first.');
  for(const plot of solo)draft.state(`base:title:${plot.serial}`,{team:n});
}
