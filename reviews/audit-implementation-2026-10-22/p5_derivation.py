import argparse, cProfile, json, pstats, resource, subprocess, sys, time
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument('--before'); p.add_argument('--after')
p.add_argument('--observation'); p.add_argument('--registry'); p.add_argument('--output')
p.add_argument('--worker-root'); p.add_argument('--worker-tag'); p.add_argument('--worker-type', default='trial')
args = p.parse_args()

if args.worker_root:
    sys.path.insert(0, str(Path(args.worker_root) / 'src'))
    from seed_search.catalog.harvest_native import save_checkpoint, checkpoint_observation
    from seed_search.catalog.summaries_fast import summarize_v3
    from seed_search.catalog.registry import digest
    raw = json.loads(Path(args.observation).read_text())
    obs, reg = raw.get('observation', raw), json.loads(Path(args.registry).read_text())
    ckpt = Path(args.output) / f"ckpt_{args.worker_tag}.json"
    if args.worker_type == 'profile':
        def prof(fn, *a, **kw):
            pr = cProfile.Profile(); pr.enable(); r = fn(*a, **kw); pr.disable()
            items = sorted(pstats.Stats(pr).stats.items(), key=lambda kv: kv[1][3], reverse=True)[:15]
            return r, [{'fn': f"{k[0].split('/')[-1]}:{k[1]}:{k[2]}", 'ncalls': v[1], 'cumtime': round(v[3], 6)} for k, v in items]
        sums, s_prof = prof(summarize_v3, obs, registry=reg)
        _, c_prof = prof(save_checkpoint, ckpt, obs)
        assert checkpoint_observation(ckpt, protocol=2) == obs
        data = {'summary_prof': s_prof, 'ckpt_prof': c_prof, 'summary_digest': digest(sums), 'summary_rows': len(sums), 'obs_digest': digest(obs)}
    else:
        t0 = time.perf_counter(); sums = summarize_v3(obs, registry=reg); t_sum = time.perf_counter() - t0
        t0 = time.perf_counter(); save_checkpoint(ckpt, obs); t_ckpt = time.perf_counter() - t0
        assert checkpoint_observation(ckpt, protocol=2) == obs
        scale = 1 if sys.platform == 'darwin' else 1024
        rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * scale
        data = {'summary_sec': t_sum, 'checkpoint_sec': t_ckpt, 'summary_digest': digest(sums), 'summary_rows': len(sums), 'obs_digest': digest(obs), 'ckpt_bytes': ckpt.stat().st_size, 'max_rss_bytes': rss}
    (Path(args.output) / f"raw_{args.worker_tag}.json").write_text(json.dumps(data, indent=2))
    sys.exit(0)

out = Path(args.output); out.mkdir(parents=True, exist_ok=False)
pairs = [('before', args.before), ('after', args.after), ('after', args.after), ('before', args.before), ('before', args.before), ('after', args.after)]
results, profiles, deadline = [], {}, time.monotonic() + 600
try:
    for i, (m, root) in enumerate(pairs):
        rem = deadline - time.monotonic()
        if rem <= 0: raise TimeoutError('600-second experiment cap')
        tag = f"{m}_pair{i//2}_t{i%2}"
        cmd = [sys.executable, __file__, '--worker-root', root, '--worker-tag', tag, '--worker-type', 'trial', '--observation', args.observation, '--registry', args.registry, '--output', str(out)]
        subprocess.run(cmd, timeout=rem, check=True)
        results.append({'mode': m, **json.loads((out / f"raw_{tag}.json").read_text())})
    for m, root in [('before', args.before), ('after', args.after)]:
        rem = deadline - time.monotonic()
        if rem <= 0: raise TimeoutError('600-second experiment cap')
        cmd = [sys.executable, __file__, '--worker-root', root, '--worker-tag', f"prof_{m}", '--worker-type', 'profile', '--observation', args.observation, '--registry', args.registry, '--output', str(out)]
        subprocess.run(cmd, timeout=rem, check=True)
        profiles[m] = json.loads((out / f"raw_prof_{m}.json").read_text())
except Exception as e:
    results.append({'error': str(e), 'partial': True})

digests = {r['summary_digest'] for r in [*results,*profiles.values()] if 'summary_digest' in r}
obs_digests = {r['obs_digest'] for r in [*results,*profiles.values()] if 'obs_digest' in r}
rows = {r['summary_rows'] for r in [*results,*profiles.values()] if 'summary_rows' in r}
assert len(digests) <= 1 and len(obs_digests) <= 1 and len(rows) <= 1, f"Parity violation: digests={digests}"
summary = {'trials': results, 'profiles': profiles, 'parity_verified': len(results)==6 and len(profiles)==2 and len(digests)==len(rows)==len(obs_digests)==1 and not any('error' in r for r in results), 'summary_digest': next(iter(digests), None), 'summary_rows': next(iter(rows), None)}
(out / 'benchmark_receipt.json').write_text(json.dumps(summary, indent=2))
print(json.dumps(summary, indent=2))

raise SystemExit(0 if summary['parity_verified'] else 1)
