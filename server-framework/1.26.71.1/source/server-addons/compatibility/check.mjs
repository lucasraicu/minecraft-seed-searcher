import {execFileSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const files=['tests','vendor/landclaim/tests','vendor/stalkers/tests','vendor/worldborder/tests'].flatMap(dir=>readdirSync(resolve(root,dir)).filter(n=>/\.(test\.js|mjs)$/.test(n)).map(n=>resolve(root,dir,n)));
execFileSync(process.execPath,['--import',resolve(root,'tests/helpers/native_permissions.mjs'),'--test',...files],{stdio:'inherit',timeout:120000});
