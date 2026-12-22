import test from 'node:test';
import assert from 'node:assert/strict';
import {mapWallBorder} from '../vendor/worldborder/scripts/map-wall.js';

test('wall projection gets the current 2048-block Overworld geometry only on a server request',()=>{
 const event={id:'economy:map_wall_border',sourceType:'Server',message:'wall_123_1'};
 const settings={enabled:true};
 const bounds={centerX:-384,centerZ:64,size:1024};
 const manager={config:{overworld:settings},geometry:s=>{assert.equal(s,settings);return bounds;}};
 assert.deepEqual(mapWallBorder(manager,event),{request:event.message,x:-384,z:64});
 assert.deepEqual(mapWallBorder(manager,{...event,message:'survey_80_2'}),{request:'survey_80_2',x:-384,z:64});
 for(const change of [{id:'unrelated:test'},{sourceType:'Entity'},{sourceBlock:{}},{message:'bad'}])
   assert.equal(mapWallBorder(manager,{...event,...change}),undefined);
 bounds.size=1023.99;assert.equal(mapWallBorder(manager,event),undefined);
 bounds.size=1024;settings.enabled=false;assert.equal(mapWallBorder(manager,event),undefined);
});

import {DEFAULT_DIMENSION_CONFIG} from '../vendor/worldborder/scripts/constants.js';
test('fresh town centres the 2048-block border on the 8x8 native map grid',()=>{
 const {centerX,centerZ,sizeChunks}=DEFAULT_DIMENSION_CONFIG.overworld;
 assert.deepEqual([centerX,centerZ,sizeChunks],[-64,-64,64]);
 assert.deepEqual([centerX-sizeChunks*16,centerX+sizeChunks*16-1],[-1088,959]);
 assert.deepEqual([DEFAULT_DIMENSION_CONFIG.nether.centerX,DEFAULT_DIMENSION_CONFIG.nether.centerZ],[0,0]);
});
