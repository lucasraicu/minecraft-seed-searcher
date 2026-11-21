import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eligible,SilentMovementPrototype} from './eligibility.mjs';
const hunter={account:'hunter',session:'first',inArena:false,location:{dimension:'minecraft:overworld',x:0,y:65,z:0}};
const target={account:'target',accepted:true,online:true,inArena:false,location:{dimension:'minecraft:overworld',x:100,y:65,z:0}};
test('exact100block sphere and all admission/identity/dimension exclusions',()=>{
 assert.equal(eligible(hunter,[target]),true);
 assert.equal(eligible(hunter,[{...target,location:{...target.location,x:100.01}}]),false);
 for(const patch of [{accepted:false},{online:false},{inArena:true},{account:'hunter'},{location:{...target.location,dimension:'minecraft:nether'}},{location:{...target.location,x:NaN}}])assert.equal(eligible(hunter,[{...target,...patch}]),false);
 assert.equal(eligible({...hunter,inArena:true},[target]),false);
});
test('multiple targets compose by OR and stable state does not spam native events',()=>{
 const events=[],controller=new SilentMovementPrototype((_hunter,event)=>events.push(event));
 controller.update(hunter,[target]);controller.update(hunter,[target]);
 assert.deepEqual(events,['qualification:silent_movement_off','qualification:silent_movement_on']);
 controller.update(hunter,[{...target,accepted:false},{...target,account:'second'}]);assert.equal(events.length,2);
 controller.update(hunter,[{...target,accepted:false}]);controller.update(hunter,[]);
 assert.equal(events.at(-1),'qualification:silent_movement_off');assert.equal(events.length,3);
});
test('new session establishes OFF and stale logout cannot remove the replacement state',()=>{
 const events=[],controller=new SilentMovementPrototype((who,event)=>events.push([who.session,event]));
 controller.update(hunter,[target]);const replacement={...hunter,session:'new'};
 controller.update(replacement,[target]);controller.logout(hunter.account,'first');controller.update(replacement,[target]);
 assert.equal(events.length,4);assert.deepEqual(events[2],['new','qualification:silent_movement_off']);
});
test('failed event is not acknowledged as enabled',()=>{
 let attempts=0;const controller=new SilentMovementPrototype((_hunter,event)=>{if(event.endsWith('_on')){attempts++;throw Error('Native event failure');}});
 assert.throws(()=>controller.update(hunter,[target]),/failure/);assert.throws(()=>controller.update(hunter,[target]),/failure/);assert.equal(attempts,2);
});
