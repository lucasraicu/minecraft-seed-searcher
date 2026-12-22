#!/bin/bash
# Rebuild from a sealed Phase 5 input and compare without overwriting any output.
set -eu
umask 077
unset PYTHONOPTIMIZE
: "${R:?Set R to the local work71 directory}"
cd "$(dirname "$0")/.."
source_root="$PWD"
scratch=$(mktemp -d "$R/rc-rebuild.XXXXXXXX")
echo "Independent rebuild in $scratch"
mkdir "$scratch/packages"
cp -cR runtime "$scratch/runtime"
cp -cR source "$scratch/source"
cp -cR packages/candidate "$scratch/packages/candidate"
cd "$scratch"
for variant in plain heads;do
 python3 -B runtime/rc_assemble.py "$variant" "packages/rc-$variant"
 diff -qr "$source_root/packages/rc-$variant" "packages/rc-$variant"
done
python3 -B runtime/rc_zip.py packages/device-rc
diff -qr "$source_root/packages/device-rc" packages/device-rc
(cd packages/device-rc && shasum -a 256 -c SHA256SUMS)
