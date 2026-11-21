#!/usr/bin/env python3
"""Central Bank & Player Economy Addon Packager (Python stdlib).

Creates deterministic release deliverables:
- dist/Central_Bank_Economy.mcaddon
- dist/economy_bp.mcpack
- dist/economy_rp.mcpack
- dist/Central_Bank_Economy_BDS.zip
- dist/build-metadata.json
- dist/SHA256SUMS
"""

import hashlib
import json
import os
from pathlib import Path
import struct
import sys
import zipfile

EXPECTED_ORIGINAL_BANK_SHA256 = "6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3"
EXPECTED_ORIGINAL_BANK_SIZE = 271242
EXPECTED_BANK_SHA256 = EXPECTED_ORIGINAL_BANK_SHA256
EXPECTED_BANK_SIZE = EXPECTED_ORIGINAL_BANK_SIZE

CANONICAL_DIMENSIONS = [33, 32, 37]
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


class NBTReader:
    def __init__(self, data: bytes):
        self.data = data
        self.offset = 0

    def read_byte(self) -> int:
        val = struct.unpack_from("<b", self.data, self.offset)[0]
        self.offset += 1
        return val

    def read_ushort(self) -> int:
        val = struct.unpack_from("<H", self.data, self.offset)[0]
        self.offset += 2
        return val

    def read_int(self) -> int:
        val = struct.unpack_from("<i", self.data, self.offset)[0]
        self.offset += 4
        return val

    def read_string(self) -> str:
        length = self.read_ushort()
        s = self.data[self.offset : self.offset + length].decode("utf-8", errors="replace")
        self.offset += length
        return s

    def read_payload(self, tag_type: int):
        if tag_type == 1:
            return self.read_byte()
        elif tag_type == 2:
            val = struct.unpack_from("<h", self.data, self.offset)[0]
            self.offset += 2
            return val
        elif tag_type == 3:
            return self.read_int()
        elif tag_type == 4:
            val = struct.unpack_from("<q", self.data, self.offset)[0]
            self.offset += 8
            return val
        elif tag_type == 5:
            val = struct.unpack_from("<f", self.data, self.offset)[0]
            self.offset += 4
            return val
        elif tag_type == 6:
            val = struct.unpack_from("<d", self.data, self.offset)[0]
            self.offset += 8
            return val
        elif tag_type == 7:
            length = self.read_int()
            val = self.data[self.offset : self.offset + length]
            self.offset += length
            return val
        elif tag_type == 8:
            return self.read_string()
        elif tag_type == 9:
            elem_type = self.read_byte()
            length = self.read_int()
            if length < 0:
                raise ValueError(f"Negative list length: {length}")
            if elem_type == 3:
                val = list(struct.unpack_from(f"<{length}i", self.data, self.offset))
                self.offset += length * 4
                return val
            return [self.read_payload(elem_type) for _ in range(length)]
        elif tag_type == 10:
            compound = {}
            while True:
                sub_type = self.read_byte()
                if sub_type == 0:
                    break
                sub_name = self.read_string()
                compound[sub_name] = self.read_payload(sub_type)
            return compound
        elif tag_type == 11:
            length = self.read_int()
            val = list(struct.unpack_from(f"<{length}i", self.data, self.offset))
            self.offset += length * 4
            return val
        elif tag_type == 12:
            length = self.read_int()
            val = list(struct.unpack_from(f"<{length}q", self.data, self.offset))
            self.offset += length * 8
            return val
        else:
            raise ValueError(f"Unsupported NBT tag type: {tag_type}")


def parse_nbt(data: bytes) -> dict:
    reader = NBTReader(data)
    root_type = reader.read_byte()
    if root_type != 10:
        raise ValueError(f"Root tag must be TAG_Compound (10), got {root_type}")
    _ = reader.read_string()
    return reader.read_payload(10)


def validate_mcstructure_data(data: bytes) -> dict:
    nbt = parse_nbt(data)
    if nbt.get("format_version") != 2:
        raise ValueError(f"MCStructure format_version must be 2, got {nbt.get('format_version')}")
    size = nbt.get("size")
    if not isinstance(size, list) or len(size) != 3:
        raise ValueError(f"MCStructure size must be a list of 3 ints, got {size}")
    if size != CANONICAL_DIMENSIONS:
        raise ValueError(f"MCStructure dimensions mismatch: expected {CANONICAL_DIMENSIONS}, got {size}")
    origin = nbt.get("structure_world_origin")
    if not isinstance(origin, list) or len(origin) != 3:
        raise ValueError(f"MCStructure structure_world_origin must be a list of 3 ints, got {origin}")
    structure = nbt.get("structure")
    if not isinstance(structure, dict):
        raise ValueError(f"MCStructure missing 'structure' compound, got {type(structure)}")
    palette = structure.get("palette", {}).get("default", {}).get("block_palette", [])
    if not isinstance(palette, list) or len(palette) == 0:
        raise ValueError("MCStructure missing or empty block_palette")
    block_indices = structure.get("block_indices")
    if not isinstance(block_indices, list) or len(block_indices) == 0:
        raise ValueError("MCStructure missing or invalid block_indices")
    palette_size = len(palette)
    vol = size[0] * size[1] * size[2]
    for layer_idx, layer in enumerate(block_indices):
        if not isinstance(layer, list):
            raise ValueError(f"Block indices layer {layer_idx} is not a list")
        if len(layer) != vol:
            raise ValueError(f"Block indices layer {layer_idx} length {len(layer)} != volume {vol}")
        for idx in layer:
            if idx != -1 and not (0 <= idx < palette_size):
                raise ValueError(f"Block index {idx} out of palette bounds [0, {palette_size - 1}]")
    return {
        "format_version": nbt["format_version"],
        "size": size,
        "structure_world_origin": origin,
        "palette_count": palette_size,
        "entities_count": len(structure.get("entities", [])),
    }


def load_and_verify_provenance(economy_dir: Path) -> tuple[dict, bytes]:
    prov_path = economy_dir / "generated" / "bank-provenance.json"
    if not prov_path.is_file():
        raise ValueError(f"Missing canonical bank provenance file: {prov_path}")
    try:
        prov = json.loads(prov_path.read_text(encoding="utf-8"))
    except Exception as e:
        raise ValueError(f"Failed to parse bank provenance JSON: {e}")
    for req in ["candidate_sha256", "size", "dimensions", "native_bds_export", "source_world_sha256", "runtime_load_verified"]:
        if req not in prov:
            raise ValueError(f"bank-provenance.json missing required field '{req}'")
    if prov["native_bds_export"] is not True:
        raise ValueError("bank-provenance.json native_bds_export must be true")
    if prov["runtime_load_verified"] is not True:
        raise ValueError("bank-provenance.json runtime_load_verified must be true")
    if prov["dimensions"] != CANONICAL_DIMENSIONS:
        raise ValueError(f"bank-provenance.json dimensions expected {CANONICAL_DIMENSIONS}, got {prov['dimensions']}")
    bank_path = economy_dir / "generated" / "bank.mcstructure"
    if not bank_path.is_file():
        raise ValueError(f"Missing canonical bank structure file: {bank_path}")
    bank_bytes = bank_path.read_bytes()
    if len(bank_bytes) != prov["size"]:
        raise ValueError(f"Canonical bank size mismatch: provenance {prov['size']} != actual {len(bank_bytes)}")
    actual_sha = compute_sha256(bank_bytes)
    if actual_sha != prov["candidate_sha256"]:
        raise ValueError(f"Canonical bank SHA256 mismatch: provenance {prov['candidate_sha256']} != actual {actual_sha}")
    validate_mcstructure_data(bank_bytes)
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


def validate_archive_structure(
    archive_path: Path,
    archive_type: str,
    canonical_bank_sha: str | None = None,
    canonical_bank_size: int | None = None,
) -> None:
    if not archive_path.is_file():
        raise ValueError(f"Archive file does not exist: {archive_path}")
    with zipfile.ZipFile(archive_path, "r") as zf:
        corrupted = zf.testzip()
        if corrupted:
            raise ValueError(f"Archive {archive_path.name} CRC-32 check failed on entry: {corrupted}")
        infolist = zf.infolist()
        if not infolist:
            raise ValueError(f"Archive {archive_path.name} is empty")
        namelist = [info.filename for info in infolist]
        if len(namelist) != len(set(namelist)):
            raise ValueError(f"Duplicate entry paths detected in archive {archive_path.name}")
        total_uncompressed = 0
        for info in infolist:
            name = info.filename
            if name.startswith("/") or name.startswith("\\"):
                raise ValueError(f"Security: leading slash in entry: {name}")
            parts = Path(name).parts
            if ".." in parts:
                raise ValueError(f"Security: directory traversal '..' in entry: {name}")
            if (info.external_attr >> 16) & 0o170000 == 0o120000:
                raise ValueError(f"Security: symlink entry not permitted: {name}")
            if info.flag_bits & 0x1:
                raise ValueError(f"Security: encrypted entry not permitted: {name}")
            total_uncompressed += info.file_size
            if info.file_size > 1024 and info.file_size / max(info.compress_size, 1) > MAX_COMPRESSION_RATIO:
                raise ValueError(f"Security: suspicious compression ratio in {name}")
        if total_uncompressed > MAX_UNCOMPRESSED_SIZE:
            raise ValueError(f"Security: uncompressed size exceeds limit in {archive_path.name}")
        for name in namelist:
            if name.endswith("structures/bank.mcstructure"):
                raise ValueError(
                    f"Malformed original bank structure found in archive {archive_path.name}:{name}; "
                    "original baseline bank must never be distributed!"
                )
        if archive_type == "mcaddon":
            if "Central_Bank_Economy_BP/manifest.json" not in namelist:
                raise ValueError(f"mcaddon missing Central_Bank_Economy_BP/manifest.json in {archive_path.name}")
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
            if "config/default/permissions.json" not in namelist:
                raise ValueError(f"BDS ZIP missing config/default/permissions.json: {archive_path.name}")
            if "docs/qualification.json" not in namelist:
                raise ValueError(f"BDS ZIP missing docs/qualification.json: {archive_path.name}")
        for entry in namelist:
            if entry.endswith("structures/economy/bank.mcstructure"):
                bank_bytes = zf.read(entry)
                if canonical_bank_size is not None and len(bank_bytes) != canonical_bank_size:
                    raise ValueError(f"Bank size mismatch in {archive_path.name}:{entry}")
                if canonical_bank_sha is not None and compute_sha256(bank_bytes) != canonical_bank_sha:
                    raise ValueError(f"Bank SHA mismatch in {archive_path.name}:{entry}")
                validate_mcstructure_data(bank_bytes)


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
    is_production_ready = len(qual_data["remaining_checks"]) == 0 and qual_data["release_status"].upper() in ("GA", "PRODUCTION", "RELEASE")
    mcaddon_path = dist_dir / "Central_Bank_Economy.mcaddon"
    with zipfile.ZipFile(mcaddon_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        add_dir_to_zip(zf, bp_dir, "Central_Bank_Economy_BP", is_bp=True)
        write_zip_entry(zf, "Central_Bank_Economy_BP/structures/economy/bank.mcstructure", canonical_bank)
        add_dir_to_zip(zf, rp_dir, "Central_Bank_Economy_RP", is_bp=False)
    validate_archive_structure(mcaddon_path, "mcaddon", canon_sha, canon_size)
    bp_mcpack_path = dist_dir / "economy_bp.mcpack"
    with zipfile.ZipFile(bp_mcpack_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        add_dir_to_zip(zf, bp_dir, "", is_bp=True)
        write_zip_entry(zf, "structures/economy/bank.mcstructure", canonical_bank)
    validate_archive_structure(bp_mcpack_path, "bp_mcpack", canon_sha, canon_size)
    rp_mcpack_path = dist_dir / "economy_rp.mcpack"
    with zipfile.ZipFile(rp_mcpack_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        add_dir_to_zip(zf, rp_dir, "", is_bp=False)
    validate_archive_structure(rp_mcpack_path, "rp_mcpack")
    bds_zip_path = dist_dir / "Central_Bank_Economy_BDS.zip"
    with zipfile.ZipFile(bds_zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        add_dir_to_zip(zf, bp_dir, "behavior_packs/economy_bp", is_bp=True)
        write_zip_entry(zf, "behavior_packs/economy_bp/structures/economy/bank.mcstructure", canonical_bank)
        add_dir_to_zip(zf, rp_dir, "resource_packs/economy_rp", is_bp=False)
        perms_json = json.dumps({"allowed_modules": ["@minecraft/server", "@minecraft/server-ui", "@minecraft/server-admin", "@minecraft/server-gametest", "@minecraft/server-net"]}, indent=2)
        write_zip_entry(zf, "config/default/permissions.json", perms_json.encode("utf-8"))
        install_doc = "# BDS Installation Guide - Central Bank & Player Economy\n\n1. Extract `behavior_packs/economy_bp` to your BDS `behavior_packs/` folder.\n2. Extract `resource_packs/economy_rp` to your BDS `resource_packs/` folder.\n3. Add pack UUIDs to `world_behavior_packs.json` and `world_resource_packs.json`.\n4. Add `@minecraft/server` and `@minecraft/server-ui` to `config/default/permissions.json`.\n5. Launch server. Bank structure loads via identifier `economy:bank`.\n"
        write_zip_entry(zf, "docs/BDS_INSTALL.md", install_doc.encode("utf-8"))
        qual_path = economy_dir / "generated" / "qualification.json"
        write_zip_entry(zf, "docs/qualification.json", qual_path.read_bytes())
    validate_archive_structure(bds_zip_path, "bds_zip", canon_sha, canon_size)
    bp_manifest = json.loads((bp_dir / "manifest.json").read_text(encoding="utf-8"))
    rp_manifest = json.loads((rp_dir / "manifest.json").read_text(encoding="utf-8"))
    archives = [mcaddon_path, bp_mcpack_path, rp_mcpack_path, bds_zip_path]
    metadata_artifacts = {}
    for art in archives:
        sha = compute_file_sha256(art)
        size = art.stat().st_size
        with zipfile.ZipFile(art, "r") as zf:
            entry_count = len(zf.namelist())
        metadata_artifacts[art.name] = {"sha256": sha, "size_bytes": size, "entry_count": entry_count}
    metadata = {
        "addon_name": "Central Bank & Player Economy",
        "version": "1.0.0",
        "build_target": "Bedrock Dedicated Server 1.26.52.3",
        "script_api": {"server": "2.10.0", "server_ui": "2.2.0"},
        "uuids": {
            "bp_header": bp_manifest["header"]["uuid"],
            "bp_script_module": next(m["uuid"] for m in bp_manifest["modules"] if m["type"] == "script"),
            "rp_header": rp_manifest["header"]["uuid"],
        },
        "bank_structure": {
            "identifier": "economy:bank",
            "runtime_path": "structures/economy/bank.mcstructure",
            "size_bytes": canon_size,
            "sha256": canon_sha,
            "dimensions": CANONICAL_DIMENSIONS,
            "native_bds_export": True,
        },
        "source_bank_preserved": {
            "path": "economy_bp/structures/bank.mcstructure",
            "size_bytes": EXPECTED_ORIGINAL_BANK_SIZE,
            "sha256": EXPECTED_ORIGINAL_BANK_SHA256,
            "status": "malformed_original_source_preserved_excluded_from_runtime",
        },
        "qualification": qual_data,
        "is_production_ready": is_production_ready,
        "artifacts": metadata_artifacts,
    }
    meta_path = dist_dir / "build-metadata.json"
    meta_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    checksum_lines = []
    for item in archives + [meta_path]:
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
    canon_sha = meta.get("bank_structure", {}).get("sha256")
    canon_size = meta.get("bank_structure", {}).get("size_bytes")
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
        for name, info in metadata["artifacts"].items():
            print(f"  - {name}: {info['size_bytes']} bytes, {info['entry_count']} entries, sha256={info['sha256'][:16]}...")
    except Exception as e:
        print(f"[package] ERROR: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
