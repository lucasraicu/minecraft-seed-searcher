#!/bin/bash
set -eu
umask 077
export T="$(cd "$(dirname "$0")/.." && pwd)"
: "${R:?Set R to the absolute path of your local work71 directory}"
export R
: "${S:?Set S to the directory of the frozen 50-player baseline}"
[[ "$R" == /* && -d "$R/phase678" && "$S" == "$R"/benchmark-kit/* && -d "$S/harness" ]] ||
    { echo 'Check the local work71 and baseline paths' >&2; exit 1; }
export X="$R/phase678" KIT="$R/benchmark-kit" S
export PYTHONDONTWRITEBYTECODE=1
unset PYTHONOPTIMIZE
cd "$X"
exec python3 -B -u "$T/deployment/benchmark71/remaining.py" "$@"
