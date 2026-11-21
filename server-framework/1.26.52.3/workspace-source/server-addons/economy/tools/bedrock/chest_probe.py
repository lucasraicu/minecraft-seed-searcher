#!/usr/bin/env python3
"""Bounded native-chest probe; uses the existing isolated harness and budget."""
import argparse
import json
import pathlib
import shutil
import harness

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--root',required=True)
    parser.add_argument('--level-dat',required=True)
    parser.add_argument('--budget-file',required=True)
    args=parser.parse_args()
    root=harness.validate_disposable_root(args.root)
    original=harness.setup_staging
    def setup(path,script,bank=None):
        original(path,script,bank)
        manifest=path/'behavior_packs/economy_probe/manifest.json'
        data=json.loads(manifest.read_text())
        data['dependencies']=[{'module_name':'@minecraft/server','version':'2.11.0-beta'}]
        manifest.write_text(json.dumps(data))
        shutil.copyfile(args.level_dat,path/'worlds/Bedrock level/level.dat')
    harness.setup_staging=setup
    harness.validate_receipt=lambda receipt: [] if receipt.get('passed') is True and len(receipt.get('pairs',[]))==4 else ['native_double_chest_not_qualified']
    with harness.GlobalBDSLock():
        result=harness.run_bds_harness(root,None,120,pathlib.Path(__file__).with_suffix('.js'),budget_file=args.budget_file)
    (root/'probe-result.json').write_text(json.dumps(result,indent=2))
    print(json.dumps(result,indent=2))
    return 0 if result['status']=='PASS' else 1

if __name__=='__main__':raise SystemExit(main())
