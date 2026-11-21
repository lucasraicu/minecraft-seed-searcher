const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {createRequire} = require('node:module');
const root = path.resolve(__dirname, '../..');
const req = createRequire(path.join(root, 'web-ui/package.json'));
const ts = req('typescript');
const React = req('react');
const {renderToStaticMarkup} = req('react-dom/server');
const source = fs.readFileSync(path.join(root,'web-ui/src/catalog/SeedRollModal.tsx'),'utf8');
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const mod = {exports:{}};
vm.runInNewContext(compiled,{
  module:mod,exports:mod.exports,
  require:id=>id==='./constants'?{featureLabel:x=>x,getFeatureIcon:()=>''}:req(id),
  localStorage:{getItem(){const e=new Error('Storage access denied');e.name='SecurityError';throw e;}},
});
let observed;
try {renderToStaticMarkup(React.createElement(mod.exports.SeedRollModal,{
  isOpen:false,onClose(){},candidates:[],onInspect(){},tier:'owner',
}));} catch(e) {observed={name:e.name,message:e.message};}
assert.equal(observed?.name,'SecurityError');
const findings={closedModalRenderThrows:observed};

// Deterministic hook-state harness: preserve component state through a pool change.
const slots=[],deps=[];let cursor=0,pending=[];
const hooks={
  useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useEffect(fn,next){const i=cursor++;if(!deps[i]||next.some((v,j)=>v!==deps[i][j]))pending.push(fn);deps[i]=next;},
};
const mod2={exports:{}};
vm.runInNewContext(compiled,{module:mod2,exports:mod2.exports,require:id=>id==='react'?hooks:id==='./constants'?{featureLabel:x=>x,getFeatureIcon:()=>''}:req(id),localStorage:{getItem(){return null;}}});
const a={seed:'111',world_id:'a',layout_id:'la',score:1,contributions:[]};
const b={seed:'222',world_id:'b',layout_id:'lb',score:2,contributions:[]};
function render(isOpen,candidates){cursor=0;pending=[];const tree=mod2.exports.SeedRollModal({isOpen,candidates,onClose(){},onInspect(){},tier:'owner'});pending.forEach(fn=>fn());return tree;}
render(true,[a]);render(true,[a]);render(false,[b]);render(true,[b]);
assert.equal(slots[0].seed,'111');
findings.staleCandidate={poolChangedTo:['222'],selectedAfterReopen:slots[0].seed};
console.log(JSON.stringify(findings,null,2));
