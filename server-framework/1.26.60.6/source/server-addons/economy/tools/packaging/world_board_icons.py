"""Deterministic 16px board pictograms on a private Unicode page.
Readable labels accompany every glyph; actual client rendering is acceptance work.
"""
from pathlib import Path
import argparse,binascii,struct,zlib
ROOT=Path(__file__).resolve().parents[2]
TARGET=ROOT/'economy_rp/font/glyph_E6.png'
def png(width,height,pixels):
 def chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',binascii.crc32(kind+data)&0xffffffff)
 raw=b''.join(b'\0'+bytes(sum(pixels[y*width:(y+1)*width],())) for y in range(height))
 return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',width,height,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(raw,9))+chunk(b'IEND',b'')
def glyphs():
 colors={'wood':(148,91,47,255),'dark':(67,46,33,255),'gold':(245,193,54,255),'paper':(243,234,205,255),'steel':(205,222,230,255),'ink':(60,91,111,255)}
 result=[]
 for name in ['market','wealth','requests','bounty','jobs']:
  data=[(0,0,0,0)]*256
  def pixel(x,y,color):data[y*16+x]=colors[color]
  def rect(x1,y1,x2,y2,color):
   for y in range(y1,y2+1):
    for x in range(x1,x2+1):pixel(x,y,color)
  if name=='market':
   rect(2,4,13,13,'dark');rect(3,5,12,12,'wood');rect(3,7,12,8,'gold')
   for n in range(8):pixel(4+n,5+n,'dark')
  elif name=='wealth':
   for y in range(2,14):
    for x in range(2,14):
     d=(x-7.5)**2+(y-7.5)**2
     if d<=36:pixel(x,y,'dark' if d>25 else 'gold')
   rect(7,4,8,11,'paper')
  elif name=='requests':
   rect(3,2,12,13,'dark');rect(4,3,11,12,'paper');rect(2,11,5,13,'gold')
   for y in [5,8,10]:rect(6,y,10,y,'ink')
  elif name=='bounty':
   for n in range(9):
    pixel(3+n,2+n,'steel');pixel(4+n,2+n,'steel');pixel(12-n,2+n,'steel');pixel(11-n,2+n,'steel')
   rect(2,10,5,11,'gold');rect(10,10,13,11,'gold');rect(3,12,4,13,'wood');rect(11,12,12,13,'wood')
  else:
   for n in range(8):pixel(3+n,13-n,'wood');pixel(4+n,13-n,'wood')
   rect(8,2,13,6,'dark');rect(9,3,12,5,'steel')
  result.append(data)
 return result
def generate():
 icons=glyphs();sheet=[(0,0,0,0)]*(256*256)
 for index,icon in enumerate(icons):
  for y in range(16):sheet[y*256+index*16:y*256+index*16+16]=icon[y*16:y*16+16]
 return png(256,256,sheet)
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('--check',action='store_true');args=parser.parse_args();data=generate()
 if args.check:
  if not TARGET.is_file() or TARGET.read_bytes()!=data:raise SystemExit('Board glyph atlas is stale; regenerate it')
 else:TARGET.parent.mkdir(parents=True,exist_ok=True);TARGET.write_bytes(data)
 print('PASS: five board pictograms; private E600–E604 page,256x256RGBA; text fallback retained')
