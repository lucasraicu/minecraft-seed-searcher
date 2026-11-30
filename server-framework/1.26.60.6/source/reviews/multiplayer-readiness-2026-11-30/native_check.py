"""Run the multiplayer survey against a copy of the qualified stopped bank world."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time
import uuid

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[1]
ECONOMY = SOURCE / "server-addons/economy"
PRIOR = HERE.parent / "competitive-survival-2026-10-28"
CAMPAIGN = "competitive-survival-2026-10-28"
SCRATCH = Path.home() / "Downloads/minecraft-all-systems-qualification-20261025"
def member_clients(staging, deps):
    # Match both the harness label and this exact disposable folder. Only the
    # client process joins the test container's loopback namespace.
    until=time.monotonic()+30
    while time.monotonic()<until:
        names=subprocess.check_output(['docker','ps','--filter','label=economy-harness-owner=economy-probe','--format','{{.Names}}'],text=True).splitlines()
        for name in names:
            info=json.loads(subprocess.check_output(['docker','inspect',name]))[0]
            if not any(m['Destination']=='/staging' and Path(m['Source']).resolve()==staging.resolve() for m in info['Mounts']):continue
            if 'Server started.' not in subprocess.check_output(['docker','logs',name],stderr=subprocess.STDOUT,text=True):continue
            with (staging/'member-client.log').open('w') as log:
                subprocess.run(['docker','run','--rm','--pull=never','--network','container:'+name,'--memory=512m','--cpus=2','-v',str(deps)+':/clients:ro','-v',str(HERE/'member_clients.cjs')+':/tmp/member_clients.cjs:ro','-e','NODE_PATH=/clients/node_modules','-w','/clients','node:24-bookworm-slim','node','/tmp/member_clients.cjs'],stdout=log,stderr=subprocess.STDOUT,timeout=45)
            return
        time.sleep(.3)
def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--execute", action="store_true", required=True)
    parser.add_argument('--phase',choices=['placement','capture','restore'],default='placement')
    parser.add_argument('--input-receipt',type=Path)
    parser.add_argument('--client-deps',type=Path,help='Directory with bedrock-protocol@3.61.0 installed for the member test')
    args = parser.parse_args()
    if args.phase=='capture':
        if not args.client_deps:parser.error('Capture requires --client-deps')
        dependency=args.client_deps/'node_modules/bedrock-protocol/package.json'
        assert json.loads(dependency.read_text())['version']=='3.61.0'
    if args.phase=='placement':
        source_receipt=PRIOR / 'RESULT_bank_setup_capture_154.json'
    elif args.phase=='capture':
        source_receipt=HERE / 'placement_175.json'
    else:
        if not args.input_receipt or args.input_receipt.resolve().parent!=HERE or not args.input_receipt.name.startswith('capture_'):
            parser.error('Restore requires a successful capture receipt from this review')
        source_receipt=args.input_receipt
    prior=json.loads(source_receipt.read_text())
    seed=Path(prior['pairedBackupPath'])
    source_hash=hashlib.sha256((seed/'paired_backup.json').read_bytes()).hexdigest()
    expected='3da0213080cb5e6509933208ec65f78ba0e7d5ca0b10e764f6e04d34e8f98d55' if args.phase=='placement' else prior['pairedBackupManifestSha256']
    assert prior['status']=='PASS' and source_hash==expected
    backup = load("multiplayer_backup", HERE.parent / "colosseum-fix-implementation-2026-10-26/stopped_native_backup.py")
    harness = load("multiplayer_harness", ECONOMY / "tools/bedrock/harness.py")
    image = json.loads((SOURCE.parent/"runtime/IMAGE.json").read_text())
    harness.IMAGE_NAME = image["name"]
    harness.EXPECTED_IMAGE_PREFIX = image["id"].removeprefix("sha256:")
    grant_file = PRIOR / "NATIVE_APPROVAL.json"
    harness.APPROVED_CAMPAIGN_ID = CAMPAIGN
    backup.verify_backup(seed)
    with tempfile.TemporaryDirectory(prefix="multiplayer-probe-") as tmp:
        probe = Path(tmp) / "probe.js"
        subprocess.run([str(ECONOMY/"node_modules/.bin/esbuild"), str(HERE/("placement.ts" if args.phase=="placement" else "multiplayer.ts")), "--define:RESTORING="+str(args.phase=="restore").lower(), "--bundle", "--format=esm", "--platform=neutral", "--target=es2022", "--external:@minecraft/*", "--outfile="+str(probe)], check=True)
        def setup(folder, script, bank=None):
            backup.restore_files(seed,folder)
            shutil.copyfile(script,folder/"behavior_packs/economy_probe/scripts/probe.js")
            if args.phase=='capture':
                land=next((folder/'behavior_packs').glob('pack_*/scripts/protection-manager.js')).parent
                for current in (SOURCE/'server-addons/compatibility/vendor/landclaim/scripts').glob('*.js'):
                    shutil.copyfile(current,land/current.name)
                shutil.copyfile(HERE/'claim_fixture.js',land/'claim_fixture.js')
                with (land/'main.js').open('a') as main_js:
                    main_js.write("\nimport './claim_fixture.js';\n")
                props=folder/'server.properties'
                settings=props.read_text().replace('default-player-permission-level=operator','default-player-permission-level=member').replace('online-mode=true','online-mode=false')
                props.write_text(settings)
                threading.Thread(target=member_clients,args=(folder,args.client_deps.resolve()),daemon=True).start()
                shutil.copyfile(ECONOMY/'economy_bp/entities/lottery_host.json',folder/'behavior_packs/economy_probe/entities/lottery_host.json')
        harness.setup_staging = setup
        keys={'placement':['bank','gazebo','bounty','host','arena'],'capture':['gazeboPrompt','sharedBases','moneyAndScores','physicalChest'],'restore':['gazeboPrompt','restored']}[args.phase]
        probe_id='multiplayer-placement' if args.phase=='placement' else 'multiplayer-readiness'
        harness.validate_receipt=lambda r: [] if r and r.get('probe')==probe_id and r.get('status')=='PASS' and all(k in r['checks'] for k in keys) else ['Incomplete '+args.phase+' survey']
        with harness.GlobalBDSLock():
            grant = json.loads(grant_file.read_text())
            limit = grant["maximumRunSecondsIncludingShutdown"]
            harness.APPROVED_CAMPAIGN_CAP_SEC = grant["aggregateCeilingSeconds"]
            assert args.execute and grant["approved"] and grant["usedRuns"] < grant["maximumRuns"]
            assert grant["chargedSeconds"] + limit <= grant["maximumAdditionalChargedSeconds"]
            harness.check_budget_available("automated",str(SCRATCH/"budget.json"),reserve_sec=limit+grant["cleanupReserveSeconds"],campaign_id=CAMPAIGN)
            folder = harness.validate_disposable_root(str(SCRATCH / ("p2p-"+args.phase+"-"+uuid.uuid4().hex[:10])))
            paired = SCRATCH / ("native-paired-backup-p2p-"+uuid.uuid4().hex[:10])
            grant["usedRuns"] += 1
            grant_file.write_text(json.dumps(grant,indent=2)+"\n")
            result = harness.run_bds_harness(folder,None,limit-5,probe,budget_file=str(SCRATCH/"budget.json"),campaign_id=CAMPAIGN,interactive_console=True,artifact_collector=lambda container:backup.collect(container,paired,include_resource_packs=True))
            charged = result["budget"]["charged_sec"]
            grant["chargedSeconds"] = round(grant["chargedSeconds"]+charged,2)
            grant["attempts"].append({"phase":"multiplayer_"+args.phase,"status":result["status"],"chargedSeconds":charged,"scratchPath":str(folder)})
            grant_file.write_text(json.dumps(grant,indent=2)+"\n")
            result.update(staging=str(folder),pairedBackupPath=str(paired),sourceBackupManifestSha256=source_hash,probeSha256=hashlib.sha256(probe.read_bytes()).hexdigest())
            if result["status"]=="PASS":
                backup.verify_backup(paired)
                result["pairedBackupManifestSha256"]=hashlib.sha256((paired/"paired_backup.json").read_bytes()).hexdigest()
            (HERE/f"{args.phase}_{grant['usedRuns']}.json").write_text(json.dumps(result,indent=2)+"\n")
            print(json.dumps({"status":result["status"],"receipt":result["receipt"],"errors":result["errors"]}))
            return int(result["status"]!="PASS")

if __name__=="__main__":
    raise SystemExit(main())
