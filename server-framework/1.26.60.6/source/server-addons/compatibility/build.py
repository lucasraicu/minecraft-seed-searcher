#!/usr/bin/env python3
"""
Reproducible Compatibility Overlay Builder for Minecraft Bedrock Addon Archives.

Applies audited vendor script/manifest compatibility overlays onto original user archives
locked by compatibility-lock.json without modifying original archives.

Produces deterministic ZIP outputs with sorted entry ordering, fixed timestamps,
verified source hashes, and a comprehensive delta provenance manifest.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import stat
import sys
import zipfile
import tempfile
from typing import Any, Dict, List, Optional, Set, Tuple

FIXED_ZIP_DATETIME = (2026, 1, 1, 0, 0, 0)
DEFAULT_LOCK_FILE = "server-addons/economy/config/compatibility-lock.json"
DEFAULT_VENDOR_DIR = "server-addons/compatibility/vendor"
PROVENANCE_MANIFEST_FILENAME = "delta-provenance-manifest.json"


class BuilderError(Exception):
    """Base exception for compatibility overlay builder errors."""
    pass


class HashMismatchError(BuilderError):
    """Raised when an archive or source hash does not match locked expectation."""
    pass


class TraversalError(BuilderError):
    """Raised when a path traversal attempt is detected."""
    pass


class AmbiguousManifestError(BuilderError):
    """Raised when duplicate or ambiguous manifests match a target UUID."""
    pass


class UnsupportedOverlayError(BuilderError):
    """Raised when an overlay attempts an unsupported layout, file type, or target."""
    pass


class TargetNotFoundError(BuilderError):
    """Raised when an expected target archive or manifest UUID cannot be found."""
    pass


def validate_path_safety(path: str) -> None:
    """
    Validate that path contains no traversal elements, leading slashes, null bytes,
    or drive prefixes.
    """
    if not path:
        return
    if "\x00" in path:
        raise TraversalError(f"Path contains null byte: {path!r}")
    if path.startswith(("/", "\\")):
        raise TraversalError(f"Absolute path not permitted: {path!r}")
    if len(path) >= 2 and path[1] == ":" and path[0].isalpha():
        raise TraversalError(f"Drive letter not permitted: {path!r}")

    # Inspect normalized components
    normalized = os.path.normpath(path)
    if normalized == ".." or normalized.startswith(".." + os.sep) or normalized.startswith("../"):
        raise TraversalError(f"Path traversal detected: {path!r}")

    parts = path.replace("\\", "/").split("/")
    for part in parts:
        if part == "..":
            raise TraversalError(f"Path traversal component '..' detected: {path!r}")


def compute_sha256(file_path: str) -> str:
    """Compute hex SHA-256 digest of a file on disk."""
    hasher = hashlib.sha256()
    with open(file_path, "rb") as f:
        while chunk := f.read(65536):
            hasher.update(chunk)
    return hasher.hexdigest().lower()


def compute_bytes_sha256(data: bytes) -> str:
    """Compute hex SHA-256 digest of in-memory bytes."""
    return hashlib.sha256(data).hexdigest().lower()


def strip_jsonc(text: str) -> str:
    """Strip single-line and multi-line comments and trailing commas from JSONC string."""
    out: List[str] = []
    i = 0
    n = len(text)
    in_string = False
    escape = False

    while i < n:
        if in_string:
            ch = text[i]
            out.append(ch)
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
            i += 1
        elif i + 1 < n and text[i : i + 2] == "//":
            i += 2
            while i < n and text[i] != "\n":
                i += 1
        elif i + 1 < n and text[i : i + 2] == "/*":
            i += 2
            while i + 1 < n and text[i : i + 2] != "*/":
                i += 1
            i = min(i + 2, n)
        elif text[i] == '"':
            in_string = True
            out.append('"')
            i += 1
        else:
            out.append(text[i])
            i += 1

    clean = "".join(out)
    out2: List[str] = []
    i = 0
    n = len(clean)
    in_string = False
    escape = False

    while i < n:
        ch = clean[i]
        if in_string:
            out2.append(ch)
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
            i += 1
        elif ch == '"':
            in_string = True
            out2.append(ch)
            i += 1
        elif ch == ",":
            j = i + 1
            while j < n and clean[j] in " \t\r\n":
                j += 1
            if j < n and clean[j] in "}]":
                i += 1
            else:
                out2.append(ch)
                i += 1
        else:
            out2.append(ch)
            i += 1

    return "".join(out2)


def parse_jsonc(data: str | bytes) -> Any:
    """Parse JSON or JSONC data (allowing comments, trailing commas, and optional UTF-8 BOM)."""
    if isinstance(data, bytes):
        text = data.decode("utf-8-sig")
    else:
        text = data.lstrip("\ufeff")
    return json.loads(strip_jsonc(text))


def _is_within_dir(target_path: str, parent_dir: str) -> bool:
    """Check if target_path resolves strictly within parent_dir."""
    try:
        t_real = os.path.realpath(target_path)
        p_real = os.path.realpath(parent_dir)
        return os.path.commonpath([t_real, p_real]) == p_real
    except ValueError:
        return False


def atomic_write_bytes(dest_path: str, data: bytes) -> None:
    """Write bytes to dest_path atomically using a temporary file and os.replace."""
    dest_dir = os.path.dirname(dest_path)
    if dest_dir:
        os.makedirs(dest_dir, exist_ok=True)
    fd, temp_path = tempfile.mkstemp(prefix=".compat-build-", dir=dest_dir or ".")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.replace(temp_path, dest_path)
    except Exception:
        if os.path.exists(temp_path):
            try:
                os.unlink(temp_path)
            except OSError:
                pass
        raise


def load_lock_metadata(lock_path: str) -> dict:
    """Load and validate compatibility lock metadata."""
    if not os.path.isfile(lock_path):
        raise FileNotFoundError(f"Lock file not found: {lock_path}")
    with open(lock_path, "r", encoding="utf-8") as f:
        try:
            data = parse_jsonc(f.read())
        except Exception as e:
            raise BuilderError(f"Failed to parse lock JSON at {lock_path}: {e}")

    if not isinstance(data, dict) or "archives" not in data:
        raise BuilderError(f"Invalid lock file structure at {lock_path}: missing 'archives'")
    return data


def index_lock_archives(
    lock_data: dict,
) -> Tuple[Dict[str, dict], Dict[str, List[Tuple[dict, dict]]]]:
    """
    Index lock archives by filename and lowercased manifest header UUID.
    Returns:
      (by_filename, by_uuid)
    """
    by_filename: Dict[str, dict] = {}
    by_uuid: Dict[str, List[Tuple[dict, dict]]] = {}

    for arch in lock_data.get("archives", []):
        filename = arch.get("file")
        if filename:
            by_filename[filename] = arch
        for m in arch.get("manifests", []):
            uuid = m.get("header", {}).get("uuid")
            if uuid:
                u_norm = str(uuid).strip().lower()
                by_uuid.setdefault(u_norm, []).append((arch, m))

    return by_filename, by_uuid


def inspect_vendor_overlays(vendor_dir: str) -> Dict[str, dict]:
    """
    Scan and validate vendor overlays under vendor_dir.
    Each vendor overlay directory MUST:
      - contain manifest.json
      - manifest.json must be valid JSON with header.uuid
      - contain only manifest.json and files under scripts/
      - have no path traversal
    Returns dict mapping vendor_name -> overlay_metadata.
    """
    if not os.path.isdir(vendor_dir):
        raise FileNotFoundError(f"Vendor directory not found: {vendor_dir}")

    overlays: Dict[str, dict] = {}
    seen_uuids: Dict[str, str] = {}

    for vendor_name in sorted(os.listdir(vendor_dir)):
        v_path = os.path.join(vendor_dir, vendor_name)
        if vendor_name == "tests" and os.path.isdir(v_path):
            continue
        if not os.path.isdir(v_path):
            raise UnsupportedOverlayError(
                f"Vendor directory contains unsupported file: '{vendor_name}'"
            )

        validate_path_safety(vendor_name)
        if os.path.islink(v_path) and not _is_within_dir(v_path, vendor_dir):
            raise UnsupportedOverlayError(
                f"Symlink overlay directory '{vendor_name}' points outside vendor root"
            )

        manifest_file = os.path.join(v_path, "manifest.json")
        if not os.path.isfile(manifest_file):
            raise UnsupportedOverlayError(
                f"Vendor overlay '{vendor_name}' missing required 'manifest.json'"
            )

        # Walk directory and verify only manifest.json and scripts/** exist
        file_hashes: Dict[str, str] = {}
        file_bytes: Dict[str, bytes] = {}
        for root, dirs, files in os.walk(v_path, followlinks=False):
            if root == v_path and "tests" in dirs:
                dirs.remove("tests")
            dirs.sort()
            for d in dirs:
                d_full = os.path.join(root, d)
                if os.path.islink(d_full) and not _is_within_dir(d_full, vendor_dir):
                    raise UnsupportedOverlayError(
                        f"Symlink directory '{d_full}' points outside vendor root"
                    )
            for f in sorted(files):
                full_p = os.path.join(root, f)
                if os.path.islink(full_p) and not _is_within_dir(full_p, vendor_dir):
                    raise UnsupportedOverlayError(
                        f"Symlink file '{full_p}' points outside vendor root"
                    )
                rel_p = os.path.relpath(full_p, v_path).replace("\\", "/")
                validate_path_safety(rel_p)

                if rel_p == "manifest.json":
                    pass
                elif rel_p.startswith("scripts/"):
                    pass
                elif vendor_name == "advancements" and rel_p == "items/advancements_book.json":
                    pass  # Dedicated book touch affordance; no broader asset overlay permission.
                else:
                    raise UnsupportedOverlayError(
                        f"Vendor overlay '{vendor_name}' contains unsupported file '{rel_p}'. "
                        "Only 'manifest.json', files under 'scripts/', and the advancements book item are permitted."
                    )

                with open(full_p, "rb") as fp:
                    content = fp.read()
                file_bytes[rel_p] = content
                file_hashes[rel_p] = compute_bytes_sha256(content)

        # Parse manifest.json
        try:
            manifest_json = parse_jsonc(file_bytes["manifest.json"])
        except Exception as e:
            raise UnsupportedOverlayError(
                f"Failed to parse JSON in vendor manifest for '{vendor_name}': {e}"
            )

        header = manifest_json.get("header")
        if not isinstance(header, dict) or "uuid" not in header:
            raise UnsupportedOverlayError(
                f"Vendor overlay '{vendor_name}' manifest.json missing header.uuid"
            )

        uuid = str(header["uuid"]).strip().lower()
        if uuid in seen_uuids:
            raise AmbiguousManifestError(
                f"Duplicate vendor overlay UUID '{uuid}' found in '{vendor_name}' and '{seen_uuids[uuid]}'"
            )
        seen_uuids[uuid] = vendor_name

        overlays[vendor_name] = {
            "name": vendor_name,
            "path": v_path,
            "uuid": uuid,
            "manifest_json": manifest_json,
            "manifest_bytes": file_bytes["manifest.json"],
            "files": file_bytes,
            "file_hashes": file_hashes,
        }

    return overlays


def write_deterministic_zip_bytes(
    entries: Dict[str, bytes],
    fixed_dt: Tuple[int, int, int, int, int, int] = FIXED_ZIP_DATETIME,
) -> bytes:
    """
    Construct an in-memory ZIP archive deterministically:
      - sorted entry names
      - fixed timestamps
      - normalized file permissions
      - fixed compression level
    """
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for name in sorted(entries.keys()):
            data = entries[name]
            zinfo = zipfile.ZipInfo(filename=name, date_time=fixed_dt)
            if name.endswith("/"):
                zinfo.compress_type = zipfile.ZIP_STORED
                zinfo.external_attr = (0o755 | stat.S_IFDIR) << 16
            else:
                zinfo.compress_type = zipfile.ZIP_DEFLATED
                zinfo.external_attr = (0o644 | stat.S_IFREG) << 16
            zinfo.extra = b""
            zf.writestr(zinfo, data)
    return buf.getvalue()


def write_deterministic_zip(
    zip_path: str,
    entries: Dict[str, bytes],
    fixed_dt: Tuple[int, int, int, int, int, int] = FIXED_ZIP_DATETIME,
) -> None:
    """Write an on-disk ZIP archive deterministically and atomically."""
    data = write_deterministic_zip_bytes(entries, fixed_dt)
    atomic_write_bytes(zip_path, data)


def _check_is_behavior_pack(manifest_json: dict) -> bool:
    """Verify that a manifest is for a Behavior Pack, not a Resource Pack."""
    modules = manifest_json.get("modules", [])
    if not modules:
        return False
    types = {str(m.get("type", "")).lower() for m in modules if isinstance(m, dict)}
    if types == {"resources"}:
        return False
    return True


def overlay_archive_data(
    orig_path: str,
    target_uuid: str,
    vendor_overlay: dict,
) -> Tuple[Dict[str, bytes], dict]:
    """
    Read original archive, locate the target BP manifest identified by UUID,
    and apply vendor overlay while preserving all unrelated payload bytes.

    Handles:
      - directory-in-mcaddon layouts (e.g. 'PackName_BP/manifest.json')
      - direct root pack layouts (e.g. 'manifest.json')
      - nested .mcpack layouts (e.g. 'pack_bp.mcpack' containing manifest.json)

    Returns:
      (output_entries_dict, delta_metrics_dict)
    """
    validate_path_safety(os.path.basename(orig_path))

    vendor_name = vendor_overlay.get("name")
    for v_rel in vendor_overlay.get("files", {}).keys():
        validate_path_safety(v_rel)
        if v_rel == "manifest.json" or v_rel.startswith("scripts/"):
            pass
        elif v_rel == "items/advancements_book.json":
            if vendor_name is not None and vendor_name != "advancements":
                raise UnsupportedOverlayError(
                    f"Vendor overlay '{vendor_name}' contains unsupported file '{v_rel}'. "
                    "Item overlays are only supported for 'advancements'."
                )
        else:
            raise UnsupportedOverlayError(
                f"Vendor overlay contains unsupported file '{v_rel}'. "
                "Only 'manifest.json', files under 'scripts/', and the advancements book item are permitted."
            )

    with zipfile.ZipFile(orig_path, "r") as zf:
        all_entry_names = zf.namelist()
        seen_entries: Set[str] = set()
        for name in all_entry_names:
            validate_path_safety(name)
            if name in seen_entries:
                raise BuilderError(f"Duplicate entry found in ZIP archive: '{orig_path}'!{name}")
            seen_entries.add(name)

        # 1. Search for target manifest in direct entries
        direct_manifest_matches = []
        nested_mcpack_matches = []

        for name in all_entry_names:
            if name.endswith("manifest.json"):
                try:
                    data = parse_jsonc(zf.read(name))
                    u = str(data.get("header", {}).get("uuid", "")).strip().lower()
                    if u == target_uuid:
                        direct_manifest_matches.append((name, data))
                except Exception as e:
                    raise BuilderError(f"Malformed manifest JSON in {orig_path}!{name}: {e}")

            elif name.endswith((".mcpack", ".zip")):
                # Inspect nested archive
                nested_raw = zf.read(name)
                try:
                    with zipfile.ZipFile(io.BytesIO(nested_raw), "r") as nzf:
                        nested_all_names = nzf.namelist()
                        nested_seen: Set[str] = set()
                        for n_name in nested_all_names:
                            validate_path_safety(n_name)
                            if n_name in nested_seen:
                                raise BuilderError(
                                    f"Duplicate entry found in nested ZIP archive: {orig_path}!{name}!{n_name}"
                                )
                            nested_seen.add(n_name)
                            if n_name.endswith("manifest.json"):
                                try:
                                    n_data = parse_jsonc(nzf.read(n_name))
                                    n_u = str(n_data.get("header", {}).get("uuid", "")).strip().lower()
                                    if n_u == target_uuid:
                                        nested_mcpack_matches.append((name, n_name, n_data, nested_raw))
                                except Exception as e:
                                    raise BuilderError(
                                        f"Malformed manifest JSON in {orig_path}!{name}!{n_name}: {e}"
                                    )
                except zipfile.BadZipFile:
                    # Not a valid nested zip, ignore or reject
                    pass

        total_matches = len(direct_manifest_matches) + len(nested_mcpack_matches)
        if total_matches == 0:
            raise TargetNotFoundError(
                f"Target UUID '{target_uuid}' not found in original archive '{orig_path}'"
            )
        if total_matches > 1:
            locations = [m[0] for m in direct_manifest_matches] + [
                f"{m[0]}!{m[1]}" for m in nested_mcpack_matches
            ]
            raise AmbiguousManifestError(
                f"Ambiguous target: UUID '{target_uuid}' found in multiple manifests in '{orig_path}': {locations}"
            )

        output_entries: Dict[str, bytes] = {}
        delta_info: Dict[str, Any] = {}

        if direct_manifest_matches:
            manifest_path, manifest_data = direct_manifest_matches[0]
            if not _check_is_behavior_pack(manifest_data):
                raise UnsupportedOverlayError(
                    f"Target UUID '{target_uuid}' in '{orig_path}!{manifest_path}' is a Resource Pack, not a Behavior Pack."
                )

            # Determine BP folder prefix
            if "/" in manifest_path:
                bp_prefix = manifest_path.rsplit("/", 1)[0] + "/"
                layout_type = "directory-in-mcaddon"
            else:
                bp_prefix = ""
                layout_type = "direct-pack"

            scripts_prefix = bp_prefix + "scripts/"
            target_book_entry = (
                bp_prefix + "items/advancements_book.json"
                if "items/advancements_book.json" in vendor_overlay.get("files", {})
                else None
            )

            # Read all original entries
            replaced_scripts: List[str] = []
            removed_scripts: List[str] = []
            replaced_items: List[str] = []
            unrelated_count = 0
            unrelated_bytes = 0

            for name in all_entry_names:
                if name == manifest_path:
                    continue
                if name.startswith(scripts_prefix):
                    rel_script = name[len(scripts_prefix):]
                    vendor_script_key = f"scripts/{rel_script}"
                    if vendor_script_key in vendor_overlay["files"]:
                        replaced_scripts.append(rel_script)
                        continue
                    else:
                        raw = zf.read(name)
                        output_entries[name] = raw
                        if not name.endswith("/"):
                            unrelated_count += 1
                            unrelated_bytes += len(raw)
                        continue

                if target_book_entry is not None and name == target_book_entry:
                    replaced_items.append("items/advancements_book.json")
                    continue

                raw = zf.read(name)
                output_entries[name] = raw
                if not name.endswith("/"):
                    unrelated_count += 1
                    unrelated_bytes += len(raw)

            # Insert overlaid manifest
            output_entries[manifest_path] = vendor_overlay["manifest_bytes"]

            # Insert vendor scripts
            added_scripts: List[str] = []
            for v_rel, v_data in vendor_overlay["files"].items():
                if v_rel.startswith("scripts/"):
                    script_sub = v_rel[len("scripts/"):]
                    target_entry_name = scripts_prefix + script_sub
                    output_entries[target_entry_name] = v_data
                    if script_sub not in replaced_scripts:
                        added_scripts.append(script_sub)

            # Insert vendor non-script item overlay (advancements book)
            added_items: List[str] = []
            if "items/advancements_book.json" in vendor_overlay.get("files", {}):
                v_data = vendor_overlay["files"]["items/advancements_book.json"]
                target_entry_name = bp_prefix + "items/advancements_book.json"
                output_entries[target_entry_name] = v_data
                if "items/advancements_book.json" not in replaced_items:
                    added_items.append("items/advancements_book.json")

            delta_info = {
                "layout": layout_type,
                "bp_manifest_path": manifest_path,
                "bp_prefix": bp_prefix,
                "manifest_overlaid": True,
                "scripts_replaced": sorted(replaced_scripts),
                "scripts_added": sorted(added_scripts),
                "scripts_removed": sorted(removed_scripts),
                "items_replaced": sorted(replaced_items),
                "items_added": sorted(added_items),
                "unrelated_files_preserved_count": unrelated_count,
                "unrelated_bytes_preserved": unrelated_bytes,
            }

        else:
            # Nested .mcpack layout
            outer_entry_name, nested_manifest_path, nested_manifest_data, nested_raw = nested_mcpack_matches[0]
            if not _check_is_behavior_pack(nested_manifest_data):
                raise UnsupportedOverlayError(
                    f"Target UUID '{target_uuid}' in nested '{orig_path}!{outer_entry_name}!{nested_manifest_path}' "
                    "is a Resource Pack, not a Behavior Pack."
                )

            # Process nested zip
            with zipfile.ZipFile(io.BytesIO(nested_raw), "r") as nzf:
                nested_all_names = nzf.namelist()
                for n_name in nested_all_names:
                    validate_path_safety(n_name)

                if "/" in nested_manifest_path:
                    n_bp_prefix = nested_manifest_path.rsplit("/", 1)[0] + "/"
                else:
                    n_bp_prefix = ""

                n_scripts_prefix = n_bp_prefix + "scripts/"
                n_target_book_entry = (
                    n_bp_prefix + "items/advancements_book.json"
                    if "items/advancements_book.json" in vendor_overlay.get("files", {})
                    else None
                )

                nested_output_entries: Dict[str, bytes] = {}
                replaced_scripts = []
                removed_scripts = []
                replaced_items = []
                n_unrelated_count = 0
                n_unrelated_bytes = 0

                for name in nested_all_names:
                    if name == nested_manifest_path:
                        continue
                    if name.startswith(n_scripts_prefix):
                        rel_script = name[len(n_scripts_prefix):]
                        vendor_script_key = f"scripts/{rel_script}"
                        if vendor_script_key in vendor_overlay["files"]:
                            replaced_scripts.append(rel_script)
                            continue
                        else:
                            raw = nzf.read(name)
                            nested_output_entries[name] = raw
                            if not name.endswith("/"):
                                n_unrelated_count += 1
                                n_unrelated_bytes += len(raw)
                            continue

                    if n_target_book_entry is not None and name == n_target_book_entry:
                        replaced_items.append("items/advancements_book.json")
                        continue

                    raw = nzf.read(name)
                    nested_output_entries[name] = raw
                    if not name.endswith("/"):
                        n_unrelated_count += 1
                        n_unrelated_bytes += len(raw)

                # Overlaid nested manifest
                nested_output_entries[nested_manifest_path] = vendor_overlay["manifest_bytes"]

                # Overlaid vendor scripts
                added_scripts = []
                for v_rel, v_data in vendor_overlay["files"].items():
                    if v_rel.startswith("scripts/"):
                        script_sub = v_rel[len("scripts/"):]
                        target_entry_name = n_scripts_prefix + script_sub
                        nested_output_entries[target_entry_name] = v_data
                        if script_sub not in replaced_scripts:
                            added_scripts.append(script_sub)

                # Overlaid non-script item overlay (advancements book)
                added_items = []
                if "items/advancements_book.json" in vendor_overlay.get("files", {}):
                    v_data = vendor_overlay["files"]["items/advancements_book.json"]
                    target_entry_name = n_bp_prefix + "items/advancements_book.json"
                    nested_output_entries[target_entry_name] = v_data
                    if "items/advancements_book.json" not in replaced_items:
                        added_items.append("items/advancements_book.json")

                new_nested_zip_bytes = write_deterministic_zip_bytes(nested_output_entries)

            # Build outer archive entries
            outer_unrelated_count = 0
            outer_unrelated_bytes = 0
            for name in all_entry_names:
                if name == outer_entry_name:
                    output_entries[name] = new_nested_zip_bytes
                else:
                    raw = zf.read(name)
                    output_entries[name] = raw
                    if not name.endswith("/"):
                        outer_unrelated_count += 1
                        outer_unrelated_bytes += len(raw)

            delta_info = {
                "layout": "nested-mcpack",
                "nested_archive_entry": outer_entry_name,
                "bp_manifest_path": nested_manifest_path,
                "bp_prefix": n_bp_prefix,
                "manifest_overlaid": True,
                "scripts_replaced": sorted(replaced_scripts),
                "scripts_added": sorted(added_scripts),
                "scripts_removed": sorted(removed_scripts),
                "items_replaced": sorted(replaced_items),
                "items_added": sorted(added_items),
                "unrelated_files_preserved_count": outer_unrelated_count + n_unrelated_count,
                "unrelated_bytes_preserved": outer_unrelated_bytes + n_unrelated_bytes,
            }

        return output_entries, delta_info


def build_overlays(
    packs_dir: str,
    output_dir: str,
    vendor_dir: str = DEFAULT_VENDOR_DIR,
    lock_file: str = DEFAULT_LOCK_FILE,
    targets: Optional[List[str]] = None,
    copy_untouched: bool = False,
) -> dict:
    """
    Main overlay builder function.
    Validates input packs directory and separate output directory.
    Verifies original archive SHA256 against lock file before modifying anything.
    Original archives are never modified.
    Builds deterministic archives and outputs delta-provenance-manifest.json.
    """
    abs_packs_dir = os.path.abspath(packs_dir)
    abs_output_dir = os.path.abspath(output_dir)

    if not os.path.isdir(abs_packs_dir):
        raise FileNotFoundError(f"Original packs directory not found: {packs_dir}")

    real_packs_dir = os.path.realpath(abs_packs_dir)
    real_output_dir = os.path.realpath(abs_output_dir)

    if real_packs_dir == real_output_dir:
        raise BuilderError(
            "Output directory cannot be identical or alias to packs directory; "
            "original archives must never be modified."
        )

    try:
        if os.path.commonpath([real_output_dir, real_packs_dir]) == real_packs_dir:
            raise BuilderError("Output directory cannot be inside original packs directory.")
        if os.path.commonpath([real_packs_dir, real_output_dir]) == real_output_dir:
            raise BuilderError("Original packs directory cannot be inside output directory.")
    except ValueError:
        pass

    # Load lock metadata
    lock_data = load_lock_metadata(lock_file)
    lock_file_sha = compute_sha256(lock_file)
    by_filename, by_uuid = index_lock_archives(lock_data)

    # Load vendor overlays
    all_vendor_overlays = inspect_vendor_overlays(vendor_dir)

    # Determine targets to build
    selected_vendor_names: List[str]
    if targets is not None:
        selected_vendor_names = []
        for t in targets:
            t_norm = t.strip()
            if t_norm not in all_vendor_overlays:
                raise TargetNotFoundError(
                    f"Requested target '{t_norm}' not found in vendor overlays. "
                    f"Available: {sorted(all_vendor_overlays.keys())}"
                )
            selected_vendor_names.append(t_norm)
    else:
        selected_vendor_names = sorted(all_vendor_overlays.keys())

    # Pre-validate overlay mappings & fail-fast on multi-overlay targeting same archive
    arch_to_vendors: Dict[str, List[str]] = {}
    target_to_arch: Dict[str, dict] = {}
    for v_name in selected_vendor_names:
        v_overlay = all_vendor_overlays[v_name]
        v_uuid = v_overlay["uuid"]

        matches = by_uuid.get(v_uuid, [])
        if not matches:
            raise UnsupportedOverlayError(
                f"Vendor overlay '{v_name}' UUID '{v_uuid}' is not present in lock metadata."
            )
        if len(matches) > 1:
            raise AmbiguousManifestError(
                f"Vendor overlay '{v_name}' UUID '{v_uuid}' matches multiple archives in lock metadata: "
                f"{[m[0].get('file') for m in matches]}"
            )

        lock_arch_entry, _ = matches[0]
        arch_fn = lock_arch_entry["file"]
        target_to_arch[v_name] = lock_arch_entry
        arch_to_vendors.setdefault(arch_fn, []).append(v_name)

    for arch_fn, v_list in arch_to_vendors.items():
        if len(v_list) > 1:
            raise AmbiguousManifestError(
                f"Multiple vendor overlays {v_list} target the same original archive '{arch_fn}'. "
                "Multi-overlay on the same archive is rejected before writes."
            )

    # Pre-validate destinations against ANY locked original archive (hardlinks, symlinks, aliases)
    locked_orig_identities: Set[Tuple[int, int]] = set()
    locked_orig_realpaths: Set[str] = set()
    for arch in lock_data.get("archives", []):
        fn = arch.get("file")
        if fn:
            orig_p = os.path.join(abs_packs_dir, fn)
            if os.path.exists(orig_p):
                st = os.stat(orig_p)
                locked_orig_identities.add((st.st_dev, st.st_ino))
                locked_orig_realpaths.add(os.path.realpath(orig_p))

    if os.path.exists(abs_output_dir):
        for root, _, files in os.walk(abs_output_dir):
            for fname in files:
                fpath = os.path.join(root, fname)
                try:
                    fst = os.stat(fpath)
                    if (fst.st_dev, fst.st_ino) in locked_orig_identities:
                        raise BuilderError(
                            f"Preexisting output file '{fpath}' is an alias to a locked original archive."
                        )
                except FileNotFoundError:
                    pass
                if os.path.realpath(fpath) in locked_orig_realpaths:
                    raise BuilderError(
                        f"Preexisting output file '{fpath}' is an alias to a locked original archive."
                    )

    planned_destinations = [
        os.path.join(abs_output_dir, target_to_arch[v_name]["file"])
        for v_name in selected_vendor_names
    ]
    planned_destinations.append(os.path.join(abs_output_dir, PROVENANCE_MANIFEST_FILENAME))
    if copy_untouched:
        for fname in by_filename:
            if fname not in arch_to_vendors:
                planned_destinations.append(os.path.join(abs_output_dir, fname))

    for dst in planned_destinations:
        if os.path.exists(dst) or os.path.islink(dst):
            try:
                dst_st = os.stat(dst)
                if (dst_st.st_dev, dst_st.st_ino) in locked_orig_identities:
                    raise BuilderError(
                        f"Destination '{dst}' is an alias to a locked original archive."
                    )
            except FileNotFoundError:
                pass
            if os.path.realpath(dst) in locked_orig_realpaths:
                raise BuilderError(
                    f"Destination '{dst}' is an alias to a locked original archive."
                )

    os.makedirs(abs_output_dir, exist_ok=True)

    processed_targets: List[dict] = []
    generated_files: List[str] = []

    for v_name in selected_vendor_names:
        v_overlay = all_vendor_overlays[v_name]
        v_uuid = v_overlay["uuid"]
        lock_arch_entry = target_to_arch[v_name]
        arch_filename = lock_arch_entry["file"]
        expected_sha = lock_arch_entry["sha256"].lower()

        orig_arch_path = os.path.join(abs_packs_dir, arch_filename)
        if not os.path.isfile(orig_arch_path):
            raise FileNotFoundError(
                f"Original archive '{arch_filename}' required for target '{v_name}' "
                f"not found in packs directory '{packs_dir}'"
            )

        # 1. Verify original archive SHA256 before processing
        initial_mtime = os.path.getmtime(orig_arch_path)
        initial_size = os.path.getsize(orig_arch_path)
        actual_orig_sha = compute_sha256(orig_arch_path)

        if actual_orig_sha != expected_sha:
            raise HashMismatchError(
                f"SHA256 mismatch for original archive '{arch_filename}': "
                f"expected {expected_sha}, got {actual_orig_sha}. No mismatch bypass allowed."
            )

        # 2. Build overlay entries
        output_entries, delta_info = overlay_archive_data(
            orig_path=orig_arch_path,
            target_uuid=v_uuid,
            vendor_overlay=v_overlay,
        )

        # 3. Write deterministic candidate archive into output_dir
        out_arch_path = os.path.join(abs_output_dir, arch_filename)
        write_deterministic_zip(out_arch_path, output_entries)

        # 4. Verify original archive was NEVER mutated
        current_mtime = os.path.getmtime(orig_arch_path)
        current_size = os.path.getsize(orig_arch_path)
        current_sha = compute_sha256(orig_arch_path)

        if current_sha != actual_orig_sha or current_size != initial_size:
            raise BuilderError(
                f"FATAL: Original archive '{orig_arch_path}' was mutated during build!"
            )

        delivery_sha = compute_sha256(out_arch_path)
        delivery_size = os.path.getsize(out_arch_path)
        generated_files.append(out_arch_path)

        processed_targets.append({
            "vendor": v_name,
            "target_uuid": v_uuid,
            "original_archive": {
                "file": arch_filename,
                "sha256": actual_orig_sha,
                "size": initial_size,
                "verified_against_lock": True,
            },
            "candidate_archive": {
                "file": arch_filename,
                "sha256": delivery_sha,
                "size": delivery_size,
            },
            "layout": delta_info["layout"],
            "delta": delta_info,
        })

    # Optional copy untouched locked archives if requested
    if copy_untouched:
        for filename, arch in by_filename.items():
            if any(t["original_archive"]["file"] == filename for t in processed_targets):
                continue
            src = os.path.join(abs_packs_dir, filename)
            if os.path.isfile(src):
                actual_sha = compute_sha256(src)
                expected_sha = arch["sha256"].lower()
                if actual_sha != expected_sha:
                    raise HashMismatchError(
                        f"SHA256 mismatch for untouched archive '{filename}': "
                        f"expected {expected_sha}, got {actual_sha}"
                    )
                dst = os.path.join(abs_output_dir, filename)
                with open(src, "rb") as sf:
                    sf_data = sf.read()
                atomic_write_bytes(dst, sf_data)
                generated_files.append(dst)

    # Build provenance manifest
    provenance_manifest = {
        "schema": 1,
        "builder": "compatibility-overlay-builder",
        "runtime_status": "CANDIDATE_UNQUALIFIED",
        "qualification_notice": (
            "Candidate artifacts require live qualification on pinned BDS before deployment. "
            "No client compatibility or runtime certification is claimed by the build step alone."
        ),
        "source_lock": {
            "path": lock_file,
            "sha256": lock_file_sha,
            "target_bedrock": lock_data.get("target", {}).get("bedrock", "unknown"),
            "target_bds": lock_data.get("target", {}).get("bds", "unknown"),
        },
        "source_overlays": {
            v_name: {
                "uuid": v["uuid"],
                "file_hashes": v["file_hashes"],
            }
            for v_name, v in all_vendor_overlays.items()
            if v_name in selected_vendor_names
        },
        "targets": processed_targets,
    }

    manifest_path = os.path.join(abs_output_dir, PROVENANCE_MANIFEST_FILENAME)
    manifest_bytes = json.dumps(provenance_manifest, indent=2, sort_keys=True).encode("utf-8")
    atomic_write_bytes(manifest_path, manifest_bytes)
    generated_files.append(manifest_path)

    return {
        "status": "SUCCESS",
        "output_dir": abs_output_dir,
        "provenance_manifest": manifest_path,
        "manifest_data": provenance_manifest,
        "generated_files": generated_files,
        "targets_count": len(processed_targets),
    }


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Deterministic compatibility overlay builder for Minecraft Bedrock addons."
    )
    parser.add_argument(
        "--packs-dir",
        "-p",
        required=True,
        help="Path to directory containing original pack archives.",
    )
    parser.add_argument(
        "--output-dir",
        "-o",
        required=True,
        help="Path to separate directory for candidate output archives.",
    )
    parser.add_argument(
        "--vendor-dir",
        "-v",
        default=DEFAULT_VENDOR_DIR,
        help=f"Path to vendor overlays directory (default: {DEFAULT_VENDOR_DIR}).",
    )
    parser.add_argument(
        "--lock-file",
        "-l",
        default=DEFAULT_LOCK_FILE,
        help=f"Path to compatibility-lock.json (default: {DEFAULT_LOCK_FILE}).",
    )
    parser.add_argument(
        "--targets",
        "-t",
        nargs="+",
        default=None,
        help="Explicit vendor target names to overlay (e.g. landclaim worldborder stalkers).",
    )
    parser.add_argument(
        "--copy-untouched",
        action="store_true",
        help="Copy non-overlaid locked archives present in packs-dir into output-dir.",
    )
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    try:
        res = build_overlays(
            packs_dir=args.packs_dir,
            output_dir=args.output_dir,
            vendor_dir=args.vendor_dir,
            lock_file=args.lock_file,
            targets=args.targets,
            copy_untouched=args.copy_untouched,
        )
        print(f"Overlay build complete. {res['targets_count']} target(s) built.")
        print(f"Provenance manifest: {res['provenance_manifest']}")
        return 0
    except BuilderError as e:
        sys.stderr.write(f"Builder error: {e}\n")
        return 1
    except Exception as e:
        sys.stderr.write(f"Unexpected error: {e}\n")
        return 2


if __name__ == "__main__":
    sys.exit(main())
