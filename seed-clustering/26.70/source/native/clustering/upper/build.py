"""Build the private upper-half evaluator without editing shared native inputs."""
import argparse
import ctypes
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
BASE_DIGEST = "e2dda9dd2aaaba11fd031cbbdba33722da36afa5ad0cb6dc5ca8589e0ecd83a1"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build_upper(output, openmp_prefix=None):
    sys.path.insert(0, str(ROOT / "scripts"))
    from build_blueprint_batch import build

    output = Path(output).resolve()
    output.mkdir(parents=True, exist_ok=False)
    files = (HERE / "build.py", HERE / "hooks.patch", HERE / "cache.inc")
    extra = {str(p.relative_to(ROOT)): digest(p) for p in files}
    # CFFI compiles in tmp. Quoted includes resolve beside the generated C
    # before the shared include path. Publish only the extension and manifest.
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        for name in ("blueprint_batch.inc", "blueprint_dynamic.inc"):
            shutil.copyfile(ROOT / "native" / name, Path(tmp) / name)
        subprocess.run(["patch", "-p0", "-F0", "-f", "-i", str(HERE / "hooks.patch")],
                       cwd=tmp, check=True)
        identity = build(tmp, openmp_prefix, bedrock_profile="26.70")
        if identity["source_digest"] != BASE_DIGEST:
            raise ValueError("Revalidate upper-half assumptions against the changed native sources")
        src = Path(identity["extension"])
        if ctypes.CDLL(str(src)).nb_upper_version() != 1:
            raise RuntimeError("Upper-half hooks missing")
        if any(digest(ROOT / name) != value for name, value in extra.items()):
            raise RuntimeError("Upper-half inputs changed during build")
        identity.update(scope="private 26.70 upper-half v1", upper_half_version=1,
                        base_source_digest=BASE_DIGEST, extension=str(output / src.name))
        identity["inputs"].update(extra)
        encoded = json.dumps(identity["inputs"], sort_keys=True).encode()
        identity["source_digest"] = hashlib.sha256(encoded).hexdigest()
        src.rename(output / src.name)
        manifest = Path(tmp) / "identity.json"
        manifest.write_text(json.dumps(identity, indent=2) + "\n")
        manifest.rename(output / "identity.json")
    return identity


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--openmp-prefix", type=Path)
    args = parser.parse_args()
    print(build_upper(args.output, args.openmp_prefix)["extension"])
