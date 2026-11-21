from pathlib import Path
import tarfile, tempfile, subprocess, os

root = Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory(prefix='gemini-verify-deps-') as d:
    with tarfile.open(root / 'reviews/all-systems-execution-2026-10-25/worker-runtime.tar.xz') as t:
        t.extractall(d, filter='data')
    env = dict(os.environ, REVIEW_DEPS=str(Path(d) / 'node_modules'))
    node = '/private/tmp/minecraft-economy-node-afea68f4c6280aa3/node'
    js = "const {createRequire}=require('module'); const r=createRequire(process.env.REVIEW_DEPS+'/run.cjs');r('esbuild').buildSync({entryPoints:['reviews/gemini-remediation-execution-2026-10-26/verify_storage.ts'],outfile:process.argv[1],bundle:true,platform:'node',format:'cjs'});"
    out = Path(d) / 'verify.cjs'
    subprocess.run([node, '-e', js, str(out)], cwd=root, env=env, check=True)
    result = subprocess.run([node, str(out)], capture_output=True, text=True)
    print(result.stdout)
    if result.stderr:
        print(result.stderr)
    (root / 'reviews/gemini-remediation-execution-2026-10-26/STORAGE_INDEPENDENT_RESULT.json').write_text(
        result.stdout if result.returncode == 0 else result.stderr
    )
    raise SystemExit(result.returncode)

