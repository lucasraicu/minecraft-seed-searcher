// Offline SDK check for review-only native helpers, outside the product tsconfig.
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readdirSync} from 'node:fs';
const review=dirname(fileURLToPath(import.meta.url)),root=resolve(review,'../..'),economy=resolve(root,'server-addons/economy');
const require=createRequire(resolve(economy,'package.json')),ts=require('typescript');
const config=ts.readConfigFile(resolve(economy,'tsconfig.json'),ts.sys.readFile);
if(config.error)throw Error(ts.flattenDiagnosticMessageText(config.error.messageText,'\n'));
const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,economy);
const options={...parsed.options,rootDir:root,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,baseUrl:economy,paths:{'@minecraft/server':['node_modules/@minecraft/server/index.d.ts'],'@minecraft/server-ui':['node_modules/@minecraft/server-ui/index.d.ts'],'@minecraft/server-gametest':['node_modules/@minecraft/server-gametest/index.d.ts']}};
// Historical standalone entry points use the engine-only GameTest module,
// absent from the product SDK installation. Check the exported service helpers
// against the installed Server/UI SDK; native entry points are bundled separately.
const roots=readdirSync(review).filter(name=>name.endsWith('_service.ts')||name==='native_support.ts').map(name=>resolve(review,name));
roots.push(resolve(economy,'src/bedrock_globals.d.ts'));
const program=ts.createProgram(roots,options),diagnostics=ts.getPreEmitDiagnostics(program);
if(diagnostics.length)process.stderr.write(ts.formatDiagnosticsWithColorAndContext(diagnostics,{getCurrentDirectory:()=>root,getCanonicalFileName:name=>name,getNewLine:()=> '\n'}));
process.stdout.write(JSON.stringify({reviewModules:roots.length-1,typeScriptErrors:diagnostics.length})+'\n');
process.exitCode=diagnostics.length?1:0;
