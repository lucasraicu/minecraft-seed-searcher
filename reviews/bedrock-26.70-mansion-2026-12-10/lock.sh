#!/bin/bash
# Two-level heavy-job lock for the Mansion plan (Claude track C and Codex track X).
#
#   lock.sh exclusive <TRACK> "<job>" -- <command...>   timing runs: nothing else heavy may run
#   lock.sh shared    <TRACK> "<job>" -- <command...>   correctness runs: may overlap the other track
#
# TRACK is C (Claude and its subagents) or X (Codex and its workers). Both tracks use only this script; no plain
# `mkdir` holder of the lock directory is used during the Mansion plan.
# exclusive takes the lock directory, then waits until no shared job is running. shared registers a marker, then
# backs off while the exclusive lock exists, and allows at most 2 shared jobs per track. Registration before the
# directory test is what makes the two modes exclusive. Run the script itself as a background job.
#
# The command runs in its own process group under this wrapper. INT/TERM/HUP to the wrapper terminate the whole
# group. The marker (or the lock's owner file) records both the wrapper and the job PID; it counts as live while
# either is alive, so a job orphaned by a SIGKILLed wrapper still holds its slot. Markers and the lock are removed
# on exit, failure included, by their owner only. A stale lock directory (both PIDs dead) is removed only by its
# own track.
#
# Optional: SEED_LOCK_WAIT_MAX (seconds to wait for the lock, then exit 124), SEED_LOCK_HOLD_MAX (seconds of hold,
# then the job group is terminated and the exit is 124), SEED_LOCK_POLL (default 20).
# Exit codes: the command's own status; 2 usage; 124 wait or hold deadline; 125 lock infrastructure failure.
set -u
ROOT=${SEED_LOCK_ROOT:-/Users/lucasraicu/Downloads}
LOCK=$ROOT/.seed-search-2670-heavy.lock
SHARED=$ROOT/.seed-search-2670-shared
POLL=${SEED_LOCK_POLL:-20}
WAIT_MAX=${SEED_LOCK_WAIT_MAX:-0}
HOLD_MAX=${SEED_LOCK_HOLD_MAX:-0}
MAX_PER_TRACK=2

usage() { echo "lock.sh: $*" >&2; exit 2; }
mode=${1:-}; track=${2:-}; job=${3:-}
[[ $mode == exclusive || $mode == shared ]] || usage "bad mode '${mode}'"
[[ $track == C || $track == X ]] || usage "bad track '${track}'"
[[ -n $job ]] || usage "no job name"
shift 3
[[ ${1:-} == -- ]] && shift
[[ $# -gt 0 ]] || usage "no command"
for v in "$POLL" "$WAIT_MAX" "$HOLD_MAX"; do [[ $v =~ ^[0-9]+$ ]] || usage "bad number '$v'"; done
[[ $POLL -ge 1 ]] || usage "poll must be >= 1"
[[ -d $ROOT ]] || { echo "lock.sh: root $ROOT missing" >&2; exit 125; }
mkdir -p "$SHARED" || { echo "lock.sh: cannot create $SHARED" >&2; exit 125; }

alive() { [[ -n ${1:-} ]] && kill -0 "$1" 2>/dev/null; }
file_live() {  # <file> <wrapper pid>: live if the wrapper or the recorded job pid is alive
    local child
    alive "$2" && return 0
    child=$(sed -n 's/.*JOBPID \([0-9][0-9]*\).*/\1/p' "$1" 2>/dev/null | head -1)
    alive "$child"
}
live_markers() {  # [prefix] -> count of live markers
    local n=0 f
    for f in "$SHARED"/"${1:-}"*; do
        [[ -e $f ]] || continue
        file_live "$f" "${f##*-}" && n=$((n+1))
    done
    echo $n
}
nap() { sleep $(( POLL + RANDOM % (POLL > 4 ? POLL / 4 : 1) )); }
t0=$SECONDS
waited() { [[ $WAIT_MAX -gt 0 && $(( SECONDS - t0 )) -ge $WAIT_MAX ]]; }

cleanup=:
trap 'eval "$cleanup"' EXIT
if [[ $mode == exclusive ]]; then
    until mkdir "$LOCK" 2>/dev/null; do
        [[ -d $LOCK ]] || { echo "lock.sh: cannot create $LOCK" >&2; exit 125; }
        owner=$(cat "$LOCK/owner" 2>/dev/null)
        opid=$(sed -n 's/.* PID \([0-9][0-9]*\).*/\1/p' <<<"$owner" | head -1)
        if [[ -n $opid ]] && ! file_live "$LOCK/owner" "$opid"; then
            if [[ ${owner%% *} == "$track" ]]; then
                echo "lock.sh: removing own track's stale lock: $owner" >&2; rm -rf "$LOCK"; continue
            fi
            echo "lock.sh: lock held by a dead owner of the other track, not removed: $owner" >&2
        fi
        waited && { echo "lock.sh: wait deadline" >&2; exit 124; }
        nap
    done
    cleanup='rm -rf "$LOCK"'
    echo "$track $(date -Iseconds) EXCLUSIVE $job PID $$" > "$LOCK/owner" || { echo "lock.sh: owner write failed" >&2; exit 125; }
    while [[ $(live_markers) -gt 0 ]]; do waited && { echo "lock.sh: wait deadline" >&2; exit 124; }; nap; done
    record="$LOCK/owner"
    echo "lock.sh: exclusive held $(date -Iseconds): $job" >&2
else
    marker=$SHARED/$track-$$
    cleanup='rm -f "$marker"'
    while :; do
        echo "$track $(date -Iseconds) SHARED $job" > "$marker" || { echo "lock.sh: marker write failed" >&2; exit 125; }
        if [[ ! -d $LOCK && $(live_markers "$track-") -le $MAX_PER_TRACK ]]; then break; fi
        rm -f "$marker"
        waited && { echo "lock.sh: wait deadline" >&2; exit 124; }
        nap
    done
    record=$marker
    echo "lock.sh: shared slot held $(date -Iseconds): $job" >&2
fi

set -m                      # the job gets its own process group
"$@" &
child=$!
set +m
echo "$(cat "$record") JOBPID $child" > "$record.tmp" && mv "$record.tmp" "$record" \
    || { echo "lock.sh: job pid record failed" >&2; }
stop_job() { kill -TERM -- "-$child" 2>/dev/null || kill -TERM "$child" 2>/dev/null; }
trap 'stop_job; wait "$child"; eval "$cleanup"; exit 130' INT
trap 'stop_job; wait "$child"; eval "$cleanup"; exit 143' TERM HUP
if [[ $HOLD_MAX -gt 0 ]]; then
    ( sleep "$HOLD_MAX"; echo "lock.sh: hold deadline, stopping $job" >&2; kill -TERM -- "-$child" 2>/dev/null ) &
    watchdog=$!
fi
wait "$child"; rc=$?
if [[ ${watchdog:-} ]]; then
    if alive "$watchdog"; then kill "$watchdog" 2>/dev/null; wait "$watchdog" 2>/dev/null
    else rc=124; fi
fi
echo "lock.sh: released rc=$rc $(date -Iseconds): $job" >&2
exit $rc
