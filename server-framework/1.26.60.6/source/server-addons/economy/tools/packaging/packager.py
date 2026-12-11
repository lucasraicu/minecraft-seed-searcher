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

import re
import hashlib
import io
import json
import os
from pathlib import Path
import struct
import sys
import zipfile

# Keep this sibling import usable both by CLI and importlib-based tests.
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from bank_template import validate_bundle, validate_empty_root, json_bytes, sha as template_sha
from auction_qualification import check as verify_auction_qualification
if str(Path(__file__).resolve().parents[1]) not in sys.path:
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from generate_competitive_qualification import check as verify_competitive_qualification,fingerprint as competitive_proof_sha
from generate_bank_setup import check as verify_bank_setup_qualification,proof_sha as bank_setup_proof_sha

UUID_REGEX = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)

EXPECTED_ORIGINAL_BANK_SHA256 = "6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3"
EXPECTED_ORIGINAL_BANK_SIZE = 271242

EXPECTED_RECONSTRUCTED_BANK_SHA256 = "e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe"
EXPECTED_BANK_SHA256 = EXPECTED_RECONSTRUCTED_BANK_SHA256
EXPECTED_BANK_SIZE = 271242
EXPECTED_EMPTY_BANK_SHA256 = "5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84"
EXPECTED_EMPTY_BANK_SIZE = 227074

CANONICAL_DIMENSIONS = [33, 32, 37]
CANONICAL_VOLUME = 33 * 32 * 37  # 39072 blocks

FIXED_ZIP_DATETIME = (1980, 1, 1, 0, 0, 0)
STANDARD_FILE_PERMS = 0o100644 << 16
MAX_UNCOMPRESSED_SIZE = 100 * 1024 * 1024
MAX_COMPRESSION_RATIO = 100

EXCLUDED_NAMES = {".DS_Store", "Thumbs.db", "__pycache__", ".git", "node_modules"}
EXCLUDED_EXTS = {".pyc", ".pem", ".key", ".ts", ".map"}

APPROVED_DISTRIBUTABLE_STRUCTURES = {
    "structures/bank.mcstructure",
    "structures/arena_colosseum.mcstructure",
    "structures/world_map_monument.mcstructure",
    "structures/lottery_final.mcstructure",
    "structures/nether_portal_hub.mcstructure",
}

# The standalone Bounty Board monument was replaced by the gazebo Bounties NPC.
RETIRED_STRUCTURE_NAMES = {"bounty_board_monument.mcstructure"}


def is_approved_distributable_structure(rel_path: str) -> bool:
    norm = rel_path.replace("\\", "/").lstrip("/")
    for bp_prefix in ("behavior_packs/economy_bp/", "behavior_packs/Central_Bank_Economy_BP/"):
        if norm.startswith(bp_prefix):
            norm = norm[len(bp_prefix):]
            break
    # Retired civic assets stay in source/structures for rollback and must never ship again.
    if norm.split("/")[-1] in RETIRED_STRUCTURE_NAMES:
        return False
    if norm in ("structures/economy/bank_empty.mcstructure", "templates/bank-empty.mcstructure"):
        return True
    if norm in APPROVED_DISTRIBUTABLE_STRUCTURES:
        return True
    parts = norm.split("/")
    if len(parts) >= 2 and parts[0] == "structures":
        base = parts[-1]
        if base != "bank.mcstructure" and f"structures/{base}" in APPROVED_DISTRIBUTABLE_STRUCTURES:
            return True
    return False


def validate_structure_nbt(data: bytes, base_dir: Path | None = None) -> None:
    try:
        reader_cls = _load_nbt_reader(base_dir)
        _, root = reader_cls(bytes(data), tolerant=False).parse_root(strict_eof=True)
    except Exception as e:
        raise ValueError(f"Invalid strict NBT: {e}") from e
    if not isinstance(root, dict):
        raise ValueError("Root compound must be a dictionary")
    if "size" not in root or "structure" not in root:
        raise ValueError("Missing required structure components (size, structure)")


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
    try:
        _, root = _load_nbt_reader(base_dir)(bytes(data), tolerant=False).parse_root(strict_eof=True)
    except Exception as error:
        raise ValueError(f"Invalid strict NBT: {error}") from error
    def tag(compound, name, kind):
        entry = compound.get(name) if isinstance(compound, dict) else None
        if not isinstance(entry, tuple) or len(entry) != 2 or entry[0] != kind:
            raise ValueError(f"NBT tag {name} must have type {kind}")
        return entry[1]
    def items(compound, name, element):
        kind, values = tag(compound, name, 9)
        if kind != element or not isinstance(values, list):
            raise ValueError(f"NBT list {name} must contain type {element}")
        return values
    if tag(root, "format_version", 3) != 2: raise ValueError("format_version must equal 2")
    size = items(root, "size", 3)
    if size != CANONICAL_DIMENSIONS: raise ValueError("Incorrect structure dimensions")
    origin = items(root, "structure_world_origin", 3)
    if len(origin) != 3: raise ValueError("structure_world_origin must contain three integers")
    structure = tag(root, "structure", 10)
    default = tag(tag(structure, "palette", 10), "default", 10)
    palette = items(default, "block_palette", 10)
    if not palette: raise ValueError("Empty block_palette")
    for entry in palette: tag(entry, "name", 8)
    layer_type, layers = tag(structure, "block_indices", 9)
    if layer_type not in (9, 11) or len(layers) not in (1, 2):
        raise ValueError("block_indices must contain one or two integer array/list layers")
    for layer in layers:
        if layer_type == 9:
            if not isinstance(layer, tuple) or layer[0] != 3: raise ValueError("Invalid block_indices element type")
            layer = layer[1]
        if len(layer) != CANONICAL_VOLUME: raise ValueError("Invalid block_indices layer length")
        if any(type(index) is not int or index < -1 or index >= len(palette) for index in layer):
            raise ValueError("Block index out of palette bounds")
    entities = items(structure, "entities", 10)
    return {"format_version": 2, "size": size, "structure_world_origin": origin,
            "palette_count": len(palette), "entities_count": len(entities)}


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
    if native_export is not False or prov.get("proof_kind") != "reconstructed":
        raise ValueError("Only the reviewed reconstructed asset is certified; native export provenance is unavailable")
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


def validate_grounded_asset(name, data):
    if name.endswith('.mcstructure'):
        from structure_grounding import SOURCES, grounded
        base=Path(name).stem
        if base in SOURCES and data!=grounded(base):
            raise ValueError(f'Stale or tampered grounded structure alias: {name}')


def write_zip_entry(zf: zipfile.ZipFile, arcname: str, data: bytes) -> None:
    validate_grounded_asset(arcname, data)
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
            if is_bp and posix_rel.endswith(".mcstructure"):
                if not is_approved_distributable_structure(posix_rel):
                    raise ValueError(f"Unexpected distributable structure: {posix_rel}")
                # Generated, validated empty template is injected separately.
                if posix_rel == "structures/bank.mcstructure":
                    continue
                # Both callable namespaces have their own explicit paths. Omit a
                # third flat export only when it contains exactly the same bytes.
                if rel.parent == Path("structures"):
                    namespaced = [p.parent / namespace / p.name for namespace in ("economy", "mystructure")]
                    if all(alias.is_file() for alias in namespaced):
                        data = p.read_bytes()
                        if all(alias.read_bytes() == data for alias in namespaced):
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
    if len(namelist) != len({name.rstrip("/").casefold() for name in namelist}):
        raise ValueError(f"Duplicate entry paths detected in archive {archive_name}")

    total_uncompressed = 0
    for info in infolist:
        name = info.filename
        if name.startswith("/") or name.startswith("\\"):
            raise ValueError(f"Security: leading slash in entry: {name}")
        if len(name) >= 2 and name[1] == ":" and name[0].isalpha():
            raise ValueError(f"Security: Windows drive letter in entry: {name}")
        if any(part in ("", ".") for part in name.rstrip("/").split("/")):
            raise ValueError(f"Security: non-canonical archive path: {name}")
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
        if name.endswith("structures/bank.mcstructure") and not name.endswith("structures/economy/bank_empty.mcstructure"):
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

    expected_bank_sha = canonical_bank_sha or EXPECTED_EMPTY_BANK_SHA256
    expected_bank_size = canonical_bank_size or EXPECTED_EMPTY_BANK_SIZE
    if expected_bank_sha != EXPECTED_EMPTY_BANK_SHA256 or expected_bank_size != EXPECTED_EMPTY_BANK_SIZE:
        raise ValueError("Distribution must bind the reviewed empty template")

    def _validate_manifest_json(content_bytes: bytes, pack_type: str, context_name: str) -> dict:
        try:
            m = json.loads(content_bytes.decode("utf-8"))
        except Exception as e:
            raise ValueError(f"Failed to parse {pack_type} manifest.json in {context_name}: {e}")
        if m.get("format_version") != 2:
            raise ValueError(f"{pack_type} manifest format_version must be 2 in {context_name}")
        header = m.get("header") or {}
        hdr_uuid = header.get("uuid")
        if not hdr_uuid or not UUID_REGEX.match(str(hdr_uuid)):
            raise ValueError(f"{pack_type} manifest has invalid header UUID '{hdr_uuid}' in {context_name}")
        modules = m.get("modules") or []
        if not isinstance(modules, list) or len(modules) == 0:
            raise ValueError(f"{pack_type} manifest must declare modules in {context_name}")
        for mod in modules:
            mod_uuid = mod.get("uuid")
            if not mod_uuid or not UUID_REGEX.match(str(mod_uuid)):
                raise ValueError(f"{pack_type} module has invalid UUID '{mod_uuid}' in {context_name}")
            if mod_uuid.lower() == str(hdr_uuid).lower():
                raise ValueError(f"{pack_type} module UUID duplicates header UUID in {context_name}")
        return m

    def _validate_template(zf, path):
        manifest_path = path.rsplit('/', 1)[0] + '/bank-empty-manifest.json'
        if manifest_path not in zf.namelist(): raise ValueError('Fresh template companion manifest missing')
        bank_bytes = zf.read(path)
        manifest = json.loads(zf.read(manifest_path))
        if manifest.get('structure') != {'identifier':'economy:bank_empty','file':'bank-empty.mcstructure',
                                         'sha256':compute_sha256(bank_bytes),'sizeBytes':len(bank_bytes)}:
            raise ValueError('Fresh template manifest structure binding mismatch')
        if manifest.get('layoutSha256') != template_sha(json_bytes(manifest.get('layout'))):
            raise ValueError('Fresh template layout digest mismatch')
        if manifest.get('binding',{}).get('bankId') != 'allocate-fresh-at-runtime' or manifest.get('sourceStructureSha256') != EXPECTED_BANK_SHA256:
            raise ValueError('Fresh template identity binding mismatch')
        _, root = _load_nbt_reader(archive_path.parent.parent)(bank_bytes,tolerant=False).parse_root(strict_eof=True)
        validate_empty_root(root)

    with zipfile.ZipFile(archive_path, "r") as zf:
        namelist = validate_zip_safety(zf, archive_path.name)

        if archive_type == "mcaddon":
            if set(namelist) != {"economy_bp.mcpack", "economy_rp.mcpack"}:
                raise ValueError("mcaddon must contain exactly economy_bp.mcpack and economy_rp.mcpack")
            mcpack_entries = [name for name in namelist if name.endswith(".mcpack")]
            if len(mcpack_entries) != 2:
                raise ValueError(f"mcaddon must contain exactly 2 nested .mcpacks, found {len(mcpack_entries)}: {mcpack_entries}")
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
                if "structures/economy/bank_empty.mcstructure" not in bp_names:
                    raise ValueError(f"Nested BP missing structures/economy/bank_empty.mcstructure in {archive_path.name}")

                for n in bp_names:
                    if n.endswith('.mcstructure'):
                        validate_grounded_asset(n, bp_zf.read(n))
                        if n == 'structures/economy/bank_empty.mcstructure':
                            continue
                        if not is_approved_distributable_structure(n) or n.endswith('structures/bank.mcstructure'):
                            raise ValueError(f'Unvalidated structure in nested distribution: {n}')
                        validate_structure_nbt(bp_zf.read(n), base_dir=archive_path.parent.parent)
                bp_m = _validate_manifest_json(bp_zf.read("manifest.json"), "BP", bp_entry)
                script_mod = next((m for m in bp_m.get("modules", []) if m.get("type") == "script"), None)
                if not script_mod:
                    raise ValueError(f"Nested BP missing script module in {archive_path.name}")
                if script_mod.get("entry") != "scripts/main.js":
                    raise ValueError(f"Nested BP script module entry must be 'scripts/main.js' in {archive_path.name}")

                bp_deps = bp_m.get("dependencies", [])
                srv_dep = next((d for d in bp_deps if d.get("module_name") == "@minecraft/server"), None)
                if not srv_dep or srv_dep.get("version") != "2.12.0-beta":
                    raise ValueError("Nested BP must pin @minecraft/server version 2.12.0-beta")
                ui_dep = next((d for d in bp_deps if d.get("module_name") == "@minecraft/server-ui"), None)
                if not ui_dep or ui_dep.get("version") != "2.4.0-beta":
                    raise ValueError("Nested BP must pin @minecraft/server-ui version 2.4.0-beta")

                bank_bytes = bp_zf.read("structures/economy/bank_empty.mcstructure")
                if len(bank_bytes) != expected_bank_size:
                    raise ValueError(f"Nested BP bank size mismatch in {archive_path.name}: expected {expected_bank_size}, got {len(bank_bytes)}")
                if compute_sha256(bank_bytes) != expected_bank_sha:
                    raise ValueError(f"Nested BP bank SHA mismatch in {archive_path.name}: expected {expected_bank_sha}")
                validate_mcstructure_data(bank_bytes, base_dir=archive_path.parent.parent)
                _validate_template(bp_zf, "structures/economy/bank_empty.mcstructure")

            rp_bytes = zf.read(rp_entry)
            with zipfile.ZipFile(io.BytesIO(rp_bytes), "r") as rp_zf:
                rp_names = validate_zip_safety(rp_zf, f"{archive_path.name}->{rp_entry}")
                if "manifest.json" not in rp_names:
                    raise ValueError(f"Nested RP missing manifest.json in {archive_path.name}")
                if "textures/items/bank_card.png" not in rp_names:
                    raise ValueError(f"Nested RP missing bank_card.png in {archive_path.name}")
                if "textures/item_texture.json" not in rp_names:
                    raise ValueError(f"Nested RP missing textures/item_texture.json in {archive_path.name}")
                rp_m = _validate_manifest_json(rp_zf.read("manifest.json"), "RP", rp_entry)

            bp_uuid = bp_m["header"]["uuid"].lower()
            rp_uuid = rp_m["header"]["uuid"].lower()
            if bp_uuid == rp_uuid:
                raise ValueError("BP and RP header UUIDs must be distinct in mcaddon")
            all_uuids = [bp_uuid, rp_uuid]
            for m in bp_m.get("modules", []) + rp_m.get("modules", []):
                all_uuids.append(m["uuid"].lower())
            if len(all_uuids) != len(set(all_uuids)):
                raise ValueError("Duplicate UUID detected across manifests and modules in mcaddon")

            bp_to_rp = next((d for d in bp_m.get("dependencies", []) if str(d.get("uuid")).lower() == rp_uuid), None)
            if not bp_to_rp:
                raise ValueError(f"BP manifest does not declare dependency on RP UUID {rp_uuid}")
            rp_ver = rp_m["header"].get("version")
            if bp_to_rp.get("version") != rp_ver:
                raise ValueError(f"BP dependency version {bp_to_rp.get('version')} does not match RP version {rp_ver}")

        elif archive_type == "bp_mcpack":
            if "manifest.json" not in namelist:
                raise ValueError(f"BP mcpack missing root manifest.json: {archive_path.name}")
            if "scripts/main.js" not in namelist:
                raise ValueError(f"BP mcpack missing scripts/main.js: {archive_path.name}")
            if "structures/economy/bank_empty.mcstructure" not in namelist:
                raise ValueError(f"BP mcpack missing structures/economy/bank_empty.mcstructure: {archive_path.name}")
            bp_m = _validate_manifest_json(zf.read("manifest.json"), "BP", archive_path.name)
            script_mod = next((m for m in bp_m.get("modules", []) if m.get("type") == "script"), None)
            if not script_mod or script_mod.get("entry") != "scripts/main.js":
                raise ValueError("BP mcpack missing valid script module entry 'scripts/main.js'")
            bp_deps = bp_m.get("dependencies", [])
            srv_dep = next((d for d in bp_deps if d.get("module_name") == "@minecraft/server"), None)
            if not srv_dep or srv_dep.get("version") != "2.12.0-beta":
                raise ValueError("BP mcpack must pin @minecraft/server version 2.12.0-beta")

        elif archive_type == "rp_mcpack":
            if "manifest.json" not in namelist:
                raise ValueError(f"RP mcpack missing root manifest.json: {archive_path.name}")
            if "textures/item_texture.json" not in namelist:
                raise ValueError(f"RP mcpack missing textures/item_texture.json: {archive_path.name}")
            if "textures/items/bank_card.png" not in namelist:
                raise ValueError(f"RP mcpack missing textures/items/bank_card.png: {archive_path.name}")
            _validate_manifest_json(zf.read("manifest.json"), "RP", archive_path.name)

        elif archive_type == "bds_zip":
            bp_prefix = "behavior_packs/Central_Bank_Economy_BP" if "behavior_packs/Central_Bank_Economy_BP/manifest.json" in namelist else "behavior_packs/economy_bp"
            rp_prefix = "resource_packs/Central_Bank_Economy_RP" if "resource_packs/Central_Bank_Economy_RP/manifest.json" in namelist else "resource_packs/economy_rp"
            if f"{bp_prefix}/manifest.json" not in namelist:
                raise ValueError(f"BDS ZIP missing BP manifest.json: {archive_path.name}")
            if f"{bp_prefix}/structures/economy/bank_empty.mcstructure" not in namelist:
                raise ValueError(f"BDS ZIP missing BP bank.mcstructure: {archive_path.name}")
            if f"{bp_prefix}/scripts/main.js" not in namelist:
                raise ValueError(f"BDS ZIP missing BP scripts/main.js: {archive_path.name}")
            if f"{rp_prefix}/manifest.json" not in namelist:
                raise ValueError(f"BDS ZIP missing RP manifest.json: {archive_path.name}")
            if f"{rp_prefix}/textures/item_texture.json" not in namelist:
                raise ValueError(f"BDS ZIP missing RP textures/item_texture.json: {archive_path.name}")
            if "docs/BDS_INSTALL.md" not in namelist:
                raise ValueError(f"BDS ZIP missing docs/BDS_INSTALL.md: {archive_path.name}")
            if any("config/default/permissions.json" in n for n in namelist):
                raise ValueError(f"BDS ZIP must not include config/default/permissions.json: {archive_path.name}")
            bp_m = _validate_manifest_json(zf.read(f"{bp_prefix}/manifest.json"), "BP", archive_path.name)
            rp_m = _validate_manifest_json(zf.read(f"{rp_prefix}/manifest.json"), "RP", archive_path.name)
            if bp_m["header"]["uuid"].lower() == rp_m["header"]["uuid"].lower():
                raise ValueError("BDS ZIP BP and RP header UUIDs must be distinct")
            for exported,runtime in [('templates/bank-empty.mcstructure',f'{bp_prefix}/structures/economy/bank_empty.mcstructure'),
                                     ('templates/bank-empty-manifest.json',f'{bp_prefix}/structures/economy/bank-empty-manifest.json')]:
                if exported not in namelist or zf.read(exported)!=zf.read(runtime):
                    raise ValueError('Exported fresh template differs from runtime template')

        for entry in namelist:
            if entry.endswith('.mcstructure'): validate_grounded_asset(entry, zf.read(entry))
            if entry.endswith("structures/economy/bank_empty.mcstructure"):
                bank_bytes = zf.read(entry)
                if len(bank_bytes) != expected_bank_size:
                    raise ValueError(f"Bank size mismatch in {archive_path.name}:{entry} (expected {expected_bank_size}, got {len(bank_bytes)})")
                actual_sha = compute_sha256(bank_bytes)
                if actual_sha != expected_bank_sha:
                    raise ValueError(f"Bank SHA mismatch in {archive_path.name}:{entry} (expected {expected_bank_sha}, got {actual_sha})")
                validate_mcstructure_data(bank_bytes, base_dir=archive_path.parent.parent)
                _validate_template(zf, entry)
            elif entry.endswith(".mcstructure"):
                if entry == "templates/bank-empty.mcstructure":
                    continue
                if not is_approved_distributable_structure(entry) or entry.endswith("structures/bank.mcstructure"):
                    raise ValueError(f"Unvalidated structure in distribution: {entry}")
                validate_structure_nbt(zf.read(entry), base_dir=archive_path.parent.parent)


def build_packages(economy_dir: Path) -> dict:
    competitive_capabilities=verify_competitive_qualification(economy_dir)
    bank_setup_capabilities=verify_bank_setup_qualification(economy_dir)
    auction_capability_sha = verify_auction_qualification(economy_dir)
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
    from structure_grounding import verify as verify_grounded
    verify_grounded()
    fresh_bank, template_manifest = validate_bundle(economy_dir)
    canon_sha = compute_sha256(fresh_bank)
    canon_size = len(fresh_bank)
    if canon_sha != EXPECTED_EMPTY_BANK_SHA256 or canon_size != EXPECTED_EMPTY_BANK_SIZE:
        raise ValueError("Unreviewed empty template hash or size")

    script_text = (bp_dir / 'scripts/main.js').read_text()
    if auction_capability_sha not in script_text:
        raise ValueError('Compiled runtime lacks current native auction capability; rebuild before packaging')
    if competitive_proof_sha(competitive_capabilities) not in script_text:
        raise ValueError('Compiled runtime lacks current competitive capability gates; rebuild before packaging')
    if bank_setup_proof_sha(bank_setup_capabilities) not in script_text:
        raise ValueError('Compiled runtime lacks current native bank setup gate; rebuild before packaging')
    if canon_sha not in script_text or 'economy:bank_empty' not in script_text:
        raise ValueError('Compiled runtime does not contain current fresh template binding; rebuild before packaging')
    qual_data = load_and_verify_qualification(economy_dir)
    qual_status = str(qual_data["release_status"]).strip().lower()
    is_production_ready = len(qual_data["remaining_checks"]) == 0 and qual_status in ("ready", "ga", "production", "release") and template_manifest["sanitization"]["runtimeLoadVerified"] and bank_setup_capabilities['qualified'] and all(feature["qualified"] for feature in competitive_capabilities["features"].values())

    bp_manifest_path = bp_dir / "manifest.json"
    rp_manifest_path = rp_dir / "manifest.json"
    bp_manifest = json.loads(bp_manifest_path.read_text(encoding="utf-8"))
    rp_manifest = json.loads(rp_manifest_path.read_text(encoding="utf-8"))

    bp_mcpack_path = dist_dir / "economy_bp.mcpack"
    bp_buf = io.BytesIO()
    with zipfile.ZipFile(bp_buf, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        add_dir_to_zip(zf, bp_dir, "", is_bp=True)
        write_zip_entry(zf, "structures/economy/bank_empty.mcstructure", fresh_bank)
        write_zip_entry(zf, "structures/economy/bank-empty-manifest.json", json_bytes(template_manifest))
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
        write_zip_entry(zf, "behavior_packs/economy_bp/structures/economy/bank_empty.mcstructure", fresh_bank)
        write_zip_entry(zf, "behavior_packs/economy_bp/structures/economy/bank-empty-manifest.json", json_bytes(template_manifest))
        write_zip_entry(zf, "templates/bank-empty.mcstructure", fresh_bank)
        write_zip_entry(zf, "templates/bank-empty-manifest.json", json_bytes(template_manifest))
        add_dir_to_zip(zf, rp_dir, "resource_packs/economy_rp", is_bp=False)
        install_doc = (
            "# BDS Installation Guide - Central Bank & Player Economy\n\n"
            "## 1. Extract Packs\n"
            "- Copy `behavior_packs/economy_bp` to your BDS `behavior_packs/` directory.\n"
            "- Copy `resource_packs/economy_rp` to your BDS `resource_packs/` directory.\n\n"
            "## 2. World Activation\n"
            "Add the pack UUIDs to your world's `world_behavior_packs.json` and `world_resource_packs.json`.\n\n"
            "## 3. Permissions Configuration (Guide Only)\n"
            "The map surveyor uses the GameTest module on Bedrock Dedicated Server.\n"
            "Configure the Economy script module in "
            "`config/0b5d4c36-7f8a-4e9d-1c23-4a5b6c7d8e9f/permissions.json`.\n"
            "Its `allowed_modules` list needs `@minecraft/server`, `@minecraft/server-ui` "
            "and `@minecraft/server-gametest`. Preserve existing settings when updating this file.\n\n"
            "## 4. Bank Structure Verification\n"
            "The empty bank template is loaded via identifier `economy:bank_empty`.\n"
        )
        write_zip_entry(zf, "docs/BDS_INSTALL.md", install_doc.encode("utf-8"))
        for doc in sorted((economy_dir / "docs").glob("*.md")):
            write_zip_entry(zf, "docs/" + doc.name, doc.read_bytes())
        for source, destination in [
            ("config/compatibility-lock.json", "docs/compatibility-lock.json"),
            ("generated/bank-provenance.json", "docs/bank-provenance.json"),
            ("generated/auction-native-qualification.json", "docs/auction-native-qualification.json"),
            ("generated/competitive-native-qualification.json", "docs/competitive-native-qualification.json"),
            ("config/bank-layout.json", "docs/bank-layout.json"),
        ]:
            write_zip_entry(zf, destination, (economy_dir / source).read_bytes())
        for kind, manifest in [("behavior", bp_manifest), ("resource", rp_manifest)]:
            example = [{"pack_id": manifest["header"]["uuid"], "version": manifest["header"]["version"]}]
            write_zip_entry(zf, f"examples/world_{kind}_packs.additions.json", json.dumps(example, indent=2).encode())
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

    source_hashes = {}
    for section in ("src", "tools", "config"):
        for path in sorted((economy_dir / section).rglob("*")):
            if path.is_file() and "__pycache__" not in path.parts and path.suffix in (".ts", ".mjs", ".py", ".json"):
                source_hashes[path.relative_to(economy_dir).as_posix()] = compute_file_sha256(path)
    for name in ("package.json", "package-lock.json", "tsconfig.json"):
        source_hashes[name] = compute_file_sha256(economy_dir / name)
    metadata = {
        "source_hashes": source_hashes,
        "addon_name": "Central Bank & Player Economy",
        "artifacts": metadata_artifacts,
        "bank_structure": {
            "dimensions": CANONICAL_DIMENSIONS,
            "geometry_verified": bool(prov.get("geometry_verified", True)),
            "identifier": "economy:bank_empty",
            "intact_prefix_preserved": False,
            "native_bds_export": bool(prov.get("native_bds_export", False)),
            "proof_kind": "deterministically_sanitized_empty_template",
            "runtime_load_verified": False,
            "source_normalized_sha256": EXPECTED_BANK_SHA256,
            "empty_template_manifest": template_manifest["structure"],
            "runtime_path": "structures/economy/bank_empty.mcstructure",
            "sha256": canon_sha,
            "size_bytes": canon_size,
            "source_raw_sha256": prov.get("source_raw_sha256", EXPECTED_ORIGINAL_BANK_SHA256),
        },
        "build_target":f"Bedrock Dedicated Server {competitive_capabilities['engine']}",
        "competitive_native_proof_sha256":competitive_proof_sha(competitive_capabilities),
        "bank_setup_native_proof_sha256":bank_setup_proof_sha(bank_setup_capabilities),
        "bank_setup_native":bank_setup_capabilities,
        "is_production_ready": is_production_ready,
        "auction_native_qualification_sha256": auction_capability_sha,
        "competitive_native_features":{name:value["qualified"] for name,value in competitive_capabilities["features"].items()},
        "qualification": qual_data,
        "script_api": {
            "server": "2.12.0-beta",
            "server_ui": "2.4.0-beta",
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
        if name not in expected_files or not re.fullmatch(r"[0-9a-f]{64}", h):
            raise ValueError("Invalid SHA256SUMS filename or digest")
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
    with zipfile.ZipFile(dist_dir / "Central_Bank_Economy.mcaddon") as addon, zipfile.ZipFile(dist_dir / "Central_Bank_Economy_BDS.zip") as bds:
        for kind, prefix in [("bp", "behavior_packs/economy_bp"), ("rp", "resource_packs/economy_rp")]:
            pack_file = dist_dir / f"economy_{kind}.mcpack"
            if addon.read(pack_file.name) != pack_file.read_bytes():
                raise ValueError("Nested mcaddon differs from standalone pack")
            with zipfile.ZipFile(pack_file) as flat:
                for entry in flat.namelist():
                    if bds.read(f"{prefix}/{entry}") != flat.read(entry):
                        raise ValueError(f"BDS pack content differs from standalone pack: {entry}")


def main():
    if "--validate-source" in sys.argv:
        target = Path(sys.argv[sys.argv.index("--validate-source") + 1]).resolve()
        load_and_verify_provenance(target)
        load_and_verify_qualification(target)
        validate_bundle(target)
        print("SOURCE_QUALIFIED")
        return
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
