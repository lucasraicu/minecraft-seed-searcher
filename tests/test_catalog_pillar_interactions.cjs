// Exercise real component handlers with a deterministic hook/transport harness.
// These checks do not claim browser layout or DOM focus behavior.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {createRequire} = require('node:module');
const root = path.resolve(__dirname, '..');
const req = createRequire(root+'/web-ui/package.json');
const React = req('react'), ts = req('typescript');
let slots=[], cursor=0, pending=[], requests=[], clipboardFails=false, copied=[];
const react = {...React,
 useState(initial) {const i=cursor++; if (!(i in slots)) slots[i]=initial;return [slots[i], value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},
 useRef(initial) {const i=cursor++; return slots[i] ||= {current:initial};},
 useEffect(fn,deps) {const i=cursor++;const previous=slots[i];if(!previous || deps.some((x,k)=>x!==previous[k])) {slots[i]=deps;pending.push(fn);}},
};
const source=fs.readFileSync(root+'/web-ui/src/catalog/pillars/index.tsx','utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const mod={exports:{}};
const loadTs=(rel)=>{const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(root+'/'+rel,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:m,exports:m.exports,require:req});return m.exports;};
const constants=loadTs('web-ui/src/catalog/constants.ts');
vm.runInNewContext(js, {module:mod,exports:mod.exports,
 AbortController,navigator:{clipboard:{async writeText(seed){if(clipboardFails)throw Error('denied');copied.push(seed);}}},
 require:name=>name==='react'?react:name==='../../utils/network'?{requestJson:(url,options)=>new Promise((resolve,reject)=>requests.push({url,options,resolve,reject}))}:name==='../LaunchProductList'?{LaunchProductList:()=>null}:name==='../CategoryPresets'?{CategoryPresets:()=>null}:name==='../EvidenceSummary'?{EvidenceSummary:()=>null}:name==='../evidenceValidation'?{validStructureEvidence:()=>true}:name==='../constants'?constants:req(name)});
function render(Component,props){cursor=0;return Component(props);}
function all(node){if(node==null || typeof node==='boolean')return [];if(Array.isArray(node))return node.flatMap(all);if(typeof node!=='object')return [node];return [node,...all(node.props?.children)];}
function text(node){return all(node).filter(n=>typeof n==='string'||typeof n==='number').join('');}
function element(tree,predicate){const found=all(tree).find(n=>typeof n==='object'&&predicate(n));assert.ok(found,'Expected element missing');return found;}
function button(tree,label){return element(tree,n=>n.type==='button'&&text(n)===label);}
async function effects(){const fns=pending;pending=[];fns.forEach(f=>f());await new Promise(resolve=>setImmediate(resolve));}
async function flush(){await new Promise(resolve=>setImmediate(resolve));}
(async()=>{
 const {ProductPillar}=mod.exports;
 const product={id:'preset.test',pillar_id:'presets',category:'Builders',label:'Build me',criteria_summary:'Example criteria',availability_status:'gated',missing_dependencies:['terrain'],evidence_needed:['Terrain evidence']};
 slots=[];pending=[];requests=[];
 const props={pillarId:'presets',snapshotId:'a'.repeat(64)};
 let tree=render(ProductPillar,props);await effects();
 assert.equal(requests[0].url,'/api/catalog/products?snapshot_id='+props.snapshotId);
 requests[0].resolve({data:{ok:true,revision:'catalog-products-v2',products:[product]}});
 await flush();tree=render(ProductPillar,props);
 let openerFocused=0,inspectorFocused=0;
 const opener={focus(){openerFocused++;}};
 button(tree,'Build meGatedExample criteriaEvidence pending · View criteria').props.onClick({currentTarget:opener});
 tree=render(ProductPillar,props);
 const inspector=element(tree,n=>n.type==='section'&&n.props.tabIndex===-1);
 inspector.props.ref.current={focus(){inspectorFocused++;}};
 await effects();assert.equal(inspectorFocused,1);
 let stopped=0;inspector.props.onKeyDown({key:'Escape',stopPropagation(){stopped++;}});
 assert.equal(stopped,1);assert.equal(openerFocused,1);
 tree=render(ProductPillar,props);assert.ok(!text(tree).includes('Matching results are unavailable'));
 button(tree,'Build meGatedExample criteriaEvidence pending · View criteria').props.onClick({currentTarget:opener});
 tree=render(ProductPillar,props);button(tree,'Close criteria').props.onClick();assert.equal(openerFocused,2);
 // Old registry format is rejected, not converted to a research preview.
 slots=[];pending=[];requests=[];
 render(ProductPillar,props);await effects();
 requests[0].resolve({data:{ok:true,revision:'catalog-products-v1',products:[product]}});
 await flush();tree=render(ProductPillar,props);
 assert.ok(text(tree).includes('Catalog product definitions are unavailable'));
 assert.ok(!text(tree).includes('Build me'));
 // Missing snapshot must not issue an unpinned request.
 slots=[];pending=[];requests=[];
 const emptyProps={...props,snapshotId:''};render(ProductPillar,emptyProps);await effects();
 tree=render(ProductPillar,emptyProps);assert.equal(requests.length,0);
 assert.ok(text(tree).includes('Choose an available catalog snapshot'));
 console.log('Current pillar handlers passed: criteria focus/close, unsupported registry rejection, pinned requests.');
})().catch(error=>{console.error(error);process.exitCode=1;});
