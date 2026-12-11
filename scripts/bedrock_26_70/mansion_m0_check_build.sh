#!/usr/bin/env bash
# Build scripts/bedrock_26_70/mansion_m0_check.c with the native build's flags (native/build.py) and the
# 26.70 profile. Usage: mansion_m0_check_build.sh OUTPUT [OPENMP_PREFIX]
set -euo pipefail
cd "$(dirname "$0")/../.."
out=$1; prefix=${2:-}
srcs=()
for u in noise biomes layers biomenoise cave generator finders util quadbase mt; do srcs+=("vendor/cubiomes-bedrock/$u.c"); done
flags=(-O3 -std=c11 -fwrapv -fno-inline-functions -DSS_BEDROCK_2670=1 -Inative -Ivendor/cubiomes-bedrock)
libs=(-lm)
if [[ -n "$prefix" ]]; then
  flags+=(-Xpreprocessor -fopenmp "-I$prefix/include")
  libs+=("-L$prefix/lib" -lomp "-Wl,-rpath,$prefix/lib")
else
  flags+=(-Wno-unknown-pragmas)
fi
cc "${flags[@]}" scripts/bedrock_26_70/mansion_m0_check.c "${srcs[@]}" "${libs[@]}" -o "$out"
