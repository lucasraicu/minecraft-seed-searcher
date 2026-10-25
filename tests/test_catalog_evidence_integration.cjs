// Render the actual Rare list with the shared evidence component wired in.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createRequire}=require('node:module');
const root=path.resolve(__dirname,'..'),req=createRequire(root+'/web-ui/package.json');
const ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server');
let stateValues=[],stateIndex=0;
const react={...React,useState:init=>[stateValues[stateIndex++]??init,()=>{}],useEffect(){},useRef:init=>({current:init})};
const cache={};
function load(file){
 if(cache[file])return cache[file].exports;
 const mod={exports:{}};cache[file]=mod;
 const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(js,{module:mod,exports:mod.exports,require:name=>{
  if(name==='react')return react;
  if(name.includes('utils/network'))return {requestJson(){throw Error('SSR must not request');}};
  if(name.startsWith('.')){
   const base=path.resolve(path.dirname(file),name);
   return load(fs.existsSync(base+'.tsx')?base+'.tsx':base+'.ts');
  }
  return req(name);
 }});return mod.exports;
}
const {DetailModal}=load(root+'/web-ui/src/catalog/DetailModal.tsx');
const sid='a'.repeat(64),wid='b'.repeat(64);
const summary={revision:'catalog-structure-evidence-summary-v1',feature_id:'structure.village',predicted_count:28,tested_count:28,
 located_exact:27,coordinate_difference:1,no_location:0,errors:0,untested_count:0,grouped_command:false,
 verifier_game_build_id:'1.26.52.3',generated_count:null,exhaustive_count:null};
function render(evidence){
 stateIndex=0;stateValues=[];
 const detail={ok:true,snapshot_id:sid,world_id:wid,identity:{seed:'-3509659830737203357'},
 layout:{layout_id:'saved',anchor:[0,0],border_side:2048,anchor_mode:'recommended'},
 structures:{},biome_witnesses:[],coverage:{},structure_evidence:{'structure.village':evidence},evidence_label:'Saved observations'};
 return renderToStaticMarkup(React.createElement(DetailModal,{detail,isOpen:true,onClose(){},seedString:detail.identity.seed,snapshotId:sid,worldId:wid,layoutId:'saved'}));
}
const html=render(summary);
for(const text of ['28 predicted','27 BDS exact-location matches','1 unresolved','Saved observations','-3509659830737203357'])assert.ok(html.includes(text),text);
assert.ok(!html.includes('28 verified'));
const untested={...summary,tested_count:0,located_exact:0,coordinate_difference:0,untested_count:28};
assert.ok(render(untested).includes('have not been checked in BDS'));
console.log('Current detail integration preserves scoped evidence, full seed strings and explicit untested state.');
