import type { SeedCandidate } from '../types';

export interface ScoreRow { label: string; detail: string; points?: number }
export interface ScoreTile {
  label: string;
  points: number;
  max?: number;
  hint?: string;
  rule: string;
  rows: ScoreRow[];
}

type Schedule = Record<string, [number, number[]]>;
// Each entry gives the first count that earns points, followed by the increments.
// These mirror dynamic_v2_score and dynamic_v3_score in realm/blueprint.py.
const coreV3: Schedule = {
  mansion: [2,[45,25]], stronghold: [2,[30,20]], monument: [2,[25,15,10]], village: [7,[10,10,10,10,10]],
  trial_chamber: [9,[10,10,10,8,7]], ancient_city: [3,[20,20,15,10]], desert_pyramid: [2,[25,20,15]],
  outpost: [2,[20,20,10]], fortress: [2,[20,15,15]], bastion: [3,[20,15,15]], ruined_portal: [9,[5,5,5,5]],
  shipwreck: [5,[5,5,5,5]], mineshaft: [11,[2,2,2,2,2,2,2,2,2,2]],
};
const optionalV3: Schedule = {
  jungle_temple: [1,[20,20,10]], swamp_hut: [1,[25,15,10]], trail_ruins: [1,[25,15,10]],
  igloo: [1,[30,20]], ocean_ruin: [1,[10,10]], buried_treasure: [1,[10,10,5,5]],
};
const coreV2: Schedule = {
  mansion: [2,[50]], stronghold: [2,[35]], monument: [2,[35]], village: [10,[25,10,5]],
  trial_chamber: [9,[10,10,10]], ancient_city: [5,[25]], desert_pyramid: [4,[20]], jungle_temple: [4,[20]],
  outpost: [3,[20]], fortress: [3,[20]], bastion: [3,[20]], ruined_portal: [8,[5,5]],
  shipwreck: [7,[5,5]], mineshaft: [16,[1,1,1,1,1]],
};
const optionalV2: Schedule = {
  swamp_hut: [1,[20,10]], trail_ruins: [1,[15,10]], ocean_ruin: [1,[10,10]],
  buried_treasure: [1,[6,6,6,6]], igloo: [1,[10,5]],
};
const luxuries: [string[],number,number][] = [
  [['cherry_grove'],25,25], [['badlands','wooded_badlands','eroded_badlands'],35,20],
  [['mushroom_fields'],40,25], [['pale_garden'],35,25], [['old_growth_pine_taiga','old_growth_spruce_taiga'],20,15],
  [['flower_forest'],15,10], [['bamboo_jungle'],10,10], [['warm_ocean'],20,15], [['ice_spikes'],25,15],
  [['savanna','savanna_plateau','windswept_savanna','shattered_savanna'],15,15],
];
const name = (key: string) => key.replaceAll('_',' ').replace(/^./, c => c.toUpperCase());
const sum = (numbers: number[]) => numbers.reduce((a,b) => a+b,0);
const cap = (schedule: Schedule) => sum(Object.values(schedule).map(([,steps]) => sum(steps)));
const coords = (p?: number[] | null) => p?.join(', ') ?? 'Coordinates unavailable';

function structureRows(candidate: SeedCandidate, schedule: Schedule): ScoreRow[] {
  return Object.entries(schedule).map(([type,[first, steps]]) => {
    const points = new Set(candidate.structures.filter(s => s.viable && s.type === type).map(s => `${s.x}, ${s.z}`));
    return {label: name(type), points: sum(steps.slice(0,Math.max(0,points.size-first+1))),
      detail: `${points.size} recorded · bonus starts at ${first} · up to ${sum(steps)} pts`};
  });
}

function biomeRows(candidate: SeedCandidate, v3: boolean, ice: boolean): ScoreRow[] {
  const samples = [...candidate.biomeSamples ?? [], ...Object.values(candidate.biomeWitnesses ?? {})];
  const families: typeof luxuries = ice ? [...luxuries, [['ice_caves'],25,0]] : luxuries;
  const rows: ScoreRow[] = [];
  const possible: ScoreRow[] = [];
  const rawNames = new Set(candidate.biomes ?? []);
  for (const [members,v3Points,v2Points] of families) {
    const cave = members[0] === 'ice_caves';
    const sample = samples.find(s => members.includes(s?.biome) && Array.isArray(s.coordinate)
      && (cave ? [-48,0].includes(s.coordinate[1]) : s.coordinate[1] === 63));
    const points = v3 ? v3Points : v2Points;
    if (sample) rows.push({label:name(sample.biome), detail:`Sample at ${coords(sample.coordinate)} (X, Y, Z)`, points});
    else if (members.some(m => rawNames.has(m))) possible.push({
      label:members.filter(m => rawNames.has(m)).map(name).join(' / '),
      detail:'Scoring family confirmed by the saved total; sample coordinates unavailable.', points});
  }
  const variety = (count: number) => v3 && count >= 5 ? (count >= 7 ? 25 : 10) : 0;
  // Raw names cover all heights. Attribute an unsampled family only when every
  // possible contributor is required to reach the recorded score.
  const upper = sum([...rows,...possible].map(r => r.points ?? 0)) + variety(rows.length+possible.length);
  if (upper === candidate.scoreComponents?.luxury_biomes) rows.push(...possible);
  const varietyPoints = variety(rows.length);
  if (varietyPoints) rows.push({label:'Variety bonus',detail:`${rows.length} scoring families shown`,points:varietyPoints});
  return rows;
}

export function scoreDetails(c: SeedCandidate, gameVersion?: string) {
  const s = c.scoreComponents ?? {};
  const v3 = (c.screeningRevision ?? s.score_revision) === 'dynamic-envelope-2048-v3';
  const ice = v3 && gameVersion === '26.70';
  const core = v3 ? coreV3 : coreV2, optional = v3 ? optionalV3 : optionalV2;
  const hub = s.hub_bonus ?? c.scoreComponents?.hubBonus ?? 0;
  const nether = c.netherCoreBonus ?? s.nether_core_bonus ?? 0;
  const scenic = c.scenicBonus ?? s.scenic_bonus ?? 0, spread = c.villageSpreadBonus ?? s.village_spread_bonus ?? 0;
  const treasure = c.treasureBastionBonus ?? s.treasure_bastion_bonus ?? (c.treasureBastion ? (v3 ? 20 : 15) : 0);
  const center = c.evaluationCenter;
  const aroundHub = c.structures.filter(m => center && m.viable && m.dimension === 'overworld'
    && Math.hypot(m.x-center[0],m.z-center[1]) <= 512
    && ['desert_pyramid','jungle_temple','outpost','ruined_portal',...(v3 ? ['ancient_city'] : [])].includes(m.type));
  const hubRows: ScoreRow[] = [{label:'Evaluation centre', detail:coords(center)},
    {label:'Nearest qualifying village', detail:c.starterHubVillage ? coords(c.starterHubVillage) : 'No location recorded'},
    ...aroundHub.map(m => ({label:m.name, detail:`${m.x}, ${m.z} · ${Math.round(m.distanceToHub ?? Math.hypot(m.x-center![0],m.z-center![1]))} blocks from centre`}))];
  const portal = center?.map(n => Math.floor(n/8));
  const netherRows: ScoreRow[] = ['fortress','bastion'].map(type => {
    const near = c.structures.filter(m => m.type === type && m.viable && portal && Math.hypot(m.x-portal[0],m.z-portal[1]) <= 256);
    return {label:name(type), detail:near.length ? near.map(m => `(${m.x}, ${m.z})`).join(' · ') : 'No nearby start shown', points:near.length ? 10 : 0};
  });
  const spatial: ScoreTile[] = [
    {label:'Starter Hub',points:hub,max:v3?45:40,hint:c.starterHubVillage ? 'Village ('+coords(c.starterHubVillage)+')' : undefined,
      rule:`A village within 256 blocks earns ${v3?15:10} points, or ${v3?10:6} within 512. Nearby qualifying structures add up to 30 more.`, rows:hubRows},
    {label:'Nether Portal Core',points:nether,max:v3?20:0,rule:v3?'Earn 10 points each for a fortress and a bastion within 256 Nether blocks of the scaled centre.':'This bonus applies to dynamic-v3.',
      rows:v3 ? [{label:'Nether centre',detail:coords(portal)},...netherRows] : []},
    {label:'Scenic River',points:scenic,max:v3?25:20,hint:c.scenicWitness ? 'Pair ('+coords(c.scenicWitness)+')' : undefined,
      rule:'A scenic surface sample within 192 blocks of the centre must have a river sample within 128 blocks.',
      rows:[{label:'Scenic sample',detail:coords(c.scenicWitness)}, {label:'River sample',detail:coords(c.riverWitness)}]},
    {label:'Village Spread',points:spread,max:v3?25:15,hint:c.villageTriple?.length ? 'Three quadrants' : undefined,
      rule:'Three villages must occupy three different quadrants around the centre, with at least 256 blocks between each pair.',
      rows:(c.villageTriple ?? []).map((p,i) => ({label:`Village ${i+1}`,detail:coords(p)}))},
    {label:'Treasure Bastion',points:treasure,max:v3?20:15,hint:treasure ? 'Treasure variant' : undefined,
      rule:`A treasure-type bastion inside the Nether window earns this bonus once. It counts toward ${v3?'Spatial & Nether':'Optional Structures'}.`,
      rows:[{label:'Treasure variant',detail:treasure ? 'Predicted inside the Nether window' : 'No bonus awarded'},
        {label:'Bastion starts in the window',detail:c.structures.filter(m=>m.viable && m.type==='bastion').map(m=>`(${m.x}, ${m.z})`).join(' · ') || 'None recorded'}]},
  ];
  const optRows = structureRows(c,optional);
  if (!v3) optRows.push({label:'Treasure bastion',detail:'Variant bonus',points:treasure});
  const luxuryMax = v3 ? (ice ? 290 : gameVersion==='26.52' ? 265 : undefined) : 175;
  const activeSpatial = v3 ? spatial : [spatial[0],spatial[2],spatial[3]];
  const categories: ScoreTile[] = [
    {label:'Core Surplus',points:s.core_surplus ?? 0,max:cap(core),rule:'Extra structures above each scoring threshold earn the points below.',rows:structureRows(c,core)},
    {label:'Optional Structures',points:s.optional_bonus ?? 0,max:cap(optional)+(v3?0:15),rule:'Each structure has its own bonus schedule and point limit.',rows:optRows},
    {label:'Luxury Biomes',points:s.luxury_biomes ?? 0,max:luxuryMax,rule:'Each qualifying biome family scores once. The dashboard shows a sample of the saved biome observations.',rows:biomeRows(c,v3,ice)},
    {label:'Spatial & Nether',points:sum(activeSpatial.map(t=>t.points)),max:sum(activeSpatial.map(t=>t.max ?? 0)),rule:'Location bonuses earned around this evaluation centre.',rows:activeSpatial.map(t=>({label:t.label,points:t.points,detail:t.hint ?? `Up to ${t.max} pts`}))},
  ];
  return {categories, spatial, totalMax:luxuryMax == null ? undefined : sum(categories.map(t=>t.max ?? 0)), v3};
}
