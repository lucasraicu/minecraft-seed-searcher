import test from 'node:test';
import assert from 'node:assert/strict';
import * as stalkers from '../vendor/stalkers/scripts/map-surveyor.js';
import * as vcmc from '../vendor/vcmc/scripts/map-surveyor.js';

test('Stalkers and VCMC exclude only the marked surveyor identity', () => {
  const actors = [
    {id:'101', name:'TownMapSurveyor', hasTag:t=>t==='economy:map_surveyor:101'},
    {id:'102', name:'TownMapSurveyor', hasTag:t=>t==='economy:map_surveyor:101'},
    {id:'103', name:'Player', hasTag:()=>false}
  ];
  for(const pack of [stalkers,vcmc]) assert.deepEqual(actors.filter(pack.isGameplayPlayer),actors.slice(1));
});

test('every surveyor helper treats a player gone in the same tick as no surveyor without reading it', async () => {
  const advancements = await import('../vendor/advancements/scripts/core/map-surveyor.js');
  const server = await import('../dedicated/vcmc-server/scripts/map-surveyor.js');
  const gone = {id:'104', isValid:false, get name(){ throw Error("Failed to get property 'name'"); }, hasTag(){ throw Error('InvalidEntityError'); }};
  for (const pack of [stalkers, vcmc, advancements, server]) assert.equal(pack.isMapSurveyor(gone), false);
  assert.equal(server.ignoreSurveySpawn(gone), false);
});
