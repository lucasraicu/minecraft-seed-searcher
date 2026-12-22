#!/bin/bash
# Run on the configured Linux host in the immutable release's upper-ab-ops sibling.
set -euo pipefail
umask 077
bundle=$(cd -P -- "$(dirname -- "$0")" && pwd)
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
cd "$bundle"
case "${1:-}" in
    start|resume|status) tag=upper-ab-v1 ;;
    probe|probe-status) tag=upper-ab-probe ;;
    check) tag=upper-ab-fixtures ;;
    *) echo 'Expected check, probe, probe-status, start, resume or status' >&2; exit 2 ;;
esac
root=$base/$tag
[[ $(realpath -m "$root") == "$root" && $(realpath "$bundle/../source") == "$HOME/seed-clustering-releases/ranked-c5f1f1d-v1/source" ]]
sha256sum --check --quiet SHA256SUMS
case "$1" in
    status|probe-status)
        cat "$root/status.json"
        if [[ -f $root/.clustering-writer.lock ]]; then
            pid=$(cat "$root/.clustering-writer.lock")
            if flock -n "$root/.clustering-writer.lock" true; then echo 'lock free'
            else echo 'lock held'; ps -p "$pid" -o pid,etime,nlwp,pcpu,rss,comm; fi
        fi
        if [[ -f $root/SUCCESS.json ]]; then echo "Completion receipt $root/SUCCESS.json"; fi
        exit 0 ;;
    check) mkdir -p "$root" ;;
    *)
        if [[ ${2:-} != --inside ]]; then
            if [[ $1 == resume ]]; then
                [[ -f $root/identity.json && ! -e $root/SUCCESS.json ]]
            else
                mkdir -- "$root"
            fi
            tmux -L "$tag" new-session -d -s "$tag" -c "$bundle" /usr/bin/env \
                "SEED_USERNAME=$SEED_USERNAME" "SEED_HOSTNAME=$SEED_HOSTNAME" \
                "SEED_STORAGE_PATH=$SEED_STORAGE_PATH" "CLUSTERING_DATA=$SEED_STORAGE_PATH" \
                /bin/bash "$bundle/upper_ab.sh" "$1" --inside
            echo "Submitted detached $tag. Check status and the exit receipt."
            exit 0
        fi
        [[ -d $root && -n ${TMUX:-} ]]
        attempt="$root/attempt-$(date -u +%Y%m%dT%H%M%S)-$$"
        exec >>"$attempt.log" 2>&1
        trap 'rc=$?; printf "%s\n" "$rc" >"$attempt.rc.tmp"; mv "$attempt.rc.tmp" "$attempt.rc"' EXIT
        date -u ;;
esac
source "$HOME/.local/seed-tools/2670/distance1/env.sh"
[[ "$CLUSTERING_DATA/seed-clustering-26.70" == "$base" ]] ||
    { echo "Seed environment changed the data directory" >&2; exit 1; }
cd "$bundle/../source"
export OMP_DYNAMIC=FALSE OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
runner=(taskset -c 0-47 "$PWD/.venv/bin/python" -IB -X cpu_count=48)
if [[ $1 == check ]]; then
    "${runner[@]}" "$bundle/check_upper_ab.py" "$root"
else
    /usr/bin/time -f '%e %U %S %M' -o "$attempt.resources" "${runner[@]}" "$bundle/upper_ab.py" "$1" "$root"
fi
