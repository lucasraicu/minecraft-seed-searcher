#!/bin/bash
# Two-level heavy-job lock for the Mansion plan (Claude track C and Codex track X).
#
#   lock.sh exclusive <TRACK> "<job>" -- <command...>   timing runs: nothing else heavy may run
#   lock.sh shared    <TRACK> "<job>" -- <command...>   correctness runs: may overlap the other track
#
# TRACK is C (Claude and its subagents) or X (Codex and its workers).
# exclusive takes the old lock directory (compatible with plain `mkdir` holders), then waits until no
# shared job is running. shared registers a marker, then backs off while the exclusive lock exists, and
# allows at most 2 shared jobs per track. Run the script itself as a background job; it waits by polling.
# Markers and the lock are removed on exit, failure included. Markers of dead processes are ignored, never
# deleted by anyone but their owner.
set -u
ROOT=${SEED_LOCK_ROOT:-/Users/lucasraicu/Downloads}
LOCK=$ROOT/.seed-search-2670-heavy.lock
SHARED=$ROOT/.seed-search-2670-shared
POLL=${SEED_LOCK_POLL:-20}
MAX_PER_TRACK=2

mode=${1:?mode}; track=${2:?track}; job=${3:?job}; shift 3
[[ ${1:-} == -- ]] && shift
[[ $# -gt 0 ]] || { echo "lock.sh: no command" >&2; exit 2; }
[[ $mode == exclusive || $mode == shared ]] || { echo "lock.sh: bad mode $mode" >&2; exit 2; }
mkdir -p "$SHARED"

live_markers() {  # [prefix] -> count of markers whose process is alive
    local n=0 f pid
    for f in "$SHARED"/"${1:-}"*; do
        [[ -e $f ]] || continue
        pid=${f##*-}
        kill -0 "$pid" 2>/dev/null && n=$((n+1))
    done
    echo $n
}

if [[ $mode == exclusive ]]; then
    until mkdir "$LOCK" 2>/dev/null; do sleep "$POLL"; done
    trap 'rm -rf "$LOCK"' EXIT
    echo "$track $(date -Iseconds) EXCLUSIVE $job PID $$" > "$LOCK/owner"
    while [[ $(live_markers) -gt 0 ]]; do sleep "$POLL"; done
    echo "lock.sh: exclusive held $(date -Iseconds): $job" >&2
else
    marker=$SHARED/$track-$$
    while :; do
        echo "$track $(date -Iseconds) SHARED $job" > "$marker"
        if [[ ! -d $LOCK && $(live_markers "$track-") -le $MAX_PER_TRACK ]]; then break; fi
        rm -f "$marker"; sleep "$POLL"
    done
    trap 'rm -f "$marker"' EXIT
    echo "lock.sh: shared slot held $(date -Iseconds): $job" >&2
fi
"$@"
