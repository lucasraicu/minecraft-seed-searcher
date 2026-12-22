export interface PvPPolicyInput {
  readonly attacker:string;
  readonly target:string;
  readonly sameDimension:boolean;
  readonly attackerProtected:boolean;
  readonly targetProtected:boolean;
  readonly targetWanted:boolean;
  readonly acceptedHunt:boolean;
  readonly gracePeriod:boolean;
  readonly retaliationExpires?:number;
  readonly now:number;
  readonly sameActiveArena:boolean;
  readonly arenaOpponent:boolean;
  readonly attackerInArena:boolean;
  readonly targetInArena:boolean;
  readonly competitive?:boolean;
  readonly wildernessPeace?:boolean;
  readonly sameSocialTeam?:boolean;
  readonly targetRespawnShielded?:boolean;
}
/** Wanted status persists during grace; grace pauses claims/tracking, not permission
 * to fight a wanted target. Retaliation authorizes only the actual prior attacker. */
export function isPlayerAttackAllowed(input:PvPPolicyInput):boolean {
  if(!input.attacker||!input.target||input.attacker===input.target||!input.sameDimension||
    input.attackerProtected||input.targetProtected)return false;
  if(input.attackerInArena||input.targetInArena)return input.sameActiveArena&&input.arenaOpponent;
  if(input.competitive)return input.wildernessPeace===false&&!input.sameSocialTeam&&!input.targetRespawnShielded;
  if(input.gracePeriod)return false;
  return (input.targetWanted&&input.acceptedHunt)||(input.retaliationExpires!==undefined&&input.retaliationExpires>input.now);
}
export function validHunterAttribution(tag:{hunter:string;expires:number;dimension:string}|undefined,now:number,dimension:string):string|undefined {
  return tag&&tag.expires>now&&tag.dimension===dimension?tag.hunter:undefined;
}
