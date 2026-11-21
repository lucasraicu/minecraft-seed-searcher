import type {Container,ItemStack} from '@minecraft/server';
import type {RoyalDiamondSource} from '../core/ports.js';
import type {StaffReserveConfig} from '../core/treasury_reserve.js';
import {isOrdinaryDiamond} from './inventory.js';
export interface StaffReserveAccess {
  /** Return only the loaded, single27-slot chest at the exact protected staff
   * point, outside all customer columns. Never create or clear blocks here. */
  container(config:StaffReserveConfig):Container;
  registration():StaffReserveConfig|undefined;
}
/** Reads and writes real chest slots. A changed/unknown native effect throws;
 * the existing engine deposit intent then holds it for explicit recovery. */
export class NativeStaffDiamondSource implements RoyalDiamondSource {
  readonly sourceId:string;
  constructor(private readonly config:StaffReserveConfig,private readonly access:StaffReserveAccess){this.sourceId=config.sourceId;}
  private snapshot():{container:Container;slots:Array<number|null>;manifest:string;diamonds:number}{
    const container=this.access.container(this.config);
    if(!container||container.size!==27)throw Error('Staff reserve must remain a single27-slot chest');
    const slots:Array<number|null>=[];let diamonds=0;
    for(let slot=0;slot<27;slot++){
      const item=container.getItem(slot);
      if(!item){slots.push(null);continue;}
      if(!isOrdinaryDiamond(item)||!Number.isSafeInteger(item.amount)||item.amount<1||item.amount>64)throw Error('Staff chest accepts only ordinary diamonds');
      slots.push(item.amount);diamonds+=item.amount;
    }
    const manifest=JSON.stringify({sourceId:this.sourceId,revision:this.config.revision,slots});
    return {container,slots,manifest,diamonds};
  }
  inspect():{diamonds:number;manifest:string}{const {diamonds,manifest}=this.snapshot();return {diamonds,manifest};}
  private current():void {
    const current=this.access.registration();
    if(!current||(['version','revision','configuredBy','configuredAt','sourceId','dimension','x','y','z'] as const).some(key=>current[key]!==this.config[key]))throw Error('Staff source registration changed');
  }
  removeDiamonds(count:number,expectedManifest:string):{success:boolean;removedCount:number}{
    if(!Number.isSafeInteger(count)||count<1||count>500)throw Error('Invalid staff chest removal');
    this.current();let before=this.snapshot();
    if(before.manifest!==expectedManifest||before.diamonds<count)return {success:false,removedCount:0};
    let remaining=count;
    for(let slot=0;slot<27&&remaining;slot++){
      const amount=before.slots[slot];if(!amount)continue;
      this.current();const observed=this.snapshot();
      if(observed.manifest!==before.manifest)throw Error('Staff chest changed during diamond custody');
      const take=Math.min(remaining,amount),next=amount===take?undefined:observed.container.getItem(slot)!.clone();
      if(next)next.amount=amount-take;
      const expected=[...before.slots];expected[slot]=amount===take?null:amount-take;
      observed.container.setItem(slot,next as ItemStack|undefined);
      const after=this.snapshot();
      if(JSON.stringify(after.slots)!==JSON.stringify(expected)||after.diamonds!==before.diamonds-take)throw Error('Staff diamond removal readback is uncertain');
      before=after;remaining-=take;
    }
    this.current();return {success:remaining===0,removedCount:count-remaining};
  }
}
