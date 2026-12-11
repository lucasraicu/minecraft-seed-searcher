// Run with Node; TYPESCRIPT_PATH can point at any local TypeScript 5.x installation.
const fs = require('node:fs');
const path = require('node:path');
const ts = require(process.env.TYPESCRIPT_PATH || require.resolve('typescript', {
  paths: [path.resolve(__dirname, '../../server-addons/economy')]
}));
const release = path.resolve(__dirname, '../competitive-survival-2026-10-28');
const stack = JSON.parse(fs.readFileSync(path.join(release,'RELEASE_STACK.json')));
process.chdir(__dirname);
const result = {forms:[], helperCalls:[], hud:[], channels:{}, sizes:[], destructive:[], formatting:[]};
const nameOf = node => node?.name?.text || node?.argumentExpression?.text || node?.text || '';
const short = node => node?.getText().replace(/\s+/g,' ').slice(0,160) || '';
function walk(file, pack) {
  const source = ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  const nodes = [];
  function collect(n) { nodes.push(n); ts.forEachChild(n,collect); }
  collect(source);
  const helperNames = new Set();
  const modules=[...source.text.matchAll(/^\/\/ (src\/[^\n]+\.ts)$/gm)];
  function scope(n) {
    for(let p=n.parent;p;p=p.parent) if(ts.isFunctionLike(p)) return p;
    return source;
  }
  function owner(n) {return nameOf(n) || nameOf(n.parent) || '(callback)';}
  const location = n => {
    const pos=source.getLineAndCharacterOfPosition(n.getStart());
    const module=modules.findLast(m=>m.index<=n.getStart())?.[1];
    return {pack,file,...(module?{module}:{}),line:pos.line+1,column:pos.character+1,owner:owner(scope(n))};
  };
  const calls=nodes.filter(ts.isCallExpression);
  const constructors=nodes.filter(n=>ts.isNewExpression(n) && /^(?:(Action|Modal|Message)FormData|CustomForm)\d*$/.test(nameOf(n.expression)));
  // Resolve named imports even when publisher scripts alias API classes.
  const aliases = new Map();
  for(const n of nodes.filter(ts.isImportSpecifier)){
    const original=nameOf(n.propertyName)||nameOf(n);
    if(/^(?:(Action|Modal|Message)FormData|CustomForm)$/.test(original))aliases.set(nameOf(n),original);
  }
  for(const n of nodes.filter(ts.isNewExpression)){
    if(aliases.has(nameOf(n.expression))&&!constructors.includes(n)) constructors.push(n);
  }
  for(const n of constructors){
    let chain=n;
    while(chain.parent && (ts.isPropertyAccessExpression(chain.parent)||ts.isElementAccessExpression(chain.parent)||ts.isCallExpression(chain.parent)&&chain.parent.expression===chain))chain=chain.parent;
    const variable=ts.isVariableDeclaration(chain.parent)?nameOf(chain.parent):null;
    const related=calls.filter(c=>c.pos>=n.pos && c.end<=chain.end);
    if(variable){
      const end=constructors.find(other=>other.pos>n.pos&&scope(other)===scope(n)&&other.parent?.parent?.name?.text===variable)?.pos ?? scope(n).end;
      for(const c of calls){
        if(c.pos<chain.end||c.end>end)continue;
        let base=c.expression.expression;
        while(base && ts.isCallExpression(base))base=base.expression.expression;
        if(base?.getText()!==variable)continue;
        related.push(c);
      }
    }
    const methods=key=>related.filter(c=>nameOf(c.expression)===key);
    const title=methods('title')[0]?.arguments[0] ?? (nameOf(n.expression)==='CustomForm'?n.arguments?.[1]:undefined);
    const buttons=related.filter(c=>/^button[12]?$/.test(nameOf(c.expression)));
    const row={...location(n),builder:aliases.get(nameOf(n.expression))||nameOf(n.expression).replace(/\d+$/,''),title:short(title),buttons:buttons.map(b=>short(b.arguments[0])),body:short(methods('body')[0]?.arguments[0])};
    result.forms.push(row);
    if(title && ts.isIdentifier(title))helperNames.add(owner(scope(n)));
    const looping=buttons.some(b=>{for(let p=b.parent;p&&p!==scope(n);p=p.parent)if(ts.isForOfStatement(p)||ts.isForStatement(p)||ts.isArrowFunction(p))return true;return false;});
    if(buttons.length>8||looping||methods('body').some(c=>(c.arguments[0]?.text?.length||0)>400))
      result.sizes.push({...location(n),title:row.title,buttonSites:buttons.length,looping,literalBodyLengths:methods('body').map(c=>c.arguments[0]?.text?.length??null)});
  }
  for(const c of calls){
    const method=nameOf(c.expression), arg=c.arguments[0];
    if(helperNames.has(method))result.helperCalls.push({...location(c),helper:method,screen:short(arg)});
    if(['sendMessage','playSound','setActionBar','setTitle','updateSubtitle'].includes(method)){
      const counts=result.channels[pack]??={};counts[method]=(counts[method]||0)+1;
    }
    if(['setActionBar','setTitle','updateSubtitle'].includes(method)||/^(?:title|titleraw|subtitle)\s/i.test(arg?.text||'')&&/command/i.test(method)){
      result.hud.push({...location(c),method,argument:short(arg)});
    }
    if(/(?:discard|kick|disband|unclaim|cancel|sell|transfer|removeMember|deleteClaim)/i.test(method)&&!/cancel(ed|led|lation)/i.test(method)){
      const context=scope(c).getText();
      result.destructive.push({...location(c),method,confirmationInFunction:/confirm|MessageFormData/i.test(context)});
    }
  }
  for(const n of nodes.filter(ts.isTemplateExpression)){
    for(let i=0;i<n.templateSpans.length;i++){
      const prefix=(i?n.templateSpans[i-1].literal:n.head).text, codes=[...prefix.matchAll(/§([0-9a-v])/gi)];
      if(codes.length&&codes.at(-1)[1].toLowerCase()!=='r') result.formatting.push({...location(n),prefix:prefix.slice(-45),next:short(n.templateSpans[i].expression)});
    }
  }
}
for(const row of stack.packs){
  if(row.category!=='behavior_packs')continue;
  const folder=path.join(release,'release-stack',row.category,'pack_'+row.uuid);
  const names=Object.keys(row.hashes).filter(f=>f.endsWith('.js')).sort();
  for(const name of names)walk(path.relative(__dirname,path.join(folder,name)),row.uuid.slice(0,8));
}
walk('../../server-addons/server_milestones/server_milestones_bp/scripts/main.js','milestones-source');
fs.writeFileSync(path.join(__dirname,'forms.json'),JSON.stringify(result,null,1)+'\n');
