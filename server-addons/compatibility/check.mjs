import {execFileSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const files=['tests','vendor/landclaim/tests'].flatMap(dir=>readdirSync(resolve(root,dir)).filter(n=>/\.(test\.js|mjs)$/.test(n)).map(n=>resolve(root,dir,n)));
execFileSync(process.execPath,['--test',...files],{stdio:'inherit',timeout:120000});
