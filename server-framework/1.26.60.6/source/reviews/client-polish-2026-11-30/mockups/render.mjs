// Render offline review images in an isolated Chrome profile. No game world is opened.
import {spawn} from 'node:child_process';
import {readFile,mkdtemp,writeFile,mkdir,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const root=dirname(fileURLToPath(import.meta.url));
const chrome=process.env.CHROME_BINARY||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
await access(chrome);
const profile=await mkdtemp(join(tmpdir(),'town-menu-render-'));
const child=spawn(chrome,['--headless','--disable-gpu','--disable-extensions','--no-first-run','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
let ws;
try{
 let port;
 for(let i=0;i<100&&!port;i++){try{port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];}catch{await delay(100);}}
 if(!port)throw Error('Chrome did not start');
 const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 const tab=tabs.find(t=>t.type==='page');
 ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((ok,no)=>{ws.onopen=ok;ws.onerror=no;});
 let next=0;const pending=new Map();
 ws.onmessage=event=>{const result=JSON.parse(event.data),entry=pending.get(result.id);if(!entry)return;pending.delete(result.id);clearTimeout(entry.timer);if(result.error)entry.no(Error(result.error.message));else entry.ok(result.result);};
 const call=(method,params={})=>new Promise((ok,no)=>{const id=++next,timer=setTimeout(()=>{pending.delete(id);no(Error('Timed out: '+method));},10000);pending.set(id,{ok,no,timer});ws.send(JSON.stringify({id,method,params}));});
 const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 await call('Page.enable');await call('Page.navigate',{url:pathToFileURL(join(root,'preview.html')).href});
 for(let i=0;i<100&&!(await evaluate("typeof screens !== 'undefined'"));i++)await delay(50);
 const screens=await evaluate('Object.keys(screens)');
 for(const [device,width,height] of [['phone',844,390],['tablet',1024,768]]){
  await mkdir(join(root,device),{recursive:true});
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  for(const id of screens){
   await evaluate('location.hash='+JSON.stringify(id));
   await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
   await evaluate('Promise.all(Array.from(document.images,i=>i.decode()))');
   const issues=await evaluate(`(()=>{const box=document.querySelector('.panel').getBoundingClientRect(),c=document.querySelector('.content');return [
    box.x<0||box.y<0||box.right>innerWidth||box.bottom>innerHeight?'frame outside screen':'',
    c.scrollWidth>c.clientWidth+1?'horizontal overflow':'',
    [...document.querySelectorAll('button')].some(b=>b.getBoundingClientRect().height<44)?'short target':''
   ].filter(Boolean)})()`);
   if(issues.length)throw Error(device+' '+id+': '+issues.join(', '));
   const png=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
   await writeFile(join(root,device,id+'.png'),Buffer.from(png.data,'base64'));
  }
  console.log(device,width+'×'+height,screens.length+' screens');
 }
}finally{ws?.close();child.kill();await Promise.race([new Promise(ok=>child.once('exit',ok)),delay(2000)]);await rm(profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{});}
