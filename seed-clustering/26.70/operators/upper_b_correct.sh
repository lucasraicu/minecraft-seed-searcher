#!/bin/bash
set -euo pipefail
umask 077
bundle=$(cd -P -- "$(dirname -- "$0")" && pwd)
cd "$bundle"
# Require an independently configured identity, including on a detached restart.
: "${SEED_USERNAME:?Set the expected operator username}"
: "${SEED_HOSTNAME:?Set the expected short hostname}"
: "${SEED_STORAGE_PATH:?Set the absolute clustering data parent}"
[[ $(id -un) == "$SEED_USERNAME" && $(hostname -s) == "$SEED_HOSTNAME" ]] ||
    { echo "Unexpected seed operator or host" >&2; exit 1; }
[[ "$SEED_STORAGE_PATH" == /* && "$SEED_STORAGE_PATH" != / && -d "$SEED_STORAGE_PATH" &&
   $(realpath -e -- "$SEED_STORAGE_PATH") == "$SEED_STORAGE_PATH" &&
   ${CLUSTERING_DATA-"$SEED_STORAGE_PATH"} == "$SEED_STORAGE_PATH" ]] ||
    { echo "Unexpected seed data directory" >&2; exit 1; }
export CLUSTERING_DATA="$SEED_STORAGE_PATH"
base="$SEED_STORAGE_PATH/seed-clustering-26.70"
root="$base/upper-b-corrected-v1"
tag=upper-b-corrected-v1
[[ $(realpath -m "$root") == "$root" &&
   $(realpath "$bundle/../source") == "$HOME/seed-clustering-releases/ranked-c5f1f1d-v1/source" ]]
sha256sum --check --quiet SHA256SUMS
case "${1:-}" in
    status)
        cat "$root/status.json"
        tmux -L "$tag" list-sessions -F '#{session_name} attached=#{session_attached}' || true
        exit 0 ;;
    check) ;;
    start)
        if [[ ${2:-} != --inside ]]; then
            mkdir -- "$root"
            tmux -L "$tag" new-session -d -s "$tag" -c "$bundle" /usr/bin/env \
                "SEED_USERNAME=$SEED_USERNAME" "SEED_HOSTNAME=$SEED_HOSTNAME" \
                "SEED_STORAGE_PATH=$SEED_STORAGE_PATH" "CLUSTERING_DATA=$SEED_STORAGE_PATH" \
                /bin/bash "$bundle/upper_b_correct.sh" start --inside
            exit 0
        fi
        [[ -d $root && -n ${TMUX:-} ]]
        attempt="$root/attempt-$(date -u +%Y%m%dT%H%M%S)-$$"
        exec >>"$attempt.log" 2>&1
        trap 'rc=$?; printf "%s\n" "$rc" >"$attempt.rc.tmp"; mv "$attempt.rc.tmp" "$attempt.rc"' EXIT ;;
    *) exit 2 ;;
esac
source "$HOME/.local/seed-tools/2670/distance1/env.sh"
[[ "$CLUSTERING_DATA/seed-clustering-26.70" == "$base" ]] ||
    { echo "Seed environment changed the data directory" >&2; exit 1; }
cd "$bundle/../source"
export OMP_DYNAMIC=FALSE OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
if [[ $1 == check ]]; then
    nice -n 15 taskset -c 48 "$PWD/.venv/bin/python" -IB -X cpu_count=48 "$bundle/check_upper_b_correct.py"
    nice -n 15 taskset -c 48 "$PWD/.venv/bin/python" -IB -X cpu_count=48 "$bundle/check_upper_b.py"
else
    /usr/bin/time -f '%e %U %S %M' -o "$attempt.resources" taskset -c 0-47 "$PWD/.venv/bin/python" -IB -X cpu_count=48 "$bundle/upper_b_correct.py" "$root"
fi
