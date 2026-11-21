"""Inspect native map records on a disposable COPY of a verified stopped backup.
Never opens a live DB, changes a map, certifies client pixels or freezes Day0.
Optional dependency: amulet-leveldb; kept outside the production addon.
"""
from pathlib import Path
import argparse,hashlib,importlib.metadata,importlib.util,json,re,shutil,struct,tempfile
OUT=Path(__file__).resolve().parent
SOURCE=OUT.parents[1]
SCRATCH=Path('/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025')
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
codec=load('map_audit_nbt',SOURCE/'server-addons/economy/tools/packaging/nbt_codec.py')
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def field(root,key,kind,optional=False):
 row=root.get(key)
 if row is None and optional:return None
 if not isinstance(row,tuple) or row[0]!=kind:raise ValueError(f'Unexpected native NBT type for {key}')
 return row[1]
def signed_id(value):
 if type(value) is not int or not -(2**63)<=value<2**63:raise ValueError('Expected signed64bit map identity')
 return str(value)
def flag(root,key,optional=False):
 value=field(root,key,1,optional)
 if value is None:return None
 if value not in (0,1):raise ValueError('Invalid native boolean: '+key)
 return bool(value)
def decode_map(key,value):
 text=key.decode('ascii');match=re.fullmatch(r'map_(-?\d+)',text)
 if not match:raise ValueError('Not a native numeric map key')
 _,root=codec.NBTReader(value).parse_root();identity=signed_id(field(root,'mapId',4))
 if str(int(match[1]))!=identity:raise ValueError('Map key/record identity differs')
 width=field(root,'width',2);height=field(root,'height',2);scale=field(root,'scale',1);pixels=field(root,'colors',7)
 if width!=128 or height!=128 or not 0<=scale<=4 or len(pixels)!=width*height*4:raise ValueError('Unsupported native map dimensions/zoom/RGBA payload')
 alpha=pixels[3::4]
 return {'mapId':identity,'parentMapId':signed_id(field(root,'parentMapId',4)),'dimension':field(root,'dimension',1),'scale':scale,'width':width,'height':height,'xCenter':field(root,'xCenter',3),'zCenter':field(root,'zCenter',3),'locked':flag(root,'mapLocked'),'fullyExplored':flag(root,'fullyExplored',True),'opaquePixels':sum(a==255 for a in alpha),'transparentPixels':sum(a==0 for a in alpha),'partialAlphaPixels':sum(a not in (0,255) for a in alpha),'colorsSha256':hashlib.sha256(pixels).hexdigest()}
def decode_frames(key,value):
 if len(key) not in (9,13) or key[-1]!=49:return []
 dimension=0 if len(key)==9 else struct.unpack('<i',key[8:12])[0];reader=codec.NBTReader(value);frames=[]
 while reader.offset<reader.length:
  _,root=reader.parse_root(strict_eof=False)
  if field(root,'id',8,True) not in ('ItemFrame','GlowItemFrame'):continue
  item=field(root,'Item',10,True);tag=field(item,'tag',10,True) if item else None
  map_id=signed_id(field(tag,'map_uuid',4)) if tag and 'map_uuid' in tag else None
  rotation=root.get('ItemRotation');frames.append({'dimension':dimension,'x':field(root,'x',3),'y':field(root,'y',3),'z':field(root,'z',3),'itemName':field(item,'Name',8,True) if item else None,'mapId':map_id,'itemRotation':rotation[1] if rotation and rotation[0] in (1,3,5) else None})
 return frames
def decode_stored_maps(key,value):
 if len(key) not in (9,13) or key[-1]!=49:return []
 dimension=0 if len(key)==9 else struct.unpack('<i',key[8:12])[0];reader=codec.NBTReader(value);items=[]
 while reader.offset<reader.length:
  _,root=reader.parse_root(strict_eof=False);stored=field(root,'Items',9,True)
  if not stored:continue
  kind,rows=stored
  if rows and kind!=10:raise ValueError('Unexpected native container item-list type')
  for item in rows:
   if field(item,'Name',8,True)!='minecraft:filled_map':continue
   tag=field(item,'tag',10);items.append({'storageKind':field(root,'id',8),'dimension':dimension,'x':field(root,'x',3),'y':field(root,'y',3),'z':field(root,'z',3),'slot':field(item,'Slot',1),'count':field(item,'Count',1),'mapId':signed_id(field(tag,'map_uuid',4))})
 return items
def check_grid(ids,maps):
 if not isinstance(ids,list) or len(ids)!=64 or any(not isinstance(x,str) or not re.fullmatch(r'-?\d+',x) or str(int(x))!=x or not -(2**63)<=int(x)<2**63 for x in ids) or len(set(ids))!=64:raise ValueError('Grid must contain64distinct canonical signed64bit identity strings in north→south rows/west→east columns')
 found=all(identity in maps for identity in ids);checks={'all64NativeRecordsFound':found}
 if not found:return {'checks':checks,'missingIds':[x for x in ids if x not in maps],'finalQualified':False}
 rows=[maps[x] for x in ids];first=rows[0];stride=128*(2**first['scale'])
 checks.update(uniformZoom=all(row['scale']==first['scale'] for row in rows),overworld=all(row['dimension']==0 for row in rows),allLocked=all(row['locked'] is True for row in rows),allPixelsOpaque=all(row['opaquePixels']==16384 for row in rows),fullyExploredFlag=all(row['fullyExplored'] is True for row in rows),centersForm8x8Grid=all(row['xCenter']==first['xCenter']+(i%8)*stride and row['zCenter']==first['zCenter']+(i//8)*stride for i,row in enumerate(rows)))
 return {'checks':checks,'mapIds':ids,'coverageStride':stride,'finalQualified':False,'remaining':['Native frame placement/orientation correlation','Actual client pixel/edge observations','Final town and Day0 authorization; no snapshot is created by this audit']}
def verified_native_backup(folder,receipt_path):
 folder=folder.resolve();receipt_path=receipt_path.resolve()
 if not folder.is_relative_to(SCRATCH.resolve()) or not folder.name.startswith('native-paired-backup-competitive-'):raise ValueError('Only a recorded owned stopped native campaign backup is accepted; never pass a live world DB')
 if not receipt_path.is_relative_to(OUT.resolve()) or not receipt_path.name.startswith('RESULT_'):raise ValueError('Use the actual campaign capture receipt')
 receipt=json.loads(receipt_path.read_text())
 if receipt.get('status')!='PASS' or receipt.get('errors')!=[] or receipt.get('pairedBackupPath')!=str(folder) or receipt.get('pairedBackupManifestSha256')!=sha(folder/'paired_backup.json'):raise ValueError('Actual successful capture/paired backup differs')
 helper=load('map_audit_stopped_backup',SOURCE/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py');metadata=helper.verify_backup(folder)
 if metadata.get('resourcePacksIncluded') is not True or not metadata.get('container','').startswith('bds-econ-test-'):raise ValueError('Complete stopped native world/BP/RP/config backup required')
 return helper,metadata
def inspect_backup(folder,receipt,world,grid_ids=None):
 helper,metadata=verified_native_backup(folder,receipt);folder=folder.resolve()
 if Path(world).name!=world or world in ('','.','..'):raise ValueError('Use one exact archived world name')
 db_path=folder/'worlds'/world/'db'
 if not db_path.is_dir() or db_path.is_symlink():raise ValueError('Archived world database is absent')
 if sum(p.stat().st_size for p in db_path.rglob('*') if p.is_file())>512*1024*1024:raise ValueError('DB copy exceeds this bounded512MiB audit; prepare a separately reviewed larger audit')
 from amulet.leveldb import LevelDB
 auditor_sha=sha(Path(__file__));maps={};frames=[];stored_maps=[];unsupported=[];count=0
 try:
  with tempfile.TemporaryDirectory(prefix='codex-stopped-map-audit-') as temporary:
   target=Path(temporary)/'db';shutil.copytree(db_path,target);db=LevelDB(str(target),False)
   try:
    for key,value in db.items():
     count+=1
     if count>250000:raise ValueError('Native key-count audit bound exceeded')
     if key.startswith(b'map_'):
      if not re.fullmatch(rb'map_-?\d+',key):unsupported.append(key.hex());continue
      row=decode_map(key,value)
      if row['mapId'] in maps:raise ValueError('Duplicate native map identity')
      maps[row['mapId']]=row
     elif len(key) in (9,13) and key[-1]==49:
      frames.extend(decode_frames(key,value));stored_maps.extend(decode_stored_maps(key,value))
   finally:db.close()
 finally:helper.verify_backup(folder) # Library writes/locks only its disposable copy.
 if sha(Path(__file__))!=auditor_sha:raise ValueError('Auditor source changed during inspection')
 report={'version':1,'status':'STOPPED_BACKUP_MAP_INVENTORY_ONLY','backup':str(folder),'backupManifestSha256':sha(folder/'paired_backup.json'),'captureReceiptSha256':sha(receipt),'world':world,'dependencyVersion':importlib.metadata.version('amulet-leveldb'),'auditorSha256':auditor_sha,'nativeKeysRead':count,'nativeMapRecords':len(maps),'maps':sorted(maps.values(),key=lambda row:int(row['mapId'])),'frames':frames,'storedMapItems':stored_maps,'unsupportedMapKeys':unsupported,'originalBackupReverified':True,'liveDatabaseOpened':False,'sourceDatabaseOpenedByLibrary':False,'clientTested':False,'finalQualified':False,'day0Frozen':False}
 if grid_ids is not None:report['grid']=check_grid(grid_ids,maps)
 return report
def main():
 parser=argparse.ArgumentParser();parser.add_argument('--backup',type=Path,required=True);parser.add_argument('--capture-result',type=Path,required=True);parser.add_argument('--world',required=True);parser.add_argument('--grid-json',type=Path);args=parser.parse_args()
 grid=json.loads(args.grid_json.read_text()) if args.grid_json else None;report=inspect_backup(args.backup,args.capture_result,args.world,grid)
 output=OUT/'map-audits';output.mkdir(exist_ok=True);path=output/('MAP_AUDIT_'+report['backupManifestSha256'][:12]+'_'+report['auditorSha256'][:8]+('_'+hashlib.sha256(json.dumps(grid).encode()).hexdigest()[:8] if grid is not None else '')+'.json');encoded=json.dumps(report,indent=2)+'\n'
 if path.exists() and path.read_text()!=encoded:raise ValueError('Do not overwrite a different audit; retain previous evidence')
 path.write_text(encoded);print(json.dumps({'report':str(path),'nativeMapRecords':report['nativeMapRecords'],'frames':len(report['frames']),'backupUnchanged':True,'finalQualified':False}))
if __name__=='__main__':main()
