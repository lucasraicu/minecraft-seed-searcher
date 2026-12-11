import test from 'node:test';
import assert from 'node:assert/strict';
import { projectWallMarker } from '../../src/core/map_wall_projection.js';
import { civicTransform } from '../../src/runtime/civic_structures.js';
import { CIVIC_CATALOG } from '../../src/runtime/civic_catalog.js';
test('tile centres project onto the matching commissioned frame at all four rotations',()=>{
  const map=CIVIC_CATALOG.map, origin={x:-75,y:64,z:12}, border={x:-400,z:320};
  for (const rotation of [0,90,180,270] as const) {
    const frame=(i:number)=>civicTransform(map.frames[i],origin,rotation,map.dimensions[0],map.dimensions[2]);
    const project=(x:number,z:number)=>projectWallMarker(frame(0),frame(7),frame(56),border,{x,z});
    for(let i=0;i<64;i++){
      const dot=project(border.x-896+(i%8)*256,border.z-896+Math.floor(i/8)*256)!;
      assert.deepEqual([Math.floor(dot.x),Math.floor(dot.y),Math.floor(dot.z)],Object.values({x:frame(i).x,y:frame(i).y,z:frame(i).z}));
    }
    const a=project(border.x-768-.01,border.z)!, b=project(border.x-768+.01,border.z)!;
    assert.ok(Math.abs(Math.hypot(b.x-a.x,b.z-a.z)-.02/256)<1e-10);
    assert.ok(project(border.x-1024,border.z-1024));
    assert.equal(project(border.x+1024,border.z),undefined);
    assert.equal(project(border.x,border.z-1024.01),undefined);
    assert.equal(project(NaN,border.z),undefined);
  }
});
