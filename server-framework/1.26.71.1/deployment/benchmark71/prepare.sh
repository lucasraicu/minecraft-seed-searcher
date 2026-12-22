#!/bin/bash
# On the original Mac after exporting R, DL, T, KIT, S, CAM and a fresh X.
set -eu
umask 077
: "${R:?}" "${DL:?}" "${T:?}" "${X:?}" "${KIT:?}" "${S:?}" "${CAM:?}"
test "$(dirname "$X")" = "$R"
test "$KIT" = "$R/benchmark-kit"
test ! -e "$X"
go version | grep -q 'go1.26.12 '
mkdir "$X"
tools="$T/deployment/benchmark71"
cd "$X"
cp -cR "$T" stage
cp -cR "$CAM" campaign71
mkdir scratchnic
cp "$tools/internal_only.py" scratchnic/
python3 -m pip install --no-deps --target scratchnic/netdeps pyroute2==0.9.5
python3 -m pip install --only-binary=:all: --platform manylinux2014_x86_64 --python-version 3.12 --implementation cp --abi cp312 --target campaign71/deps Jinja2==3.1.6 MarkupSafe==3.0.3
for n in 58 71;do
    d="study$n"
    mkdir -p "$d"/{cache/w,results}
    cp -cR "$S"/{harness,machine.toml,upstream-commit.txt} "$d/"
    cp -cR "$S"/cache/{dl,i} "$d/cache/"
    b=bots
    if [ "$n" = 58 ];then b=oldbots;fi
    mkdir "$b"
    cp -cR "$S"/harness/bots/{core,loadbot} "$b/"
    cp "$tools/p$n"/go.{mod,sum} "$b/loadbot/"
done
export GOWORK=off GOTOOLCHAIN=local
export GOPATH="$X/gopath" GOCACHE="$X/gocache"
python3 -B "$tools/loop.py"
(cd bots/loadbot && go mod download github.com/sandertv/gophertunnel@v1.63.0 github.com/sandertv/gophertunnel@v1.64.1)
python3 -B "$tools/client58.py"
for b in bots oldbots;do
    out=loadbot
    if [ "$b" = oldbots ];then out=oldbot;fi
    (cd "$b/loadbot" && GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -o "$X/$out" .)
done
python3 -B "$tools/prep71.py"
python3 -B "$tools/transport.py" 71 58
for v in plain heads; do python3 -B "$tools/populate.py" "$v";done
