#!/bin/bash
# Run only with R set to the local offline work71 folder and a unique prefix.
set -eu
: "${R:?}"
[ -z "$(docker ps -q)" ]
here="$(cd "$(dirname "$0")/.." && pwd)"
archive="$(cd "$1" && pwd)"
prefix=$2
[[ "$prefix" =~ ^[a-zA-Z][a-zA-Z0-9]*$ ]]
cd "$here"
(cd "$archive" && shasum -a 256 -c SHA256SUMS)
failed=0
for kind in fresh converted;do
  for variant in plain heads;do
    for engine in stock endstone;do
      label=$prefix$variant$kind$engine
      printf '%s\n' "$label"
      python3 -B runtime/rc_verify.py "$archive" "$variant" "$kind" "$engine" "$label" > "$R/logs/$label.stdout" 2>&1 &
      if [ "$engine" = stock ];then p=$!;else q=$!;fi
    done
    wait "$p" || failed=1
    wait "$q" || failed=1
  done
done
exit "$failed"
