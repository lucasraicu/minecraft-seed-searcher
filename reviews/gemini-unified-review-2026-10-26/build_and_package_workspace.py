from pathlib import Path
import tarfile, tempfile, subprocess, os

root = Path(__file__).resolve().parents[2]
addon = root / 'server-addons/economy'

with tempfile.TemporaryDirectory(prefix='gemini-build-deps-') as d:
    with tarfile.open(root / 'reviews/all-systems-execution-2026-10-25/worker-runtime.tar.xz') as t:
        t.extractall(d, filter='data')
    env = dict(os.environ, REVIEW_DEPS=str(Path(d) / 'node_modules'))
    node = '/private/tmp/minecraft-economy-node-afea68f4c6280aa3/node'
    
    # 1. Run prepare_bank.py
    subprocess.run(['python3', str(addon / 'tools/prepare_bank.py'), '--prepare'], cwd=addon, check=True)
    
    # 2. Compile main.ts to economy_bp/scripts/main.js
    build_js = """
    const { createRequire } = require('module');
    const r = createRequire(process.env.REVIEW_DEPS + '/run.cjs');
    const esbuild = r('esbuild');
    const path = require('path');
    
    const entry = path.resolve(process.argv[1]);
    const outfile = path.resolve(process.argv[2]);
    
    console.log(`Building ${entry} -> ${outfile}`);
    esbuild.buildSync({
      entryPoints: [entry],
      outfile,
      bundle: true,
      format: 'esm',
      target: 'es2022',
      platform: 'neutral',
      external: [
        '@minecraft/server',
        '@minecraft/server-ui',
        '@minecraft/server-admin',
        '@minecraft/server-gametest',
        '@minecraft/server-net',
        '@minecraft/common',
        '@minecraft/vanilla-data'
      ],
      logLevel: 'info'
    });
    console.log('Build succeeded.');
    """
    entry_point = addon / 'src/main.ts'
    out_file = addon / 'economy_bp/scripts/main.js'
    subprocess.run([node, '-e', build_js, str(entry_point), str(out_file)], cwd=addon, env=env, check=True)
    
    # 3. Run packager.py
    packager_py = addon / 'tools/packaging/packager.py'
    subprocess.run(['python3', str(packager_py)], cwd=addon, check=True)

print("Build and packaging complete.")

