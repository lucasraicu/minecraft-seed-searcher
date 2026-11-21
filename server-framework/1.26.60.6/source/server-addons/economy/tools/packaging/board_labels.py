"""Deterministic pixel lettering for the three physical bank service panels."""
from pathlib import Path
from generate_assets import create_png

# A compact, fixed 5x7 alphabet keeps shipped labels independent of host fonts.
FONT = {
 'A':['01110','10001','10001','11111','10001','10001','10001'],
 'C':['01111','10000','10000','10000','10000','10000','01111'],
 'D':['11110','10001','10001','10001','10001','10001','11110'],
 'E':['11111','10000','10000','11110','10000','10000','11111'],
 'G':['01111','10000','10000','10111','10001','10001','01111'],
 'H':['10001','10001','10001','11111','10001','10001','10001'],
 'I':['11111','00100','00100','00100','00100','00100','11111'],
 'K':['10001','10010','10100','11000','10100','10010','10001'],
 'L':['10000','10000','10000','10000','10000','10000','11111'],
 'M':['10001','11011','10101','10101','10001','10001','10001'],
 'N':['10001','11001','10101','10011','10001','10001','10001'],
 'O':['01110','10001','10001','10001','10001','10001','01110'],
 'P':['11110','10001','10001','11110','10000','10000','10000'],
 'Q':['01110','10001','10001','10001','10101','10010','01101'],
 'R':['11110','10001','10001','11110','10100','10010','10001'],
 'S':['01111','10000','10000','01110','00001','00001','11110'],
 'T':['11111','00100','00100','00100','00100','00100','00100'],
 'U':['10001','10001','10001','10001','10001','10001','01110'],
 'W':['10001','10001','10001','10101','10101','10101','01010'],
 'Y':['10001','10001','01010','00100','00100','00100','00100'],
}
LABELS={'market_board':('MARKET','DIRECTORY'),'wealth_board':('WEALTH','RANKINGS'),'job_board':('SPECIAL','REQUESTS')}

def panel(lines):
 size=128;ink=(248,235,201,255);frame=(173,130,59,255);bg=(37,43,47,255)
 pixels=[[frame if x<5 or x>=size-5 or y<5 or y>=size-5 else bg for x in range(size)] for y in range(size)]
 for text,y in zip(lines,(35,69)):
  scale=2;width=(len(text)*6-1)*scale;left=(size-width)//2
  for i,char in enumerate(text):
   for row,bits in enumerate(FONT[char]):
    for col,bit in enumerate(bits):
     if bit=='1':
      for dy in range(scale):
       for dx in range(scale):pixels[y+row*scale+dy][left+i*6*scale+col*scale+dx]=ink
 return create_png(size,size,pixels)

def generate(root):
 folder=root/'economy_rp/textures/blocks';folder.mkdir(parents=True,exist_ok=True)
 for name,lines in LABELS.items():(folder/(name+'.png')).write_bytes(panel(lines))
 for edge in range(16):
  pixels=[[(173,130,59,255) if ((edge&1 and x<2) or (edge&2 and x>=30) or (edge&4 and y>=30) or (edge&8 and y<2)) else (23,30,35,255) for x in range(32)] for y in range(32)]
  (folder/f'screen_{edge}.png').write_bytes(create_png(32,32,pixels))

if __name__=='__main__':generate(Path(__file__).resolve().parents[2])
