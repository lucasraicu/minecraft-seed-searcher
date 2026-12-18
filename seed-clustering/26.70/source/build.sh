#!/usr/bin/env bash
# Run inside a clean, versioned source directory. No installation into the main project.
set -euo pipefail
cd "$(dirname "$0")"
: "${1:?Usage: bash build.sh /absolute/llvm-openmp-prefix}"
prefix=$(cd "$1" && pwd -P)
test -f "$prefix/include/omp.h"
case "$(uname -sm)" in
  'Darwin x86_64') test -f "$prefix/lib/libomp.dylib"; export ARCHFLAGS='-arch x86_64' ;;
  'Linux x86_64') test -f "$prefix/lib/libomp.so" ;;
  *) echo "Requires x86_64 macOS or Linux" >&2; exit 1 ;;
esac
unset CFLAGS CPPFLAGS LDFLAGS CXXFLAGS SEED_SEARCH_OPENMP_PREFIX PYTHONPATH
export CC=clang SEED_SEARCH_BEDROCK_PROFILE=26.70
py=.venv/bin/python
for dir in .venv src build src/seed_search; do
  if [[ -L $dir ]]; then echo "Refusing symlink $dir" >&2; exit 1; fi
done
if [[ -e build || -e src/seed_search/_native.abi3.so ]]; then
  echo "Use a clean release directory. Existing builds are preserved." >&2
  exit 1
fi
"$py" -IB - <<'PY'
import sys, sysconfig
from pathlib import Path
from importlib.metadata import version
if sys.version_info[:2] != (3,13) or Path(sys.prefix).resolve() != Path('.venv').resolve():
    raise SystemExit('Use a private Python 3.13 venv')
for line in Path('requirements.lock').read_text().splitlines():
    name, want = line.split('==')
    if version(name) != want:
        raise SystemExit('Wrong version of '+name)
with (Path(sysconfig.get_path('purelib'))/'clustering-src.pth').open('x') as f:
    print(Path('src').resolve(), file=f)
PY
"$py" -IB native/build.py
"$py" -IB native/clustering/build.py
base=build/clustering/evaluator-2670
"$py" -IB scripts/build_blueprint_batch.py --bedrock-profile 26.70 --output "$base-serial"
"$py" -IB scripts/build_blueprint_batch.py --bedrock-profile 26.70 --output "$base-omp" --openmp-prefix "$prefix"
"$py" -IB native/clustering/upper/build.py --output "$base-upper-omp" --openmp-prefix "$prefix"
"$py" -IB - <<'PY'
from seed_search.clustering import campaign,guard
guard.environment()
print(guard.evaluator_profile())
for name in ('reference','reference-omp','upper'):
    print(name, campaign.FullEvaluator(name).proto.identity['source_digest'])
PY
