// Read-only paired-check observer: reads biome ids and block types at frozen points.
// Changes no blocks, entities, gamerules or settings. Uses only stable @minecraft/server 2.10.0.
import { world, system } from '@minecraft/server';

world.afterEvents.worldLoad.subscribe(() => console.warn('PAIRED_IDENTITY ' + JSON.stringify({
  seed: world.seed, players: world.getAllPlayers().length,
})));

const nextTick = () => new Promise(resolve => system.run(resolve));
let busy = false;

system.afterEvents.scriptEventReceive.subscribe(async event => {
  if (event.id !== 'paired_check:observe') return;
  if (busy) { console.warn('PAIRED_ERROR duplicate request'); return; }
  busy = true;
  const manager = world.tickingAreaManager;
  const created = [];
  try {
    const points = JSON.parse(event.message).points;
    if (!Array.isArray(points) || points.length > 64) throw Error('Point cap');
    const chunks = new Map();
    for (const p of points) {
      if (p.length !== 4 || !['overworld', 'nether'].includes(p[0]) || !p.slice(1).every(Number.isInteger)) throw Error('Bad point');
      chunks.set(p[0] + ':' + Math.floor(p[1] / 16) + ',' + Math.floor(p[3] / 16), p);
    }
    if (chunks.size > 10) throw Error('Ticking-area cap');
    let index = 0;
    for (const [dimName, x, , z] of chunks.values()) {
      const dim = world.getDimension(dimName);
      const opts = { dimension: dim, from: { x, y: 64, z }, to: { x, y: 64, z } };
      if (!manager.hasCapacity(opts)) throw Error('Ticking-area capacity');
      const id = 'paired_' + index++;
      await manager.createTickingArea(id, opts);
      created.push(id);
      await nextTick();
    }
    const rows = [];
    for (const [dimName, x, y, z] of points) {
      const dim = world.getDimension(dimName);
      try {
        const block = dim.getBlock({ x, y, z });
        rows.push({ dimension: dimName, x, y, z, biome: dim.getBiome({ x, y, z }).id, block: block ? block.typeId : null });
      } catch (error) {
        rows.push({ dimension: dimName, x, y, z, error: String(error) });
      }
    }
    console.warn('PAIRED_RESULT ' + JSON.stringify({ rows }));
  } catch (error) {
    console.warn('PAIRED_ERROR ' + String(error));
  } finally {
    for (const id of created) { try { manager.removeTickingArea(id); } catch (e) { } }
    busy = false;
  }
});
