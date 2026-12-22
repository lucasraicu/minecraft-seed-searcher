// Original 8x8 voxel portraits for two synthetic players. Output a classic 64px skin layout and item icon.
import {deflateSync} from 'node:zlib';
import {writeFileSync,readFileSync} from 'node:fs';
const profiles=JSON.parse(readFileSync(new URL('head_profiles.json',import.meta.url),'utf8'));
function uint(v){let b=Buffer.alloc(4);b.writeUInt32BE(v>>>0);return b}
function chunk(name,data){
 const bytes=Buffer.concat([Buffer.from(name),data]);let crc=0xffffffff;
 for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1}
 return Buffer.concat([uint(data.length),bytes,uint(~crc)])
}
function png(n,fn){
 const data=Buffer.alloc(n*(4*n+1));
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const color=fn(x,y);if(color)Buffer.from(color+'ff','hex').copy(data,y*(4*n+1)+4*x+1)
 }
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([uint(n),uint(n),Buffer.from([8,6,0,0,0])])),chunk('IDAT',deflateSync(data,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
for(const p of profiles){
 if(!p.palette)continue;
 const face=p.id==='outlaw_head'?['10011001','00111010','55556555','13233231','37433473','22232222','15566551','01555510']:['15555551','55666655','55011055','10333301','37633673','23322332','12344321','51122115'];
 const side=p.id==='outlaw_head'?['00010100','10000010','55555555','01000011','12001010','23101112','55555555','01100100']:['15555551','55666655','55555555','50110055','52301055','52211055','55111055','55115555'];
 function skin(x,y){if(y<8)return x>=8&&x<24?p.palette[x<16?(p.id==='outlaw_head'?0:5):1]:null;
 if(y>=16||x>=32)return null;const row=x>=8&&x<16?face:side;return p.palette[+row[y-8][x%8]]}
 writeFileSync(process.argv[2]+'/'+p.id+'.png',png(64,skin));
 writeFileSync(process.argv[2]+'/'+p.id+'_icon.png',png(16,(x,y)=>{
  if(x<1||x>14||y<1||y>14)return null;
  if(x<2||x>13||y<2||y>13)return '21182a';
  return skin(8+Math.floor((x-2)*2/3),8+Math.floor((y-2)*2/3));
 }));
}
