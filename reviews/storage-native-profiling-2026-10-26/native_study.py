"""Real, resumable disposable-BDS study. No mock dispatch or fabricated receipts."""
import argparse
import csv
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
import time

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
from campaign_plan import generate_balanced_schedule, validate_candidate_mask
from campaign_config import CAMPAIGN_ID, REQUIRED_CHECKS, EXPECTED_ENVELOPE_FACTS, WORKFLOW_NAMES

BUDGET = Path('/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025/budget.json')
LEVEL = Path('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat')
LEVEL_SHA = 'e6b07dcaafd6acf3530a76e561513b21841d9bb88fe3f33c27091c3868a4f729'
IMAGE_SHA = 'sha256:cf479afd0ab8a8bb095f7aa71fd42064cf5ba7aff6c8a8f4f5503aac826511d8'
DEFAULT_OUTPUT = HERE / 'evidence-v1'
SOURCE_PATHS = sorted((ROOT / 'server-addons/economy/tools/qualification/cow').glob('*.mjs')) + [
    ROOT / 'server-addons/economy/tools/bedrock/cow_persistence_probe.js',
    ROOT / 'server-addons/economy/tools/qualification/persistence_envelope.mjs',
]

def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def canonical_hash(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()

def write_new(path, value):
    with Path(path).open('x') as f:
        json.dump(value, f, indent=2, allow_nan=False)
        f.write('\n')
        f.flush()
        import os
        os.fsync(f.fileno())

def load_harness():
    p = ROOT / 'server-addons/economy/tools/bedrock/harness.py'
    spec = importlib.util.spec_from_file_location('profile_bds_harness', p)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def budget_state(manifest=None):
    # A campaign may not create a new ledger or discard previously charged runs.
    b = json.loads(BUDGET.read_text())
    if not isinstance(b.get('runs'), list) or type(b.get('automated_used_sec')) not in (int, float):
        raise ValueError('Invalid shared budget')
    if not math.isfinite(b['automated_used_sec']) or b['automated_used_sec'] < 1382.89:
        raise ValueError('Prior budget usage lost')
    if manifest:
        prefix = manifest['budget_history']
        if b['runs'][:len(prefix)] != prefix or b['automated_used_sec'] < manifest['prior_used_sec']:
            raise ValueError('Budget history changed/reset')
    return b

def focused_schedule():
    schedule=[]
    for enabled in [False,True]:
        schedule.append(dict(run_id=f'focused_diag_{int(enabled)}',run_kind='DIAGNOSTIC',profile_mode='DETAILED',
            candidate_mask='10100',population=64,repeat_index=0,sample_limit=55,total_samples=55,focused_optimization=enabled))
    for rep in [1,2,3]:
        for pop in [16,64,256]:
            for enabled in ([False,True] if (rep+[16,64,256].index(pop))%2 else [True,False]):
                schedule.append(dict(run_id=f'focused_r{rep}_p{pop}_{int(enabled)}',run_kind='MAIN',profile_mode='MINIMAL',
                    candidate_mask='10100',population=pop,repeat_index=rep,sample_limit=55,total_samples=55,focused_optimization=enabled))
    return schedule

def freeze(output, focused=False):
    output = Path(output)
    if output.exists():
        raise ValueError('Refusing to overwrite study directory')
    if digest(LEVEL) != LEVEL_SHA:
        raise ValueError('Fixture changed')
    b = budget_state()
    image = load_harness().inspect_docker_image('bedrock-verification-poc:1.26.52.3')
    if image['id'] != IMAGE_SHA:
        raise ValueError('Image changed')
    bundle = ROOT / 'reviews/all-systems-execution-2026-10-25/cow_probe_bundle.js'
    output.mkdir(parents=True)
    shutil.copyfile(bundle, output / 'probe.js')
    sources = {str(p.relative_to(ROOT)): digest(p) for p in SOURCE_PATHS}
    manifest = dict(campaign_id=CAMPAIGN_ID, cap_sec=6000, prior_used_sec=b['automated_used_sec'],
                    budget_path=str(BUDGET), budget_history=b['runs'], image_sha256=IMAGE_SHA,
                    level_sha256=LEVEL_SHA, bundle_sha256=digest(bundle), sources=sources,
                    schedule=focused_schedule() if focused else generate_balanced_schedule(),
                    focused_study=focused, created_utc=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()))
    write_new(output / 'manifest.json', manifest)
    return manifest

def verify(output):
    output = Path(output)
    m = json.loads((output / 'manifest.json').read_text())
    assert m['campaign_id'] == CAMPAIGN_ID and m['cap_sec'] == 6000
    expected_schedule=focused_schedule() if m.get('focused_study') else generate_balanced_schedule()
    assert m['budget_path'] == str(BUDGET) and m['schedule'] == expected_schedule
    assert digest(output / 'probe.js') == m['bundle_sha256']
    assert digest(LEVEL) == m['level_sha256'] == LEVEL_SHA
    for name, sha in m['sources'].items():
        if digest(ROOT / name) != sha:
            raise ValueError('Source drift: ' + name)
    budget_state(m)
    return m

def stats(values):
    s = sorted(values)
    def pct(p):
        index = (len(s)-1)*p
        low = int(index)
        return s[low] + (s[min(low+1, len(s)-1)]-s[low])*(index-low)
    return dict(count=len(s), p50=pct(.5), p95=pct(.95), max=max(s), mean=sum(s)/len(s))

def validate(receipt, request, manifest):
    """Returns safety/provenance errors; latency is classified independently."""
    errors = []
    if not isinstance(receipt, dict):
        return ['missing_receipt']
    c = receipt.get('config', {})
    expected = {'optimization_mask': request['candidate_mask'], 'profiling_mode': request['profile_mode'],
                'run_kind': request['run_kind'], 'populations': [request['population']],
                'total_samples_per_pop': request['total_samples'], 'total_samples': request['total_samples']}
    for key, value in expected.items():
        if c.get(key) != value: errors.append('config_mismatch_' + key)
    if manifest.get('focused_study') and c.get('focused_optimization') is not request.get('focused_optimization'):
        errors.append('focused_variant_mismatch')
    if c.get('workflows') != list(WORKFLOW_NAMES): errors.append('workflow_mismatch')
    if receipt.get('series_id') != request['run_id']: errors.append('series_mismatch')
    if receipt.get('bundle_sha256') != manifest['bundle_sha256']: errors.append('bundle_mismatch')
    if receipt.get('errors'): errors.append('receipt_errors:' + json.dumps(receipt['errors']))
    for key, value in EXPECTED_ENVELOPE_FACTS.items():
        if receipt.get('envelope_facts', {}).get(key) != value: errors.append('envelope_mismatch_' + key)
    excluded = {'all_10_workflows_executed', 'all_workflows_executed', 'ticket_negative_acceptance_verified'} if request['run_kind'] == 'SMOKE' else set()
    for key in REQUIRED_CHECKS:
        if key not in excluded and receipt.get('checks', {}).get(key) is not True:
            errors.append('safety_check_' + key)
    s = receipt.get('sample_stats', {}).get(str(request['population']), {})
    for key in ['full_transaction_ms', 'notification_ms', 'tick_deltas', 'intent_commit_ms', 'final_commit_ms']:
        values = s.get(key)
        if not isinstance(values, list) or len(values) != request['total_samples']:
            errors.append('sample_count_' + key)
        elif any(type(v) not in (int, float) or not math.isfinite(v) or v < 0 for v in values):
            errors.append('invalid_samples_' + key)
    counts = s.get('workflow_sample_counts', {})
    expected_counts = dict.fromkeys(WORKFLOW_NAMES, 5)
    if request['run_kind'] == 'SMOKE':
        expected_counts = {w: int(i < 5) for i, w in enumerate(WORKFLOW_NAMES)}
    if counts != expected_counts: errors.append('workflow_counts_mismatch')
    if request['profile_mode'] == 'DETAILED':
        details = s.get('detailed_transactions', [])
        if len(details) != request['total_samples']: errors.append('missing_detailed_transactions')
        for i, row in enumerate(details):
            if row.get('sample_index') != i or row.get('workflow') != WORKFLOW_NAMES[i//5]:
                errors.append('detailed_identity_mismatch')
            phases = row.get('top_level_phases', {})
            residual = row.get('full_transaction_ms', 0) - sum(phases.values())
            if abs(residual-row.get('signed_residual_ms', float('inf'))) > .03:
                errors.append('phase_accounting_mismatch')
            if not row.get('inclusive_costs'): errors.append('missing_inclusive_costs')
    return errors

def profiler_header():
    return '''import {world as profileWorld} from "@minecraft/server";
const profileCommand = command => { try { const r = profileWorld.getDimension("overworld").runCommand(command); return {attempted:true,success:true,command,result:r}; } catch(e) {return {attempted:true,success:false,command,error:String(e)};} };
globalThis.__COW_PROFILER_START__ = () => profileCommand("script profiler start");
globalThis.__COW_PROFILER_STOP__ = () => profileCommand("script profiler stop");
'''

def capture_profiles(container, directory):
    directory.mkdir()
    result = subprocess.run(['docker', 'exec', container, 'find', '/run/economy', '-type', 'f', '-name', '*.cpuprofile'], capture_output=True, text=True, timeout=20)
    attempts = [dict(command='find cpuprofile in owned disposable container', returncode=result.returncode, stderr=result.stderr)]
    for i, path in enumerate(result.stdout.splitlines()):
        if not path.startswith('/run/economy/') or '..' in Path(path).parts: continue
        dest = directory / (str(i) + '.cpuprofile')
        copied = subprocess.run(['docker', 'cp', container+':'+path, str(dest)], capture_output=True, text=True, timeout=20)
        attempts.append(dict(source=path, returncode=copied.returncode, stderr=copied.stderr))
    write_new(directory / 'capture.json', attempts)

def run_one(output):
    output = Path(output)
    manifest = verify(output)
    harness = load_harness()
    with harness.GlobalBDSLock():
        budget_state(manifest)
        harness.check_budget_available(budget_file=str(BUDGET), reserve_sec=260, campaign_id=CAMPAIGN_ID)
        request = None
        for entry in manifest['schedule']:
            directory = output / entry['run_id']
            if (directory / 'result.json').exists(): continue
            if directory.exists(): raise RuntimeError('Unresolved started attempt: '+entry['run_id'])
            request = entry
            break
        if request is None: return None
        validate_candidate_mask(request['candidate_mask'])
        # The established harness deliberately prohibits worlds inside Git.
        scratch = BUDGET.parent / CAMPAIGN_ID / output.name / request['run_id']
        if scratch.exists() and any(p.name != harness.DISPOSABLE_MARKER for p in scratch.iterdir()):
            raise RuntimeError('Existing nonempty native fixture: '+str(scratch))
        staging = harness.validate_disposable_root(str(scratch))
        directory = output / request['run_id']
        directory.mkdir()
        write_new(directory / 'request.json', request)
        original_setup = harness.setup_staging
        def setup(folder, script, bank=None):
            original_setup(folder, script, None)
            mp = folder/'behavior_packs/economy_probe/manifest.json'
            pack = json.loads(mp.read_text())
            pack['dependencies'] = [{'module_name': '@minecraft/server', 'version': '2.11.0-beta'}]
            mp.write_text(json.dumps(pack))
            shutil.copyfile(LEVEL, folder/'worlds/Bedrock level/level.dat')
            globals_ = dict(__COW_SELECTED_POPULATION__=request['population'], __COW_SERIES_ID__=request['run_id'],
                            __COW_BUNDLE_SHA256__=manifest['bundle_sha256'], __COW_FACTOR_MASK__=request['candidate_mask'],
                            __COW_PROFILE_MODE__=request['profile_mode'], __COW_RUN_KIND__=request['run_kind'],
                            __COW_PROFILE_SAMPLE_LIMIT__=request['sample_limit'],
                            __COW_FOCUSED_OPT__=request.get('focused_optimization',False))
            header = ''.join('globalThis.'+k+'='+json.dumps(v)+';\n' for k,v in globals_.items())
            if request['run_kind'] != 'MAIN': header += profiler_header()
            (folder/'behavior_packs/economy_probe/scripts/probe.js').write_text(header+script.read_text())
        harness.setup_staging = setup
        def receipt_check(q):
            errors = validate(q, request, manifest)
            if not errors and request['run_kind'] != 'SMOKE' and q.get('passed') is not True:
                errors.append('performance_gate_failed')
            return errors
        harness.validate_receipt = receipt_check
        try:
            result = harness.run_bds_harness(staging, None, 120, output/'probe.js', budget_file=str(BUDGET), campaign_id=CAMPAIGN_ID,
                artifact_collector=(lambda container: capture_profiles(container, directory/'profiles')) if request['run_kind'] != 'MAIN' else None)
        except Exception as error:
            write_new(directory/'dispatch_error.json', {'error':repr(error)})
            raise
        result['request'] = request
        result['runner_sha256'] = digest(__file__)
        result['harness_sha256'] = digest(ROOT/'server-addons/economy/tools/bedrock/harness.py')
        result['staging_path'] = str(staging)
        shutil.copyfile(staging/'bds_logs.txt', directory/'bds_logs.txt')
        result['qualificationScriptSha256'] = manifest['bundle_sha256']
        result['baseLevelDatSha256'] = digest(LEVEL)
        result['safety_errors'] = validate(result.get('receipt'), request, manifest)
        host_errors = [e for e in result['errors'] if e != 'performance_gate_failed']
        if host_errors: result['safety_errors'].extend(host_errors)
        if result.get('image', {}).get('id') != IMAGE_SHA: result['safety_errors'].append('image_mismatch')
        result['classification'] = 'UNSAFE' if result['safety_errors'] else ('SMOKE_OK' if request['run_kind']=='SMOKE' else ('PASS' if result['receipt']['passed'] else 'GATE_FAILED'))
        result['liveWorldModified'] = False
        write_new(directory/'result.json', result)
        print(json.dumps({'run':request['run_id'],'classification':result['classification'],'errors':result['safety_errors'],
            'tx':result.get('receipt',{}).get('sample_stats',{}).get(str(request['population']),{}).get('full_transaction'),
            'budget':result.get('budget')}), flush=True)
        return result

def collect(output):
    output = Path(output)
    m = verify(output)
    if m.get('focused_study'):
        from focused_analysis import collect_focused
        return collect_focused(output,m)
    rows, diagnostics, runs = [], [], []
    for request in m['schedule']:
        path = output/request['run_id']/'result.json'
        if not path.exists(): continue
        result = json.loads(path.read_text())
        errors = validate(result.get('receipt'), request, m)
        if result.get('request') != request: errors.append('request_identity_mismatch')
        if result.get('qualificationScriptSha256') != m['bundle_sha256']: errors.append('host_bundle_mismatch')
        if result.get('baseLevelDatSha256') != LEVEL_SHA: errors.append('host_fixture_mismatch')
        if result.get('image',{}).get('id') != IMAGE_SHA: errors.append('host_image_mismatch')
        if result.get('safety_errors'): errors.extend(result['safety_errors'])
        q = result.get('receipt') or {}
        s = q.get('sample_stats',{}).get(str(request['population']),{})
        values = s.get('full_transaction_ms',[])
        safe = not errors
        entry = dict(request, safety_errors=errors, safe=safe, stats=stats(values) if values and safe else None,
                     notification=stats(s['notification_ms']) if safe else None)
        runs.append(entry)
        if not safe: continue
        for i, value in enumerate(values):
            wf_index = i//5 if request['run_kind']!='SMOKE' else i
            rows.append(dict(run_id=request['run_id'],mask=request['candidate_mask'],population=request['population'],
                repeat=request['repeat_index'],kind=request['run_kind'],mode=request['profile_mode'],
                workflow=WORKFLOW_NAMES[wf_index],sample=i,transaction_ms=value,notification_ms=s['notification_ms'][i],
                intent_ms=s['intent_commit_ms'][i],final_ms=s['final_commit_ms'][i]))
        for detail in s.get('detailed_transactions',[]):
            diagnostics.append(dict(run_id=request['run_id'],mask=request['candidate_mask'],**detail))
    summary = {}
    for mask in ['00000','00100','10100']:
        selected = [r for r in runs if r['candidate_mask']==mask and r['run_kind']=='MAIN']
        valid = [r for r in selected if r['safe']]
        complete = len(selected)==9 and len(valid)==9
        S=max((r['stats']['p95'] for r in valid), default=None)
        M=max((r['stats']['max'] for r in valid), default=None)
        N=max((r['notification']['p95'] for r in valid), default=None)
        summary[mask] = dict(run_count=len(selected),complete=complete,S=S,M=M,N=N,
            status='INCOMPLETE' if not complete else ('PASS' if S<=25 and M<=50 and N<=10 else 'GATE_FAILED'))
    ranked=sorted((mask for mask,v in summary.items() if v['complete']),key=lambda mask:(summary[mask]['S'],summary[mask]['M']))
    report=dict(candidates=summary,fastest_tested=ranked[0] if len(ranked)==3 else None,
                release_qualified=False,complete=len(runs)==31 and all(r['safe'] for r in runs),
                native_runs=len(runs),budget_used_sec=budget_state(m)['automated_used_sec'],runs=runs)
    # Derived tables are replaceable; raw inputs/manifest/run results are immutable.
    (output/'SUMMARY.json').write_text(json.dumps(report,indent=2))
    (output/'DIAGNOSTICS.json').write_text(json.dumps(diagnostics,indent=2))
    if rows:
        with (output/'SAMPLES.csv').open('w') as f:
            writer=csv.DictWriter(f,fieldnames=list(rows[0]));writer.writeheader();writer.writerows(rows)
    return report

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['freeze','freeze-focused','verify','next','collect','plan'])
    parser.add_argument('--output',type=Path,default=DEFAULT_OUTPUT)
    args=parser.parse_args()
    if args.action=='plan': print(json.dumps(generate_balanced_schedule(),indent=2))
    elif args.action=='freeze': print(json.dumps(freeze(args.output),indent=2))
    elif args.action=='freeze-focused': print(json.dumps(freeze(args.output,focused=True),indent=2))
    elif args.action=='verify': verify(args.output);print('Verified source/bundle/fixture/budget identities')
    elif args.action=='next': run_one(args.output)
    else:
        report=collect(args.output);print(json.dumps({k:v for k,v in report.items() if k!='runs'},indent=2))

if __name__=='__main__': main()
