from pathlib import Path
from setuptools import setup
from setuptools.command.build_py import build_py as _build_py


class build_py(_build_py):
    """Custom build_py that copies canonical JSON contracts into build_lib.

    Docs/catalog/v1-v3 JSON files are copied to
    build_lib/seed_search/catalog/_contracts/v* for inclusion in wheels,
    never modifying src/.
    """

    def run(self):
        super().run()
        repo_root = Path(__file__).resolve().parent
        docs_catalog = repo_root / "docs" / "catalog"
        build_lib = Path(self.build_lib)
        dest_contracts = build_lib / "seed_search" / "catalog" / "_contracts"

        for version in ("v1", "v2", "v3"):
            src_dir = docs_catalog / version
            dest_dir = dest_contracts / version
            if not src_dir.is_dir():
                continue
            dest_dir.mkdir(parents=True, exist_ok=True)
            for json_path in sorted(src_dir.glob("*.json")):
                dest_file = dest_dir / json_path.name
                dest_file.write_bytes(json_path.read_bytes())

    def get_outputs(self, include_bytecode=1):
        outputs = super().get_outputs(include_bytecode=include_bytecode)
        repo_root = Path(__file__).resolve().parent
        docs_catalog = repo_root / "docs" / "catalog"
        build_lib = Path(self.build_lib)
        dest_contracts = build_lib / "seed_search" / "catalog" / "_contracts"

        for version in ("v1", "v2", "v3"):
            src_dir = docs_catalog / version
            dest_dir = dest_contracts / version
            if not src_dir.is_dir():
                continue
            for json_path in sorted(src_dir.glob("*.json")):
                outputs.append(str(dest_dir / json_path.name))
        return outputs


setup(
    cffi_modules=["native/build.py:ffibuilder", "native/blueprint_build.py:ffibuilder"],
    cmdclass={"build_py": build_py},
)
