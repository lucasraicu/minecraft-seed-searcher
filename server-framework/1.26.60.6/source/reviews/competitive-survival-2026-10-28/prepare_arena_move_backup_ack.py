"""Verify an existing clean-stopped paired backup and prepare its exact console ACK.
No Docker commands, server start/stop, live DB reads, block edits or deployments.
The backup must contain the hashed native request in its own shutdown log.
"""
from pathlib import Path
import argparse,hashlib,importlib.util,json,time
ROOT=Path(__file__).resolve().parents[2]
HELPER=ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py'
PREFIX='[ARENA_MOVE_BACKUP_REQUEST]'
def prepare(backup:Path,expected_container:str,now_ms:int|None=None):
 backup=backup.resolve();spec=importlib.util.spec_from_file_location('arena_paired_verifier',HELPER);helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper)
 metadata=helper.verify_backup(backup)
 if metadata.get('resourcePacksIncluded') is not True or metadata.get('container')!=expected_container:raise ValueError('Exact container and full stopped world/BP/RP/config backup are required')
 rows={row['path']:row['sha256'] for row in metadata['files']}
 if 'shutdown.log' not in rows:raise ValueError('Paired backup lacks a hash-bound native shutdown log')
 requests=[]
 for line in (backup/'shutdown.log').read_text().splitlines():
  if PREFIX in line:
   text=line.split(PREFIX,1)[1];value,consumed=json.JSONDecoder().raw_decode(text.lstrip());requests.append(value)
 if not requests:raise ValueError('No native arena backup request in this stopped backup')
 request=requests[-1];now_ms=now_ms if now_ms is not None else int(time.time()*1000)
 if request.get('version')!=1 or not isinstance(request.get('requestId'),str) or not request['requestId'].startswith('arena_backup_') or not isinstance(request.get('previewSignature'),str) or not request['previewSignature'] or not isinstance(request.get('geometrySignature'),str) or not request['geometrySignature'] or not isinstance(request.get('worldSignature'),str) or not request['worldSignature'] or type(request.get('expiresAt')) is not int or not now_ms<request['expiresAt']<=now_ms+300000:raise ValueError('Native backup request is missing, expired or invalid')
 manifest_sha=hashlib.sha256((backup/'paired_backup.json').read_bytes()).hexdigest()
 ack={'version':1,'requestId':request['requestId'],'previewSignature':request['previewSignature'],'id':str(backup),'manifestSha256':manifest_sha,'verified':True}
 return {'status':'VERIFIED_PAIRED_BACKUP_ACK_PREPARED','container':expected_container,'backup':str(backup),'manifestSha256':manifest_sha,'filesVerified':len(rows),'request':request,'ack':ack,'consoleCommand':'scriptevent economy:arena_move_backup_ack '+json.dumps(ack,separators=(',',':')),'executed':False}
def main():
 parser=argparse.ArgumentParser();parser.add_argument('--backup',type=Path,required=True);parser.add_argument('--container',required=True);parser.add_argument('--output',type=Path,required=True);args=parser.parse_args()
 result=prepare(args.backup,args.container);args.output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({'status':result['status'],'filesVerified':result['filesVerified'],'output':str(args.output),'executed':False}))
if __name__=='__main__':main()
