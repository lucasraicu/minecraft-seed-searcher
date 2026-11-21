#!/usr/bin/env python3
"""Central Bank & Player Economy Addon Packager (Python stdlib).

Creates deterministic release deliverables:
- dist/Central_Bank_Economy.mcaddon (nested BP and RP mcpacks)
- dist/economy_bp.mcpack
- dist/economy_rp.mcpack
- dist/Central_Bank_Economy_BDS.zip (behavior/resource packs, docs, qualification)
- dist/build-metadata.json
- dist/SHA256SUMS (exact 4 archives + build-metadata.json)
"""

import hashlib
import io
import json
import os
from pathlib import Path
import struct
import sys
import zipfile

EXPECTED_ORIGINAL_BANK_SHA256 = "6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3"
EXPECTED_ORIGINAL_BANK_SIZE = 271242

EXPECTED_RECONSTRUCTED_BANK_SHA256 = "e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe"
EXPECTED_BANK_SHA256 = EXPECTED_RECONSTRUCTED_BANK_SHA256
EXPECTED_BANK_SIZE = 271242

CANONICAL_DIMENSIONS = [33, 32, 37]
CANONICAL_VOLUME = 33 * 32 * 37  # 39072 blocks

FIXED_ZIP_DATETIME = (1980, 1, 1, 0, 0, 0)
STANDARD_FILE_PERMS = 0o100644 << 16
MAX_UNCOMPRESSED_SIZE = 100 * 1024 * 1024
MAX_COMPRESSION_RATIO = 100

EXCLUDED_NAMES = {".DS_Store", "Thumbs.db", "__pycache__", ".git", "node_modules"}
EXCLUDED_EXTS = {".pyc", ".pem", ".key", ".ts", ".map"}


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def compute_file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


def _load_nbt_reader(search_dir: Path | None = None):
    if "nbt_codec" in sys.modules:
        mod = sys.modules["nbt_codec"]
        if hasattr(mod, "NBTReader"):
            return mod.NBTReader

    candidate_paths = []
    if search_dir is not None:
        candidate_paths.extend([
            search_dir / "tools" / "mcstructure" / "nbt_codec.py",
            search_dir / "tools" / "packaging" / "nbt_codec.py",
            search_dir / "nbt_codec.py",
            search_dir.parent / "tools" / "mcstructure" / "nbt_codec.py",
        ])
    here = Path(__file__).resolve().parent
    candidate_paths.extend([
        here / "nbt_codec.py",
        here.parent / "mcstructure" / "nbt_codec.py",
        here.parent.parent / "tools" / "mcstructure" / "nbt_codec.py",
        Path.cwd() / "tools" / "mcstructure" / "nbt_codec.py",
        Path.cwd() / "nbt_codec.py",
    ])

    import importlib.util
    for cand in candidate_paths:
        if cand.is_file():
            spec = importlib.util.spec_from_file_location("nbt_codec", cand)
            if spec and spec.loader:
                mod = importlib.util.module_from_spec(spec)
                sys.modules["nbt_codec"] = mod
                spec.loader.exec_module(mod)
                if hasattr(mod, "NBTReader"):
                    return mod.NBTReader

    try:
        import nbt_codec
        return nbt_codec.NBTReader
    except ImportError:
        pass

    raise ImportError("Failed to locate local nbt_codec.py module with NBTReader")


def unwrap_root(root):
    if isinstance(root, tuple):
        for elem in reversed(root):
            if isinstance(elem, dict):
                return elem
            if isinstance(elem, tuple):
                unwrapped = unwrap_root(elem)
                if isinstance(unwrapped, dict):
                    return unwrapped
    return root


def unwrap_value(val):
    if isinstance(val, tuple) and len(val) == 2 and isinstance(val[0], int):
        return unwrap_value(val[1])
    return val


def compound_get(compound, key: str, default=None):
    if compound is None:
        return default
    if isinstance(compound, tuple):
        for elem in reversed(compound):
            if isinstance(elem, dict):
                compound = elem
                break
    if not isinstance(compound, dict):
        return default
    if key not in compound:
        return default
    val = compound[key]
    if isinstance(val, tuple) and len(val) == 2 and isinstance(val[0], int):
        return val[1]
    return val


def validate_mcstructure_data(data: bytes, base_dir: Path | None = None) -> dict:
    if not isinstance(data, (bytes, bytearray)):
        raise ValueError("MCStructure data must be bytes")
    reader_cls = _load_nbt_reader(base_dir)
    reader = reader_cls(bytes(data), tolerant=False)
    root_parsed = reader.parse_root(strict_eof=True)
    nbt = unwrap_root(root_parsed)
    if not isinstance(nbt, dict):
        raise ValueError("MCStructure root tag must be a TAG_Compound dictionary")

    fmt_ver = compound_get(nbt, "format_version")
    fmt_ver = unwrap_value(fmt_ver)
    if fmt_ver != 2:
        raise ValueError(f"MCStructure format_version must be 2, got {fmt_ver}")

    size_raw = compound_get(nbt, "size")
    if not isinstance(size_raw, (list, tuple)) or len(size_raw) != 3:
        raise ValueError(f"MCStructure size must be 3 ints, got {size_raw}")
    size = [unwrap_value(x) for x in size_raw]
    if not all(isinstance(x, int) for x in size):
        raise ValueError(f"MCStructure size entries must be ints, got {size}")
    if size != CANONICAL_DIMENSIONS:
        raise ValueError(f"MCStructure dimensions mismatch: expected {CANONICAL_DIMENSIONS}, got {size}")

    origin_raw = compound_get(nbt, "structure_world_origin")
    if not isinstance(origin_raw, (list, tuple)) or len(origin_raw) != 3:
        raise ValueError(f"MCStructure structure_world_origin must be 3 ints, got {origin_raw}")
    origin = [unwrap_value(x) for x in origin_raw]
    if not all(isinstance(x, int) for x in origin):
        raise ValueError(f"MCStructure structure_world_origin entries must be ints, got {origin}")

    structure = compound_get(nbt, "structure")
    if not isinstance(structure, (dict, tuple)):
        raise ValueError("MCStructure missing 'structure' compound")

    palette_comp = compound_get(structure, "palette")
    default_pal = compound_get(palette_comp, "default")
    palette = compound_get(default_pal, "block_palette")
    if not isinstance(palette, (list, tuple)) or len(palette) == 0:
        raise ValueError("MCStructure missing or empty block_palette")
    palette_size = len(palette)

    block_indices = compound_get(structure, "block_indices")
    if not isinstance(block_indices, (list, tuple)) or len(block_indices) == 0:
        raise ValueError("MCStructure missing or invalid block_indices")

    vol = size[0] * size[1] * size[2]
    if vol != CANONICAL_VOLUME:
        raise ValueError(f"Expected canonical volume {CANONICAL_VOLUME}, got {vol}")

    for layer_idx, layer_raw in enumerate(block_indices):
        layer = unwrap_value(layer_raw)
        if not isinstance(layer, (list, tuple)):
            raise ValueError(f"Block indices layer {layer_idx} is not a list/tuple")
        if len(layer) != vol:
            raise ValueError(f"Block indices layer {layer_idx} length {len(layer)} != volume {vol}")
        for idx_raw in layer:
            idx = unwrap_value(idx_raw)
            if not isinstance(idx, int):
                raise ValueError(f"Block index in layer {layer_idx} is not an int: {idx}")
            if idx != -1 and not (0 <= idx < palette_size):
                raise ValueError(f"Block index {idx} out of palette bounds [0, {palette_size - 1}]")

    entities = compound_get(structure, "entities") or []
    entities = unwrap_value(entities)

    return {
        "format_version": fmt_ver,
        "size": size,
        "structure_world_origin": origin,
        "palette_count": palette_size,
        "entities_count": len(entities) if isinstance(entities, (list, tuple)) else 0,
    }


def load_and_verify_provenance(economy_dir: Path) -> tuple[dict, bytes]:
    prov_path = economy_dir / "generated" / "bank-provenance.json"
    if not prov_path.is_file():
        raise ValueError(f"Missing canonical bank provenance file: {prov_path}")
    try:
        prov = json.loads(prov_path.read_text(encoding="utf-8"))
    except Exception as e:
        raise ValueError(f"Failed to parse bank provenance JSON: {e}")

    required_fields = ["candidate_sha256", "size", "dimensions", "runtime_load_verified"]
    for req in required_fields:
        if req not in prov:
            raise ValueError(f"bank-provenance.json missing required field '{req}'")

    if prov.get("runtime_load_verified") is not True:
        raise ValueError("bank-provenance.json runtime_load_verified must be true")

    if prov.get("dimensions") != CANONICAL_DIMENSIONS:
        raise ValueError(f"bank-provenance.json dimensions expected {CANONICAL_DIMENSIONS}, got {prov.get('dimensions')}")

    native_export = prov.get("native_bds_export")
    if native_export is True:
        pass
    else:
        if prov.get("geometry_verified") is not True:
            raise ValueError("Reconstructed provenance requires geometry_verified == true")
        if prov.get("intact_prefix_preserved") is not True:
            raise ValueError("Reconstructed provenance requires intact_prefix_preserved == true")
        src_raw = prov.get("source_raw_sha256") or prov.get("source_world_sha256")
        if src_raw != EXPECTED_ORIGINAL_BANK_SHA256:
            raise ValueError(
                f"Provenance source raw SHA mismatch: expected {EXPECTED_ORIGINAL_BANK_SHA256}, got {src_raw}"
            )

    bank_path = economy_dir / "generated" / "bank.mcstructure"
    if not bank_path.is_file():
        raise ValueError(f"Missing canonical bank structure file: {bank_path}")
    bank_bytes = bank_path.read_bytes()

    if len(bank_bytes) != prov["size"]:
        raise ValueError(f"Canonical bank size mismatch: provenance {prov['size']} != actual {len(bank_bytes)}")
    if len(bank_bytes) != EXPECTED_BANK_SIZE:
        raise ValueError(f"Canonical bank size mismatch: expected {EXPECTED_BANK_SIZE} != actual {len(bank_bytes)}")

    actual_sha = compute_sha256(bank_bytes)
    if actual_sha != prov["candidate_sha256"]:
        raise ValueError(f"Canonical bank SHA256 mismatch: provenance {prov['candidate_sha256']} != actual {actual_sha}")
    if actual_sha != EXPECTED_BANK_SHA256:
        raise ValueError(f"Canonical bank SHA256 mismatch: expected {EXPECTED_BANK_SHA256} != actual {actual_sha}")

    validate_mcstructure_data(bank_bytes, base_dir=economy_dir)
    return prov, bank_bytes


def load_and_verify_qualification(economy_dir: Path) -> dict:
    qual_path = economy_dir / "generated" / "qualification.json"
    if not qual_path.is_file():
        raise ValueError(f"Missing required release qualification report: {qual_path}")
    try:
        qual = json.loads(qual_path.read_text(encoding="utf-8"))
    except Exception as e:
        raise ValueError(f"Failed to parse qualification JSON: {e}")

    for req in ["release_status", "passed_checks", "remaining_checks"]:
        if req not in qual:
            raise ValueError(f"qualification.json missing required schema field: {req}")

    if not isinstance(qual["passed_checks"], list) or not isinstance(qual["remaining_checks"], list):
        raise ValueError("qualification.json passed_checks and remaining_checks must be lists")

    status = str(qual["release_status"]).strip().lower()
    if status not in ("candidate", "ready", "rc", "ga", "production", "release"):
        raise ValueError(f"Invalid release_status in qualification.json: {qual['release_status']}")

    if status in ("ready", "ga", "production", "release") and len(qual["remaining_checks"]) > 0:
        raise ValueError("Release status 'ready' requires remaining_checks to be empty")

    return qual


def should_exclude(rel: Path) -> bool:
    for part in rel.parts:
        if part in EXCLUDED_NAMES or part.startswith(".env"):
            return True
    if rel.suffix.lower() in EXCLUDED_EXTS:
        return True
    return False


def write_zip_entry(zf: zipfile.ZipFile, arcname: str, data: bytes) -> None:
    zinfo = zipfile.ZipInfo(filename=arcname, date_time=FIXED_ZIP_DATETIME)
    zinfo.compress_type = zipfile.ZIP_DEFLATED
    zinfo.external_attr = STANDARD_FILE_PERMS
    zinfo.create_system = 3
    zf.writestr(zinfo, data, compresslevel=9)


def add_dir_to_zip(zf: zipfile.ZipFile, source_dir: Path, archive_prefix: str = "", is_bp: bool = False) -> None:
    entries = []
    for root, _, files in os.walk(source_dir):
        for f in files:
            p = Path(root) / f
            rel = p.relative_to(source_dir)
            if should_exclude(rel):
                continue
            posix_rel = rel.as_posix()
            if is_bp and posix_rel == "structures/bank.mcstructure":
                continue
            entries.append((posix_rel, p))
    entries.sort(key=lambda x: x[0])
    for posix_rel, p in entries:
        arcname = f"{archive_prefix}/{posix_rel}".lstrip("/")
        write_zip_entry(zf, arcname, p.read_bytes())


def validate_zip_safety(zf: zipfile.ZipFile, archive_name: str) -> list[str]:
    infolist = zf.infolist()
    if not infolist:
        raise ValueError(f"Archive {archive_name} is empty")
    namelist = [info.filename for info in infolist]
    if len(namelist) != len(set(namelist)):
        raise ValueError(f"Duplicate entry paths detected in archive {archive_name}")

    total_uncompressed = 0
    for info in infolist:
        name = info.filename
        if name.startswith("/") or name.startswith("\\"):
            raise ValueError(f"Security: leading slash in entry: {name}")
        if len(name) >= 2 and name[1] == ":" and name[0].isalpha():
            raise ValueError(f"Security: Windows drive letter in entry: {name}")
        if "\\" in name:
            raise ValueError(f"Security: backslash not permitted in zip entry: {name}")
        parts = Path(name).parts
        if ".." in parts or any(part == ".." for part in name.split("/")):
            raise ValueError(f"Security: directory traversal '..' in entry: {name}")
        if (info.external_attr >> 16) & 0o170000 == 0o120000:
            raise ValueError(f"Security: symlink entry not permitted: {name}")
        if info.flag_bits & 0x1:
            raise ValueError(f"Security: encrypted entry not permitted: {name}")
        total_uncompressed += info.file_size
        if info.file_size > 1024 and info.file_size / max(info.compress_size, 1) > MAX_COMPRESSION_RATIO:
            raise ValueError(f"Security: suspicious compression ratio in entry {name}")

    if total_uncompressed > MAX_UNCOMPRESSED_SIZE:
        raise ValueError(f"Security: uncompressed size ({total_uncompressed} bytes) exceeds limit ({MAX_UNCOMPRESSED_SIZE}) in {archive_name}")

    for name in namelist:
        if name.endswith("structures/bank.mcstructure"):
            raise ValueError(
                f"Malformed original bank structure found in archive {archive_name}:{name}; "
                "original baseline bank must never be distributed!"
            )

    corrupted = zf.testzip()
    if corrupted:
        raise ValueError(f"Archive {archive_name} CRC-32 check failed on entry: {corrupted}")

    return namelist


def validate_archive_structure(
    archive_path: Path,
    archive_type: str,
    canonical_bank_sha: str | None = None,
    canonical_bank_size: int | None = None,
) -> None:
    if not archive_path.is_file():
        raise ValueError(f"Archive file does not exist: {archive_path}")

    expected_bank_sha = canonical_bank_sha or EXPECTED_BANK_SHA256
    expected_bank_size = canonical_bank_size or EXPECTED_BANK_SIZE

    with zipfile.ZipFile(archive_path, "r") as zf:
        namelist = validate_zip_safety(zf, archive_path.name)

        if archive_type == "mcaddon":
            mcpack_entries = [name for name in namelist if name.endswith(".mcpack")]
            if len(mcpack_entries) == 2:
                bp_entry = next((n for n in mcpack_entries if "bp" in n.lower()), None)
                rp_entry = next((n for n in mcpack_entries if "rp" in n.lower()), None)
                if not bp_entry or not rp_entry:
                    raise ValueError(f"mcaddon must contain one BP and one RP .mcpack: {mcpack_entries}")

                bp_bytes = zf.read(bp_entry)
                with zipfile.ZipFile(io.BytesIO(bp_bytes), "r") as bp_zf:
                    bp_names = validate_zip_safety(bp_zf, f"{archive_path.name}->{bp_entry}")
                    if "manifest.json" not in bp_names:
                        raise ValueError(f"Nested BP missing manifest.json in {archive_path.name}")
                    if "scripts/main.js" not in bp_names:
                        raise ValueError(f"Nested BP missing scripts/main.js in {archive_path.name}")
                    if "structures/economy/bank.mcstructure" not in bp_names:
                        raise ValueError(f"Nested BP missing structures/economy/bank.mcstructure in {archive_path.name}")
                    bank_bytes = bp_zf.read("structures/economy/bank.mcstructure")
                    if len(bank_bytes) != expected_bank_size:
                        raise ValueError(f"Nested BP bank size mismatch in {archive_path.name}")
                    if compute_sha256(bank_bytes) != expected_bank_sha:
                        raise ValueError(f"Nested BP bank SHA mismatch in {archive_path.name}")
                    validate_mcstructure_data(bank_bytes, base_dir=archive_path.parent.parent)

                rp_bytes = zf.read(rp_entry)
                with zipfile.ZipFile(io.BytesIO(rp_bytes), "r") as rp_zf:
                    rp_names = validate_zip_safety(rp_zf, f"{archive_path.name}->{rp_entry}")
                    if "manifest.json" not in rp_names:
                        raise ValueError(f"Nested RP missing manifest.json in {archive_path.name}")
                    if "textures/items/bank_card.png" not in rp_names:
                        raise ValueError(f"Nested RP missing bank_card.png in {archive_path.name}")
            else:
                if "Central_Bank_Economy_BP/manifest.json" not in namelist:
                    raise ValueError(f"mcaddon missing Central_Bank_Economy_BP/manifest.json or nested .mcpacks in {archive_path.name}")
                if "Central_Bank_Economy_RP/manifest.json" not in namelist:
                    raise ValueError(f"mcaddon missing Central_Bank_Economy_RP/manifest.json in {archive_path.name}")
                if "Central_Bank_Economy_BP/scripts/main.js" not in namelist:
                    raise ValueError(f"mcaddon missing BP scripts/main.js in {archive_path.name}")
                if "Central_Bank_Economy_BP/structures/economy/bank.mcstructure" not in namelist:
                    raise ValueError(f"mcaddon missing structures/economy/bank.mcstructure in {archive_path.name}")
                if "Central_Bank_Economy_RP/textures/items/bank_card.png" not in namelist:
                    raise ValueError(f"mcaddon missing RP bank_card.png in {archive_path.name}")

        elif archive_type == "bp_mcpack":
            if "manifest.json" not in namelist:
                raise ValueError(f"BP mcpack missing root manifest.json: {archive_path.name}")
            if "scripts/main.js" not in namelist:
                raise ValueError(f"BP mcpack missing scripts/main.js: {archive_path.name}")
            if "structures/economy/bank.mcstructure" not in namelist:
                raise ValueError(f"BP mcpack missing structures/economy/bank.mcstructure: {archive_path.name}")

        elif archive_type == "rp_mcpack":
            if "manifest.json" not in namelist:
                raise ValueError(f"RP mcpack missing root manifest.json: {archive_path.name}")
            if "textures/item_texture.json" not in namelist:
                raise ValueError(f"RP mcpack missing textures/item_texture.json: {archive_path.name}")
            if "textures/items/bank_card.png" not in namelist:
                raise ValueError(f"RP mcpack missing textures/items/bank_card.png: {archive_path.name}")

        elif archive_type == "bds_zip":
            if "behavior_packs/economy_bp/manifest.json" not in namelist:
                raise ValueError(f"BDS ZIP missing behavior_packs/economy_bp/manifest.json: {archive_path.name}")
            if "behavior_packs/economy_bp/structures/economy/bank.mcstructure" not in namelist:
                raise ValueError(f"BDS ZIP missing structures/economy/bank.mcstructure: {archive_path.name}")
            if "resource_packs/economy_rp/manifest.json" not in namelist:
                raise ValueError(f"BDS ZIP missing resource_packs/economy_rp/manifest.json: {archive_path.name}")
            if "docs/BDS_INSTALL.md" not in namelist:
                raise ValueError(f"BDS ZIP missing docs/BDS_INSTALL.md: {archive_path.name}")
            if "config/default/permissions.json" in namelist:
                raise ValueError(f"BDS ZIP must not include config/default/permissions.json: {archive_path.name}")

        for entry in namelist:
            if entry.endswith("structures/economy/bank.mcstructure"):
                bank_bytes = zf.read(entry)
                if len(bank_bytes) != expected_bank_size:
                    raise ValueError(f"Bank size mismatch in {archive_path.name}:{entry} (expected {expected_bank_size}, got {len(bank_bytes)})")
                actual_sha = compute_sha256(bank_bytes)
                if actual_sha != expected_bank_sha:
                    raise ValueError(f"Bank SHA mismatch in {archive_path.name}:{entry} (expected {expected_bank_sha}, got {actual_sha})")
                validate_mcstructure_data(bank_bytes, base_dir=archive_path.parent.parent)


def build_packages(economy_dir: Path) -> dict:
    bp_dir = economy_dir / "economy_bp"
    rp_dir = economy_dir / "economy_rp"
    dist_dir = economy_dir / "dist"
    dist_dir.mkdir(parents=True, exist_ok=True)

    if not bp_dir.is_dir():
        raise ValueError(f"Missing behavior pack directory: {bp_dir}")
    if not rp_dir.is_dir():
        raise ValueError(f"Missing resource pack directory: {rp_dir}")

    orig_bank_path = bp_dir / "structures" / "bank.mcstructure"
    if not orig_bank_path.is_file():
        raise ValueError(f"Missing source baseline bank structure: {orig_bank_path}")
    orig_data = orig_bank_path.read_bytes()
    if len(orig_data) != EXPECTED_ORIGINAL_BANK_SIZE or compute_sha256(orig_data) != EXPECTED_ORIGINAL_BANK_SHA256:
        raise ValueError("Source baseline bank.mcstructure integrity check failed")

    prov, canonical_bank = load_and_verify_provenance(economy_dir)
    canon_sha = prov["candidate_sha256"]
    canon_size = prov["size"]

    qual_data = load_and_verify_qualification(economy_dir)
    qual_status = str(qual_data["release_status"]).strip().lower()
    is_production_ready = len(qual_data["remaining_checks"]) == 0 and qual_status in ("ready", "ga", "production", "release")

    bp_manifest_path = bp_dir / "manifest.json"
    rp_manifest_path = rp_dir / "manifest.json"
    bp_manifest = json.loads(bp_manifest_path.read_text(encoding="utf-8"))
    rp_manifest = json.loads(rp_manifest_path.read_text(encoding="utf-8"))

    bp_mcpack_path = dist_dir / "economy_bp.mcpack"
    bp_buf = io.BytesIO()
    with zipfile.ZipFile(bp_buf, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        add_dir_to_zip(zf, bp_dir, "", is_bp=True)
        write_zip_entry(zf, "structures/economy/bank.mcstructure", canonical_bank)
    bp_bytes = bp_buf.getvalue()
    bp_mcpack_path.write_bytes(bp_bytes)
    validate_archive_structure(bp_mcpack_path, "bp_mcpack", canon_sha, canon_size)

    rp_mcpack_path = dist_dir / "economy_rp.mcpack"
    rp_buf = io.BytesIO()
    with zipfile.ZipFile(rp_buf, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        add_dir_to_zip(zf, rp_dir, "", is_bp=False)
    rp_bytes = rp_buf.getvalue()
    rp_mcpack_path.write_bytes(rp_bytes)
    validate_archive_structure(rp_mcpack_path, "rp_mcpack")

    mcaddon_path = dist_dir / "Central_Bank_Economy.mcaddon"
    mcaddon_buf = io.BytesIO()
    with zipfile.ZipFile(mcaddon_buf, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        write_zip_entry(zf, "economy_bp.mcpack", bp_bytes)
        write_zip_entry(zf, "economy_rp.mcpack", rp_bytes)
    mcaddon_bytes = mcaddon_buf.getvalue()
    mcaddon_path.write_bytes(mcaddon_bytes)
    validate_archive_structure(mcaddon_path, "mcaddon", canon_sha, canon_size)

    bds_zip_path = dist_dir / "Central_Bank_Economy_BDS.zip"
    with zipfile.ZipFile(bds_zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        add_dir_to_zip(zf, bp_dir, "behavior_packs/economy_bp", is_bp=True)
        write_zip_entry(zf, "behavior_packs/economy_bp/structures/economy/bank.mcstructure", canonical_bank)
        add_dir_to_zip(zf, rp_dir, "resource_packs/economy_rp", is_bp=False)
        install_doc = (
            "# BDS Installation Guide - Central Bank & Player Economy\n\n"
            "## 1. Extract Packs\n"
            "- Copy `behavior_packs/economy_bp` to your BDS `behavior_packs/` directory.\n"
            "- Copy `resource_packs/economy_rp` to your BDS `resource_packs/` directory.\n\n"
            "## 2. World Activation\n"
            "Add the pack UUIDs to your world's `world_behavior_packs.json` and `world_resource_packs.json`.\n\n"
            "## 3. Permissions Configuration (Guide Only)\n"
            "Do NOT overwrite existing server configurations. Ensure your server's\n"
            "`config/default/permissions.json` grants only the required runtime modules:\n"
            "  - `@minecraft/server`\n"
            "  - `@minecraft/server-ui`\n"
            "Do NOT grant elevated admin, gametest, or network modules (`@minecraft/server-admin`,\n"
            "`@minecraft/server-gametest`, `@minecraft/server-net`) unless required by other dedicated systems.\n\n"
            "## 4. Bank Structure Verification\n"
            "The canonical bank structure is loaded via identifier `economy:bank`.\n"
        )
        write_zip_entry(zf, "docs/BDS_INSTALL.md", install_doc.encode("utf-8"))
        qual_path = economy_dir / "generated" / "qualification.json"
        if qual_path.is_file():
            write_zip_entry(zf, "docs/qualification.json", qual_path.read_bytes())
    validate_archive_structure(bds_zip_path, "bds_zip", canon_sha, canon_size)

    archives = [
        mcaddon_path,
        bp_mcpack_path,
        rp_mcpack_path,
        bds_zip_path,
    ]
    archives.sort(key=lambda p: p.name)

    metadata_artifacts = {}
    for art in archives:
        sha = compute_file_sha256(art)
        size = art.stat().st_size
        with zipfile.ZipFile(art, "r") as zf:
            entry_count = len(zf.namelist())
        metadata_artifacts[art.name] = {
            "entry_count": entry_count,
            "sha256": sha,
            "size_bytes": size,
        }

    script_mod = next((m for m in bp_manifest.get("modules", []) if m.get("type") == "script"), {})
    bp_script_uuid = script_mod.get("uuid", "")

    metadata = {
        "addon_name": "Central Bank & Player Economy",
        "artifacts": metadata_artifacts,
        "bank_structure": {
            "dimensions": CANONICAL_DIMENSIONS,
            "geometry_verified": bool(prov.get("geometry_verified", True)),
            "identifier": "economy:bank",
            "intact_prefix_preserved": bool(prov.get("intact_prefix_preserved", True)),
            "native_bds_export": bool(prov.get("native_bds_export", False)),
            "proof_kind": str(prov.get("proof_kind", "reconstructed" if not prov.get("native_bds_export") else "native_bds_export")),
            "runtime_load_verified": bool(prov.get("runtime_load_verified", True)),
            "runtime_path": "structures/economy/bank.mcstructure",
            "sha256": canon_sha,
            "size_bytes": canon_size,
            "source_raw_sha256": prov.get("source_raw_sha256", EXPECTED_ORIGINAL_BANK_SHA256),
        },
        "build_target": "Bedrock Dedicated Server 1.26.52.3",
        "is_production_ready": is_production_ready,
        "qualification": qual_data,
        "script_api": {
            "server": "2.10.0",
            "server_ui": "2.2.0",
        },
        "source_bank_preserved": {
            "path": "economy_bp/structures/bank.mcstructure",
            "sha256": EXPECTED_ORIGINAL_BANK_SHA256,
            "size_bytes": EXPECTED_ORIGINAL_BANK_SIZE,
            "status": "malformed_original_source_preserved_excluded_from_runtime",
        },
        "uuids": {
            "bp_header": bp_manifest.get("header", {}).get("uuid", ""),
            "bp_script_module": bp_script_uuid,
            "rp_header": rp_manifest.get("header", {}).get("uuid", ""),
        },
        "version": "1.0.0",
    }

    meta_path = dist_dir / "build-metadata.json"
    meta_path.write_text(json.dumps(metadata, indent=2, sort_keys=True), encoding="utf-8")

    checksum_items = list(archives) + [meta_path]
    checksum_items.sort(key=lambda p: p.name)
    checksum_lines = []
    for item in checksum_items:
        sha = compute_file_sha256(item)
        checksum_lines.append(f"{sha}  {item.name}\n")
    sha256sums_path = dist_dir / "SHA256SUMS"
    sha256sums_path.write_text("".join(checksum_lines), encoding="utf-8")

    return metadata


def verify_dist_cli(economy_dir: Path) -> None:
    dist_dir = economy_dir / "dist"
    if not dist_dir.is_dir():
        raise ValueError(f"dist directory does not exist at {dist_dir}")
    meta_path = dist_dir / "build-metadata.json"
    if not meta_path.is_file():
        raise ValueError(f"Missing build-metadata.json in {dist_dir}")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    canon_sha = meta.get("bank_structure", {}).get("sha256", EXPECTED_BANK_SHA256)
    canon_size = meta.get("bank_structure", {}).get("size_bytes", EXPECTED_BANK_SIZE)

    sha256sums_path = dist_dir / "SHA256SUMS"
    if not sha256sums_path.is_file():
        raise ValueError(f"Missing SHA256SUMS in {dist_dir}")
    lines = [line.strip() for line in sha256sums_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    expected_files = {
        "Central_Bank_Economy.mcaddon",
        "Central_Bank_Economy_BDS.zip",
        "economy_bp.mcpack",
        "economy_rp.mcpack",
        "build-metadata.json",
    }
    found_files = set()
    for line in lines:
        parts = line.split()
        if len(parts) != 2:
            raise ValueError(f"Invalid SHA256SUMS entry: {line}")
        h, name = parts[0], parts[1]
        if name in found_files:
            raise ValueError(f"Duplicate entry in SHA256SUMS: {name}")
        found_files.add(name)
        target = dist_dir / name
        if not target.is_file():
            raise ValueError(f"File listed in SHA256SUMS not found: {name}")
        actual_h = compute_file_sha256(target)
        if actual_h != h:
            raise ValueError(f"SHA256 checksum mismatch for {name}: expected {h}, got {actual_h}")
    if found_files != expected_files:
        raise ValueError(f"SHA256SUMS files mismatch: expected {expected_files}, got {found_files}")

    validate_archive_structure(dist_dir / "Central_Bank_Economy.mcaddon", "mcaddon", canon_sha, canon_size)
    validate_archive_structure(dist_dir / "economy_bp.mcpack", "bp_mcpack", canon_sha, canon_size)
    validate_archive_structure(dist_dir / "economy_rp.mcpack", "rp_mcpack", canon_sha, canon_size)
    validate_archive_structure(dist_dir / "Central_Bank_Economy_BDS.zip", "bds_zip", canon_sha, canon_size)


def main():
    if "--verify-dist" in sys.argv:
        idx = sys.argv.index("--verify-dist")
        if idx + 1 < len(sys.argv) and not sys.argv[idx + 1].startswith("--"):
            target_dir = Path(sys.argv[idx + 1]).resolve()
        else:
            target_dir = Path(__file__).resolve().parent.parent.parent
        try:
            verify_dist_cli(target_dir)
            print("ALL_ARCHIVES_STRUCTURALLY_VALID")
            sys.exit(0)
        except Exception as e:
            print(f"[verify] ERROR: {e}", file=sys.stderr)
            sys.exit(1)

    economy_dir = Path(__file__).resolve().parent.parent.parent
    if len(sys.argv) > 1 and not sys.argv[1].startswith("--"):
        economy_dir = Path(sys.argv[1]).resolve()

    print(f"[package] Packaging Bedrock Central Bank & Player Economy from {economy_dir}...")
    try:
        metadata = build_packages(economy_dir)
        print("[package] Successfully generated all deliverables in dist/:")
        for name, info in sorted(metadata["artifacts"].items()):
            print(f"  - {name}: {info['size_bytes']} bytes, {info['entry_count']} entries, sha256={info['sha256'][:16]}...")
    except Exception as e:
        print(f"[package] ERROR: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
