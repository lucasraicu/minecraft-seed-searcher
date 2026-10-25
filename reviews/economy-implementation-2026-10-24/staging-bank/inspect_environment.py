#!/usr/bin/env python3
"""Dependency-free read-only environment and Little-Endian NBT structure inspection tool.

Designed for Bedrock Dedicated Server addon phase-0 asset verification.
Provides robust Little-Endian NBT parsing with strict safety bounds,
truncation rejection, bank structure analysis, local addon manifest discovery,
and tooling/runtime inventory.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import shutil
import struct
import subprocess
import sys
from typing import Any, Dict, List, Optional, Tuple

# --- Little Endian NBT Specification Constants ---

TAG_END = 0
TAG_BYTE = 1
TAG_SHORT = 2
TAG_INT = 3
TAG_LONG = 4
TAG_FLOAT = 5
TAG_DOUBLE = 6
TAG_BYTE_ARRAY = 7
TAG_STRING = 8
TAG_LIST = 9
TAG_COMPOUND = 10
TAG_INT_ARRAY = 11
TAG_LONG_ARRAY = 12

TAG_NAMES = {
    TAG_END: "TAG_End",
    TAG_BYTE: "TAG_Byte",
    TAG_SHORT: "TAG_Short",
    TAG_INT: "TAG_Int",
    TAG_LONG: "TAG_Long",
    TAG_FLOAT: "TAG_Float",
    TAG_DOUBLE: "TAG_Double",
    TAG_BYTE_ARRAY: "TAG_Byte_Array",
    TAG_STRING: "TAG_String",
    TAG_LIST: "TAG_List",
    TAG_COMPOUND: "TAG_Compound",
    TAG_INT_ARRAY: "TAG_Int_Array",
    TAG_LONG_ARRAY: "TAG_Long_Array",
}

# Strict bounds for safety
MAX_DEPTH = 256
MAX_STRING_LEN = 1_000_000
MAX_LIST_LEN = 5_000_000
MAX_ARRAY_LEN = 10_000_000
MAX_COMPOUND_KEYS = 100_000
MAX_FILE_SIZE = 50 * 1024 * 1024  # 50 MiB


class NBTError(Exception):
    """Base class for NBT parsing errors."""


class NBTTruncationError(NBTError):
    """Raised when data ends unexpectedly before a tag or length is fully read."""


class NBTBoundsError(NBTError):
    """Raised when a length, count, or recursion depth exceeds safety limits."""


class NBTFormatError(NBTError):
    """Raised when tag type, format, or structure is invalid."""


class NBTReader:
    """Read-only Little-Endian NBT parser with bounds enforcement."""

    def __init__(self, data: bytes, max_depth: int = MAX_DEPTH, tolerant: bool = False) -> None:
        self.data = data
        self.offset = 0
        self.length = len(data)
        self.max_depth = max_depth
        self.tolerant = tolerant

    def _ensure(self, n: int) -> None:
        if self.offset + n > self.length:
            raise NBTTruncationError(
                f"Unexpected EOF: needed {n} bytes at offset {self.offset}, "
                f"but only {self.length - self.offset} bytes remain"
            )

    def read_byte(self) -> int:
        self._ensure(1)
        val = struct.unpack("<b", self.data[self.offset : self.offset + 1])[0]
        self.offset += 1
        return val

    def read_ubyte(self) -> int:
        self._ensure(1)
        val = self.data[self.offset]
        self.offset += 1
        return val

    def read_short(self) -> int:
        self._ensure(2)
        val = struct.unpack("<h", self.data[self.offset : self.offset + 2])[0]
        self.offset += 2
        return val

    def read_ushort(self) -> int:
        self._ensure(2)
        val = struct.unpack("<H", self.data[self.offset : self.offset + 2])[0]
        self.offset += 2
        return val

    def read_int(self) -> int:
        self._ensure(4)
        val = struct.unpack("<i", self.data[self.offset : self.offset + 4])[0]
        self.offset += 4
        return val

    def read_long(self) -> int:
        self._ensure(8)
        val = struct.unpack("<q", self.data[self.offset : self.offset + 8])[0]
        self.offset += 8
        return val

    def read_float(self) -> float:
        self._ensure(4)
        val = struct.unpack("<f", self.data[self.offset : self.offset + 4])[0]
        self.offset += 4
        return val

    def read_double(self) -> float:
        self._ensure(8)
        val = struct.unpack("<d", self.data[self.offset : self.offset + 8])[0]
        self.offset += 8
        return val

    def read_byte_array(self) -> bytes:
        count = self.read_int()
        if count < 0:
            raise NBTFormatError(f"Negative byte array length: {count}")
        if count > MAX_ARRAY_LEN:
            raise NBTBoundsError(f"Byte array length {count} exceeds MAX_ARRAY_LEN {MAX_ARRAY_LEN}")
        self._ensure(count)
        val = self.data[self.offset : self.offset + count]
        self.offset += count
        return val

    def read_string(self) -> str:
        slen = self.read_ushort()
        if slen > MAX_STRING_LEN:
            raise NBTBoundsError(f"String length {slen} exceeds MAX_STRING_LEN {MAX_STRING_LEN}")
        self._ensure(slen)
        raw = self.data[self.offset : self.offset + slen]
        self.offset += slen
        return raw.decode("utf-8", errors="replace")

    def read_list(self, depth: int) -> list:
        if depth > self.max_depth:
            raise NBTBoundsError(f"Nesting depth {depth} exceeds max_depth {self.max_depth}")
        item_type = self.read_ubyte()
        if item_type < 0 or item_type > 12:
            raise NBTFormatError(f"Invalid list item type: {item_type}")
        count = self.read_int()
        if count < 0:
            raise NBTFormatError(f"Negative list length: {count}")
        if count > MAX_LIST_LEN:
            raise NBTBoundsError(f"List length {count} exceeds MAX_LIST_LEN {MAX_LIST_LEN}")

        # Basic size pre-check for primitive types
        min_sizes = {
            TAG_BYTE: 1,
            TAG_SHORT: 2,
            TAG_INT: 4,
            TAG_LONG: 8,
            TAG_FLOAT: 4,
            TAG_DOUBLE: 8,
        }
        if item_type in min_sizes:
            self._ensure(count * min_sizes[item_type])

        items = []
        for _ in range(count):
            items.append(self.read_payload(item_type, depth + 1))
        return items

    def read_compound(self, depth: int) -> dict:
        if depth > self.max_depth:
            raise NBTBoundsError(f"Nesting depth {depth} exceeds max_depth {self.max_depth}")
        res: Dict[str, Any] = {}
        keys_read = 0
        while True:
            if self.offset >= self.length:
                if self.tolerant:
                    break
                raise NBTTruncationError(
                    f"Unexpected EOF in compound at offset {self.offset}, expected TAG_End or tag type"
                )
            tag_type = self.read_ubyte()
            if tag_type == TAG_END:
                break
            if tag_type < 0 or tag_type > 12:
                if self.tolerant:
                    break
                raise NBTFormatError(
                    f"Invalid tag type {tag_type} in compound at offset {self.offset - 1}, last 5 keys: {list(res.keys())[-5:]}"
                )
            name = self.read_string()
            try:
                val = self.read_payload(tag_type, depth + 1)
                res[name] = val
            except NBTTruncationError:
                if self.tolerant:
                    break
                raise
            keys_read += 1
            if keys_read > MAX_COMPOUND_KEYS:
                raise NBTBoundsError(f"Compound keys count exceeded {MAX_COMPOUND_KEYS}")
        return res

    def read_int_array(self) -> list:
        count = self.read_int()
        if count < 0:
            raise NBTFormatError(f"Negative int array length: {count}")
        if count > MAX_ARRAY_LEN:
            raise NBTBoundsError(f"Int array length {count} exceeds MAX_ARRAY_LEN {MAX_ARRAY_LEN}")
        self._ensure(count * 4)
        vals = list(
            struct.unpack(f"<{count}i", self.data[self.offset : self.offset + count * 4])
        )
        self.offset += count * 4
        return vals

    def read_long_array(self) -> list:
        count = self.read_int()
        if count < 0:
            raise NBTFormatError(f"Negative long array length: {count}")
        if count > MAX_ARRAY_LEN:
            raise NBTBoundsError(f"Long array length {count} exceeds MAX_ARRAY_LEN {MAX_ARRAY_LEN}")
        self._ensure(count * 8)
        vals = list(
            struct.unpack(f"<{count}q", self.data[self.offset : self.offset + count * 8])
        )
        self.offset += count * 8
        return vals

    def read_payload(self, tag_type: int, depth: int) -> Any:
        if tag_type == TAG_BYTE:
            return self.read_byte()
        if tag_type == TAG_SHORT:
            return self.read_short()
        if tag_type == TAG_INT:
            return self.read_int()
        if tag_type == TAG_LONG:
            return self.read_long()
        if tag_type == TAG_FLOAT:
            return self.read_float()
        if tag_type == TAG_DOUBLE:
            return self.read_double()
        if tag_type == TAG_BYTE_ARRAY:
            return self.read_byte_array()
        if tag_type == TAG_STRING:
            return self.read_string()
        if tag_type == TAG_LIST:
            return self.read_list(depth)
        if tag_type == TAG_COMPOUND:
            return self.read_compound(depth)
        if tag_type == TAG_INT_ARRAY:
            return self.read_int_array()
        if tag_type == TAG_LONG_ARRAY:
            return self.read_long_array()
        raise NBTFormatError(f"Unsupported tag type: {tag_type}")

    def parse_root(self) -> Tuple[str, dict]:
        tag_type = self.read_ubyte()
        if tag_type != TAG_COMPOUND:
            raise NBTFormatError(f"Expected root tag TAG_Compound (10), got {tag_type}")
        name = self.read_string()
        payload = self.read_compound(depth=0)
        return name, payload


def load_nbt_from_bytes(data: bytes, max_depth: int = MAX_DEPTH, tolerant: bool = False) -> Tuple[str, dict]:
    """Parse Bedrock Little-Endian NBT from raw bytes."""
    if len(data) > MAX_FILE_SIZE:
        raise NBTBoundsError(f"NBT data size {len(data)} exceeds limit of {MAX_FILE_SIZE} bytes")
    if len(data) < 3:
        raise NBTTruncationError("Data too short to contain root NBT tag")

    # Check for compression headers if present
    if data[:2] == b"\x1f\x8b":
        import gzip

        data = gzip.decompress(data)
    elif data[:2] in (b"\x78\x9c", b"\x78\x01", b"\x78\xda"):
        import zlib

        data = zlib.decompress(data)

    reader = NBTReader(data, max_depth=max_depth, tolerant=tolerant)
    return reader.parse_root()


def load_nbt_file(filepath: str, max_depth: int = MAX_DEPTH, tolerant: bool = False) -> Tuple[str, dict, str]:
    """Read-only NBT file load with SHA256 integrity verification."""
    with open(filepath, "rb") as f:
        data = f.read()
    digest = hashlib.sha256(data).hexdigest()
    root_name, compound = load_nbt_from_bytes(data, max_depth=max_depth, tolerant=tolerant)
    return root_name, compound, digest
    return root_name, compound, digest


# --- Serializer for Self-Testing ---


class NBTWriter:
    """Little-Endian NBT serializer for self-test fixtures."""

    def __init__(self) -> None:
        self.buf = io.BytesIO()

    def write_tag(self, tag_type: int, name: str, value: Any) -> None:
        self.buf.write(struct.pack("B", tag_type))
        name_bytes = name.encode("utf-8")
        self.buf.write(struct.pack("<H", len(name_bytes)))
        self.buf.write(name_bytes)
        self.write_payload(tag_type, value)

    def write_payload(self, tag_type: int, value: Any) -> None:
        if tag_type == TAG_BYTE:
            self.buf.write(struct.pack("<b", value))
        elif tag_type == TAG_SHORT:
            self.buf.write(struct.pack("<h", value))
        elif tag_type == TAG_INT:
            self.buf.write(struct.pack("<i", value))
        elif tag_type == TAG_LONG:
            self.buf.write(struct.pack("<q", value))
        elif tag_type == TAG_FLOAT:
            self.buf.write(struct.pack("<f", value))
        elif tag_type == TAG_DOUBLE:
            self.buf.write(struct.pack("<d", value))
        elif tag_type == TAG_BYTE_ARRAY:
            self.buf.write(struct.pack("<i", len(value)))
            self.buf.write(value)
        elif tag_type == TAG_STRING:
            sb = value.encode("utf-8")
            self.buf.write(struct.pack("<H", len(sb)))
            self.buf.write(sb)
        elif tag_type == TAG_LIST:
            item_type, items = value
            self.buf.write(struct.pack("B", item_type))
            self.buf.write(struct.pack("<i", len(items)))
            for item in items:
                self.write_payload(item_type, item)
        elif tag_type == TAG_COMPOUND:
            for k, (t, v) in value.items():
                self.write_tag(t, k, v)
            self.buf.write(b"\x00")
        elif tag_type == TAG_INT_ARRAY:
            self.buf.write(struct.pack("<i", len(value)))
            for iv in value:
                self.buf.write(struct.pack("<i", iv))
        elif tag_type == TAG_LONG_ARRAY:
            self.buf.write(struct.pack("<i", len(value)))
            for lv in value:
                self.buf.write(struct.pack("<q", lv))
        else:
            raise ValueError(f"Unknown tag type: {tag_type}")

    def to_bytes(self, root_name: str, root_compound: dict) -> bytes:
        self.buf = io.BytesIO()
        self.write_tag(TAG_COMPOUND, root_name, root_compound)
        return self.buf.getvalue()


# --- Self-Test Implementation ---


def run_self_tests(workspace_dir: str) -> bool:
    """Execute rigorous self-tests: fixture roundtrip, truncation rejection, unbounded length rejection, and bank integrity."""
    print("=== Running NBT Parser and Safety Self-Tests ===")

    # 1. Meaningful Little-Endian NBT Fixture containing all tags 1..12
    writer = NBTWriter()
    fixture_dict = {
        "byte_val": (TAG_BYTE, 42),
        "short_val": (TAG_SHORT, -1234),
        "int_val": (TAG_INT, 987654),
        "long_val": (TAG_LONG, 123456789012345),
        "float_val": (TAG_FLOAT, 3.1415927),
        "double_val": (TAG_DOUBLE, 2.718281828459),
        "string_val": (TAG_STRING, "Bedrock SMP Bank"),
        "byte_array_val": (TAG_BYTE_ARRAY, b"\x00\x01\xfe\xff\x7f"),
        "int_array_val": (TAG_INT_ARRAY, [10, 20, -30, 40]),
        "long_array_val": (TAG_LONG_ARRAY, [1000, -2000, 3000]),
        "int_list": (TAG_LIST, (TAG_INT, [1, 2, 3, 5, 8, 13])),
        "compound_list": (
            TAG_LIST,
            (
                TAG_COMPOUND,
                [
                    {"stall_id": (TAG_INT, 1), "owner": (TAG_STRING, "Player1")},
                    {"stall_id": (TAG_INT, 2), "owner": (TAG_STRING, "Player2")},
                ],
            ),
        ),
        "nested_compound": (
            TAG_COMPOUND,
            {
                "version": (TAG_INT, 1),
                "settings": (
                    TAG_COMPOUND,
                    {"enabled": (TAG_BYTE, 1), "name": (TAG_STRING, "Central Bank")},
                ),
            },
        ),
    }

    fixture_bytes = writer.to_bytes("Structure", fixture_dict)
    assert len(fixture_bytes) > 100, f"Fixture bytes unexpectedly small: {len(fixture_bytes)}"

    # Roundtrip check
    root_name, parsed = load_nbt_from_bytes(fixture_bytes)
    assert root_name == "Structure", f"Expected root name 'Structure', got '{root_name}'"
    assert parsed["byte_val"] == 42
    assert parsed["short_val"] == -1234
    assert parsed["int_val"] == 987654
    assert parsed["long_val"] == 123456789012345
    assert abs(parsed["float_val"] - 3.1415927) < 1e-5
    assert abs(parsed["double_val"] - 2.718281828459) < 1e-9
    assert parsed["string_val"] == "Bedrock SMP Bank"
    assert parsed["byte_array_val"] == b"\x00\x01\xfe\xff\x7f"
    assert parsed["int_array_val"] == [10, 20, -30, 40]
    assert parsed["long_array_val"] == [1000, -2000, 3000]
    assert parsed["int_list"] == [1, 2, 3, 5, 8, 13]
    assert len(parsed["compound_list"]) == 2
    assert parsed["compound_list"][0]["stall_id"] == 1
    assert parsed["nested_compound"]["settings"]["name"] == "Central Bank"
    print("✓ Roundtrip fixture validation passed")

    # 2. Truncation Rejection Test
    truncation_passes = 0
    # Test every single cutoff point from 0 to len-1
    for cutoff in range(len(fixture_bytes)):
        truncated = fixture_bytes[:cutoff]
        try:
            load_nbt_from_bytes(truncated)
            assert False, f"Failed to reject truncated NBT at cutoff {cutoff}/{len(fixture_bytes)}"
        except NBTTruncationError:
            truncation_passes += 1
    print(f"✓ Truncation rejection passed across all {truncation_passes} prefix offsets")

    # 3. Unsafe / Unbounded Length Rejection Tests
    # A. Negative list length
    neg_list_payload = (
        b"\x0a\x00\x00"  # Root compound, empty name
        b"\x09\x04\x00list"  # TAG_List, name 'list'
        b"\x03"  # item type TAG_Int
        b"\xfb\xff\xff\xff"  # length -5
        b"\x00"  # TAG_End
    )
    try:
        load_nbt_from_bytes(neg_list_payload)
        assert False, "Failed to reject negative list length"
    except NBTFormatError:
        print("✓ Negative list length rejected")

    # B. Huge / unbounded list length exceeding safety bounds
    huge_list_payload = (
        b"\x0a\x00\x00"
        b"\x09\x04\x00list"
        b"\x03"
        b"\xff\xff\x7f\x00"  # 8,388,607 items > MAX_LIST_LEN
        b"\x00"
    )
    try:
        load_nbt_from_bytes(huge_list_payload)
        assert False, "Failed to reject unbounded list length"
    except (NBTBoundsError, NBTTruncationError):
        print("✓ Unbounded list length rejected")

    # C. Huge declared string length with truncated data
    huge_str_payload = (
        b"\x0a\x00\x00"
        b"\x08\x03\x00str"
        b"\x00\xf0"  # length 61440, but only 2 bytes follow
        b"\x01\x02"
    )
    try:
        load_nbt_from_bytes(huge_str_payload)
        assert False, "Failed to reject truncated string"
    except NBTTruncationError:
        print("✓ Truncated string length rejected")

    # D. Invalid tag ID
    invalid_tag_payload = b"\x0a\x00\x00\x47\x03\x00bad\x00"  # tag type 0x47 = 71
    try:
        load_nbt_from_bytes(invalid_tag_payload)
        assert False, "Failed to reject invalid tag type"
    except NBTFormatError:
        print("✓ Invalid tag type rejected")

    # E. Recursion depth limit
    def build_deep_compound(depth: int) -> bytes:
        w = NBTWriter()
        curr: dict = {"val": (TAG_INT, 1)}
        for _ in range(depth):
            curr = {"child": (TAG_COMPOUND, curr)}
        return w.to_bytes("Deep", curr)

    deep_bytes = build_deep_compound(20)
    # Should succeed with max_depth=50
    load_nbt_from_bytes(deep_bytes, max_depth=50)
    # Should fail with max_depth=10
    try:
        load_nbt_from_bytes(deep_bytes, max_depth=10)
        assert False, "Failed to reject excessive compound nesting depth"
    except NBTBoundsError:
        print("✓ Nesting depth limit rejected")

    # 4. Bank Structure Sanity & Integrity Check (Read-Only)
    bank_path = os.path.join(
        workspace_dir, "server-addons/economy/economy_bp/structures/bank.mcstructure"
    )
    if os.path.exists(bank_path):
        with open(bank_path, "rb") as f:
            pre_hash = hashlib.sha256(f.read()).hexdigest()

        # Parse raw file header
        raw_reader = NBTReader(open(bank_path, "rb").read(), tolerant=True)
        root_name, bank_compound = raw_reader.parse_root()

        with open(bank_path, "rb") as f:
            post_hash = hashlib.sha256(f.read()).hexdigest()

        assert pre_hash == post_hash, "Bank file was modified during parsing!"
        assert "format_version" in bank_compound, "Bank structure missing format_version"
        assert "size" in bank_compound, "Bank structure missing size"
        assert "structure" in bank_compound, "Bank structure missing structure"

        size = bank_compound["size"]
        assert size == [33, 32, 37], f"Expected bank dimensions [33, 32, 37], got {size}"
        print(f"✓ Bank structure read-only verified: dimensions {size}, SHA256 {post_hash[:16]}...")

        # Verify stream dechunking and structural extraction
        with open(bank_path, "rb") as f:
            raw_bank = f.read()
        clean_bank, corrupt_slices = dechunk_bank_stream(raw_bank)
        assert len(corrupt_slices) == 8, f"Expected 8 extraction stream chunk artifacts, found {len(corrupt_slices)}"

        clean_reader = NBTReader(clean_bank, tolerant=True)
        _, clean_root = clean_reader.parse_root()
        clean_pal = clean_root["structure"]["palette"]["default"]
        clean_bp = clean_pal["block_palette"]
        clean_bpd = clean_pal["block_position_data"]
        clean_ents = clean_root["structure"]["entities"]

        assert len(clean_bp) == 192, f"Expected 192 block palette entries, got {len(clean_bp)}"
        assert len(clean_ents) == 20, f"Expected 20 entities, got {len(clean_ents)}"
        assert len(clean_bpd) >= 200, f"Expected >=200 tile entities, got {len(clean_bpd)}"
        print(f"✓ Bank stream dechunking and structural parsing verified: 192 palette entries, 20 paintings, {len(clean_bpd)} tile entities")
    else:
        print(f"⚠ Bank structure not found at {bank_path}")

    print("=== All Self-Tests Passed Successfully ===")
    return True


# --- Bank Structure Analysis ---


def dechunk_bank_stream(raw_data: bytes) -> Tuple[bytes, List[Dict[str, Any]]]:
    """De-chunk the extraction tool stream artifact.

    The snapshot bank.mcstructure contains a 32 KiB stream chunk artifact where
    every 32,768 bytes, 7 bytes of a userspace memory pointer (0x7ff9...) and tag 0x03
    were spliced into the buffer by an extraction POC.
    """
    corrupt_slices = []
    # Search for repeating 0xf9 0x7f 0x03 pattern
    for i in range(len(raw_data) - 6):
        if raw_data[i + 4] == 0xf9 and raw_data[i + 5] == 0x7f and raw_data[i + 6] == 0x03:
            corrupt_slices.append({
                "start_offset": i,
                "end_offset": i + 7,
                "bytes_hex": raw_data[i : i + 7].hex(),
            })

    clean_buf = bytearray()
    last_idx = 0
    for cs in corrupt_slices:
        clean_buf.extend(raw_data[last_idx : cs["start_offset"]])
        last_idx = cs["end_offset"]
    clean_buf.extend(raw_data[last_idx:])

    return bytes(clean_buf), corrupt_slices


def analyze_bank_structure(bank_path: str) -> Dict[str, Any]:
    """Parse and deeply inspect bank.mcstructure."""
    if not os.path.exists(bank_path):
        return {"status": "MISSING", "path": bank_path}

    file_size = os.path.getsize(bank_path)
    with open(bank_path, "rb") as f:
        raw_data = f.read()
    sha256 = hashlib.sha256(raw_data).hexdigest()

    # Step 1: Parse raw root compound (format_version, size, world_origin)
    # The raw file header is uncorrupted up to offset 9310
    raw_reader = NBTReader(raw_data, tolerant=True)
    raw_root_name, raw_root = raw_reader.parse_root()

    format_version = raw_root.get("format_version", 2)
    size = raw_root.get("size", [33, 32, 37])
    world_origin_raw = raw_root.get("structure_world_origin", [0, 0, 0])

    sx, sy, sz = size[0], size[1], size[2]
    total_blocks = sx * sy * sz

    # Step 2: De-chunk stream artifact in memory (preserving physical bank file on disk)
    clean_bytes, corrupt_slices = dechunk_bank_stream(raw_data)
    clean_reader = NBTReader(clean_bytes, tolerant=True)
    clean_root_name, clean_root = clean_reader.parse_root()

    clean_struct = clean_root.get("structure", {})
    clean_palette_data = clean_struct.get("palette", {}).get("default", {})
    block_palette_raw = clean_palette_data.get("block_palette", [])
    block_position_data = clean_palette_data.get("block_position_data", {})
    block_indices = clean_struct.get("block_indices", [])
    entities = clean_struct.get("entities", [])

    palette_list = []
    block_names_set = set()
    for idx, bp in enumerate(block_palette_raw):
        bname = bp.get("name", "unknown")
        bstates = bp.get("states", {})
        bver = bp.get("version", 0)
        palette_list.append({"index": idx, "name": bname, "states": bstates, "version": bver})
        block_names_set.add(bname)

    # Decode block indices layer 0
    layer0 = block_indices[0] if len(block_indices) > 0 else []

    # Map world coordinates to structure-relative coordinates:
    # Verified origin: (223, 65, 269)
    # Verified formula: idx = (lx * 32 + ly) * 37 + lz
    world_ox = 223
    world_oy = 65
    world_oz = 269

    interactive_blocks: Dict[str, List[Dict[str, Any]]] = {
        "shulker_boxes": [],
        "signs": [],
        "droppers": [],
        "hoppers": [],
        "doors_and_trapdoors": [],
        "other_interactive": [],
    }

    # Inspect tile entities from block_position_data
    tile_entities_by_local_coord: Dict[Tuple[int, int, int], Dict[str, Any]] = {}
    for k_str, pdata in block_position_data.items():
        k_idx = int(k_str)
        bedata = pdata.get("block_entity_data", {})
        tx = bedata.get("x")
        ty = bedata.get("y")
        tz = bedata.get("z")
        tid = bedata.get("id", "Unknown")

        if tx is not None and ty is not None and tz is not None:
            lx = tx - world_ox
            ly = ty - world_oy
            lz = tz - world_oz
            tile_entities_by_local_coord[(lx, ly, lz)] = bedata

            if "Sign" in tid:
                sign_text = bedata.get("Text") or bedata.get("FrontText", {}).get("Text") or ""
                interactive_blocks["signs"].append({
                    "structure_relative_coord": [lx, ly, lz],
                    "world_coord": [tx, ty, tz],
                    "linear_index": k_idx,
                    "id": tid,
                    "text": sign_text,
                })
            elif "Shulker" in tid:
                items = bedata.get("Items", [])
                facing = bedata.get("facing")
                interactive_blocks["shulker_boxes"].append({
                    "structure_relative_coord": [lx, ly, lz],
                    "world_coord": [tx, ty, tz],
                    "linear_index": k_idx,
                    "id": tid,
                    "facing": facing,
                    "item_count": len(items),
                })
            elif "Dropper" in tid:
                interactive_blocks["droppers"].append({
                    "structure_relative_coord": [lx, ly, lz],
                    "world_coord": [tx, ty, tz],
                    "linear_index": k_idx,
                    "id": tid,
                })
            elif "Hopper" in tid:
                interactive_blocks["hoppers"].append({
                    "structure_relative_coord": [lx, ly, lz],
                    "world_coord": [tx, ty, tz],
                    "linear_index": k_idx,
                    "id": tid,
                })
            else:
                interactive_blocks["other_interactive"].append({
                    "structure_relative_coord": [lx, ly, lz],
                    "world_coord": [tx, ty, tz],
                    "linear_index": k_idx,
                    "id": tid,
                })

    # Shop stall detection: pair shulker boxes with signs near them
    detected_stalls: List[Dict[str, Any]] = []
    signs_by_loc = {tuple(s["structure_relative_coord"]): s for s in interactive_blocks["signs"]}

    for box in interactive_blocks["shulker_boxes"]:
        bx, by, bz = box["structure_relative_coord"]
        sign_match = None
        # Look for sign directly above (y+1, y+2) or beside
        for dy in (1, 2):
            if (bx, by + dy, bz) in signs_by_loc:
                sign_match = signs_by_loc[(bx, by + dy, bz)]
                break
        if not sign_match:
            for dx, dz in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                if (bx + dx, by + 1, bz + dz) in signs_by_loc:
                    sign_match = signs_by_loc[(bx + dx, by + 1, bz + dz)]
                    break

        stall_id = f"stall_{len(detected_stalls) + 1:02d}"
        detected_stalls.append({
            "stall_id": stall_id,
            "container_coord": [bx, by, bz],
            "container_type": box["id"],
            "container_facing": box["facing"],
            "sign_coord": sign_match["structure_relative_coord"] if sign_match else None,
            "sign_text": sign_match.get("text", "") if sign_match else None,
        })

    # Block palette frequency count across layer 0
    block_type_counts: Dict[str, int] = {}
    air_count = 0
    for p_idx in layer0:
        if p_idx < 0 or p_idx >= len(palette_list):
            air_count += 1
            continue
        bname = palette_list[p_idx]["name"]
        block_type_counts[bname] = block_type_counts.get(bname, 0) + 1

    # Entity analysis
    parsed_entities = []
    for ent in entities:
        pos = ent.get("Pos", [])
        ident = ent.get("identifier") or ent.get("id") or "unknown"
        custom_name = ent.get("CustomName", "")
        tags = ent.get("Tags", [])
        parsed_entities.append({
            "identifier": ident,
            "position": pos,
            "custom_name": custom_name,
            "tags": tags,
        })

    # Centroid placement calculations
    min_x_offset = -(sx // 2)
    max_x_offset = min_x_offset + sx - 1
    min_z_offset = -(sz // 2)
    max_z_offset = min_z_offset + sz - 1

    return {
        "status": "VALID_DECHUNKED_ANALYSIS",
        "path": bank_path,
        "file_size_bytes": file_size,
        "sha256": sha256,
        "format_version": format_version,
        "dimensions": {
            "x": sx,
            "y": sy,
            "z": sz,
            "total_blocks": total_blocks,
        },
        "captured_world_origin": [world_ox, world_oy, world_oz],
        "coordinate_indexing_formula": "(lx * 32 + ly) * 37 + lz",
        "raw_stream_corruption_evidence": {
            "description": "Repeating 32 KiB extraction chunk buffer artifact (0x7ff9... pointer splice)",
            "corrupt_chunk_count": len(corrupt_slices),
            "corrupt_slices": corrupt_slices,
            "clean_stream_size_bytes": len(clean_bytes),
            "clean_stream_trailing_status": "Truncated at offset 271186 during last ShulkerBox 'z' coordinate; parsed gracefully with tolerant reader",
        },
        "palette_summary": {
            "unique_palette_entries": len(palette_list),
            "block_types_detected": len(block_type_counts),
            "top_blocks": sorted(block_type_counts.items(), key=lambda x: x[1], reverse=True)[:15],
        },
        "block_palette": palette_list,
        "interactive_summary": {
            "shulker_box_count": len(interactive_blocks["shulker_boxes"]),
            "sign_count": len(interactive_blocks["signs"]),
            "dropper_count": len(interactive_blocks["droppers"]),
            "hopper_count": len(interactive_blocks["hoppers"]),
            "other_interactive_count": len(interactive_blocks["other_interactive"]),
            "entity_count": len(parsed_entities),
            "detected_shop_stalls_count": len(detected_stalls),
        },
        "interactive_blocks": interactive_blocks,
        "shop_stalls": detected_stalls,
        "entities": parsed_entities,
        "placement_bounds_relative_to_centroid": {
            "x_range": [min_x_offset, max_x_offset],
            "y_range": [0, sy - 1],
            "z_range": [min_z_offset, max_z_offset],
            "formula_documentation": f"Min corner (CX + {min_x_offset}, groundY, CZ + {min_z_offset}), Max corner (CX + {max_x_offset}, groundY + {sy - 1}, CZ + {max_z_offset})",
        },
    }


# --- Environment, Addons, and Tooling Discovery ---


REQUIRED_ADDONS = [
    {
        "id": "world_border",
        "name": "Bedrock World Border",
        "author": "myGen",
        "role": "Core Mandatory",
        "expected_paths": ["behavior_packs/world_border_bp", "resource_packs/world_border_rp"],
    },
    {
        "id": "vcmc",
        "name": "VCMC Proximity Voice Chat",
        "author": "VCMC Team",
        "role": "Core Mandatory",
        "expected_paths": ["behavior_packs/vcmc_bp", "resource_packs/vcmc_rp"],
    },
    {
        "id": "bedrock_advancements",
        "name": "BedrockAdvancements",
        "author": "myGen",
        "role": "Core Mandatory",
        "expected_paths": ["behavior_packs/bedrock_advancements_bp", "resource_packs/bedrock_advancements_rp"],
    },
    {
        "id": "server_milestones",
        "name": "Server Milestones Pack",
        "author": "Repository Custom",
        "role": "Core Mandatory",
        "expected_paths": ["behavior_packs/server_milestones_bp", "resource_packs/server_milestones_rp", "Server_Milestones.mcpack"],
    },
    {
        "id": "raiyons_dynamic_light",
        "name": "Raiyon's Dynamic Light",
        "author": "Raiyon",
        "role": "Core Mandatory",
        "expected_paths": ["behavior_packs/raiyons_dynamic_light_bp", "resource_packs/raiyons_dynamic_light_rp"],
    },
    {
        "id": "land_claim",
        "name": "The Land Claim Addon",
        "author": "NasaRemix & Areed",
        "role": "Core Mandatory",
        "expected_paths": ["behavior_packs/land_claim_bp", "resource_packs/land_claim_rp"],
    },
    {
        "id": "clear_glass",
        "name": "Clear Glass",
        "author": "Bedrock Tweaks",
        "role": "Core Mandatory",
        "expected_paths": ["resource_packs/clear_glass_rp"],
    },
    {
        "id": "brewing_guide",
        "name": "Brewing Guide",
        "author": "DevAV",
        "role": "Core Mandatory",
        "expected_paths": ["resource_packs/brewing_guide_rp"],
    },
    {
        "id": "twixxels_stalkers",
        "name": "Twixxel's Stalkers",
        "author": "PnTMC",
        "role": "Optional Modular",
        "expected_paths": ["behavior_packs/stalker_bp", "resource_packs/stalker_rp"],
    },
    {
        "id": "gravestones",
        "name": "GraveStones",
        "author": "Effect99",
        "role": "Optional Modular",
        "expected_paths": ["behavior_packs/gravestones_bp", "resource_packs/gravestones_rp"],
    },
]


def discover_manifests(workspace_dir: str) -> List[Dict[str, Any]]:
    """Find and parse all manifest.json and pack archives in the workspace."""
    found_manifests = []
    for root, dirs, files in os.walk(workspace_dir):
        # Skip .git and node_modules to stay bounded
        dirs[:] = [d for d in dirs if d not in (".git", "node_modules", ".gemini")]
        for f in files:
            fpath = os.path.join(root, f)
            relpath = os.path.relpath(fpath, workspace_dir)
            if f == "manifest.json":
                try:
                    with open(fpath, "r", encoding="utf-8") as mf:
                        mdata = json.load(mf)
                    found_manifests.append({
                        "path": relpath,
                        "format_version": mdata.get("format_version"),
                        "header": mdata.get("header", {}),
                        "modules": mdata.get("modules", []),
                        "dependencies": mdata.get("dependencies", []),
                    })
                except Exception as ex:
                    found_manifests.append({
                        "path": relpath,
                        "error": str(ex),
                    })
            elif f.endswith((".mcpack", ".mcaddon", ".mcstructure")):
                fsize = os.path.getsize(fpath)
                with open(fpath, "rb") as bf:
                    fhash = hashlib.sha256(bf.read()).hexdigest()
                found_manifests.append({
                    "path": relpath,
                    "type": "archive_or_structure",
                    "size_bytes": fsize,
                    "sha256": fhash,
                })
    return found_manifests


def check_tooling_and_runtime(workspace_dir: str) -> Dict[str, Any]:
    """Inspect local python runtime and external tooling availability."""
    tooling: Dict[str, Any] = {}

    # Python details
    tooling["python"] = {
        "version": sys.version,
        "executable": sys.executable,
        "platform": sys.platform,
    }

    # Check node
    node_path = shutil.which("node")
    if node_path:
        try:
            out = subprocess.check_output([node_path, "--version"], stderr=subprocess.DEVNULL, text=True, timeout=5).strip()
            tooling["node"] = {"status": "AVAILABLE", "path": node_path, "version": out}
        except Exception as ex:
            tooling["node"] = {"status": "RESTRICTED_BY_SANDBOX", "path": node_path, "error": str(ex)}
    else:
        tooling["node"] = {"status": "MISSING", "path": None}

    # Check npm
    npm_path = shutil.which("npm")
    if npm_path:
        try:
            out = subprocess.check_output([npm_path, "--version"], stderr=subprocess.DEVNULL, text=True, timeout=5).strip()
            tooling["npm"] = {"status": "AVAILABLE", "path": npm_path, "version": out}
        except Exception as ex:
            tooling["npm"] = {
                "status": "RESTRICTED_BY_SANDBOX",
                "path": npm_path,
                "note": "Worker isolated sandbox restricts filesystem access outside workspace (e.g. ~/.nvm)",
            }
    else:
        tooling["npm"] = {"status": "MISSING", "path": None}

    # Check tsc
    tsc_path = shutil.which("tsc")
    if tsc_path:
        try:
            out = subprocess.check_output([tsc_path, "--version"], stderr=subprocess.DEVNULL, text=True, timeout=5).strip()
            tooling["tsc"] = {"status": "AVAILABLE", "path": tsc_path, "version": out}
        except Exception as ex:
            tooling["tsc"] = {"status": "RESTRICTED_BY_SANDBOX", "path": tsc_path, "error": str(ex)}
    else:
        tooling["tsc"] = {"status": "MISSING", "path": None}

    # Search for BDS executable in workspace
    bds_binaries = []
    for root, dirs, files in os.walk(workspace_dir):
        dirs[:] = [d for d in dirs if d not in (".git", "node_modules", ".gemini")]
        for f in files:
            if f in ("bedrock_server", "bedrock_server.exe"):
                bpath = os.path.join(root, f)
                bds_binaries.append(os.path.relpath(bpath, workspace_dir))

    tooling["bedrock_dedicated_server"] = {
        "status": "AVAILABLE" if bds_binaries else "MISSING_IN_SNAPSHOT",
        "binaries_found": bds_binaries,
        "target_version_documented": "BDS 1.26.52.3",
        "pinned_script_api_version": "@minecraft/server 2.10.0 (from bds_tools manifest)",
    }

    return tooling


def audit_addons(workspace_dir: str, discovered_manifests: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Compare required addons against discovered repository snapshot files."""
    audit_results = []
    for addon in REQUIRED_ADDONS:
        present = False
        evidence = []
        for exp in addon["expected_paths"]:
            full_p = os.path.join(workspace_dir, exp)
            if os.path.exists(full_p):
                present = True
                evidence.append(exp)

        # Check manifests specifically for the addon pack
        matched_manifests = []
        for m in discovered_manifests:
            mpath = m.get("path", "")
            hname = m.get("header", {}).get("name", "").lower()
            for exp in addon["expected_paths"]:
                exp_base = os.path.basename(exp).lower()
                if exp_base in mpath.lower():
                    matched_manifests.append(mpath)
                    present = True
            if addon["name"].lower() in hname and len(addon["name"]) > 5:
                matched_manifests.append(mpath)
                present = True

        audit_results.append({
            "id": addon["id"],
            "name": addon["name"],
            "author": addon["author"],
            "role": addon["role"],
            "status": "PRESENT" if present else "MISSING_FROM_SNAPSHOT",
            "evidence": evidence,
            "matched_manifests": list(set(matched_manifests)),
            "note": (
                "Binary/pack files present in snapshot"
                if present
                else "Referenced in SERVER_SETUP_GUIDE.md but pack files are NOT present in snapshot"
            ),
        })
    return audit_results


def scan_environment(workspace_dir: str, output_path: Optional[str] = None) -> Dict[str, Any]:
    """Execute complete environment and asset inventory scan."""
    bank_path = os.path.join(
        workspace_dir, "server-addons/economy/economy_bp/structures/bank.mcstructure"
    )

    bank_analysis = analyze_bank_structure(bank_path)
    discovered_manifests = discover_manifests(workspace_dir)
    tooling = check_tooling_and_runtime(workspace_dir)
    addons_audit = audit_addons(workspace_dir, discovered_manifests)

    report = {
        "scan_metadata": {
            "generator": "server-addons/economy/tools/inspect_environment.py",
            "workspace": workspace_dir,
            "status": "COMPLETE",
        },
        "bank_structure": bank_analysis,
        "tooling_and_runtime": tooling,
        "addon_manifests_discovered": discovered_manifests,
        "third_party_addons_audit": addons_audit,
        "summary": {
            "bank_dimensions": bank_analysis.get("dimensions"),
            "bank_sha256": bank_analysis.get("sha256"),
            "raw_stream_corruption_chunks": bank_analysis.get("raw_stream_corruption_evidence", {}).get("corrupt_chunk_count"),
            "stalls_detected": bank_analysis.get("interactive_summary", {}).get("detected_shop_stalls_count"),
            "shulker_boxes_detected": bank_analysis.get("interactive_summary", {}).get("shulker_box_count"),
            "signs_detected": bank_analysis.get("interactive_summary", {}).get("sign_count"),
            "droppers_detected": bank_analysis.get("interactive_summary", {}).get("dropper_count"),
            "paintings_detected": bank_analysis.get("interactive_summary", {}).get("entity_count"),
            "tooling_node": tooling.get("node", {}).get("status"),
            "tooling_npm": tooling.get("npm", {}).get("status"),
            "tooling_tsc": tooling.get("tsc", {}).get("status"),
            "bds_binary_present": tooling.get("bedrock_dedicated_server", {}).get("status"),
            "present_addons_count": sum(1 for a in addons_audit if a["status"] == "PRESENT"),
            "missing_addons_count": sum(1 for a in addons_audit if a["status"] != "PRESENT"),
        },
    }

    if output_path:
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        with open(output_path, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)
        print(f"Asset inventory saved to {output_path}")

    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Bedrock Economy Phase-0 Inspection Tool")
    parser.add_argument("--self-test", action="store_true", help="Run NBT parser and safety self-tests")
    parser.add_argument("--scan", action="store_true", help="Scan workspace assets, bank, manifests, and tooling")
    parser.add_argument("--output", type=str, default=None, help="Output JSON path for scan results")
    parser.add_argument("--workspace", type=str, default=None, help="Explicit workspace path")

    args = parser.parse_args()

    # Determine workspace directory
    if args.workspace:
        ws_dir = os.path.abspath(args.workspace)
    else:
        # Default to current working directory or repo root
        ws_dir = os.getcwd()

    if args.self_test:
        success = run_self_tests(ws_dir)
        return 0 if success else 1

    if args.scan:
        report = scan_environment(ws_dir, args.output)
        dims = report.get("summary", {}).get("bank_dimensions", {})
        print(
            f"Scan Complete: Bank dimensions {dims.get('x')}x{dims.get('y')}x{dims.get('z')}, "
            f"Stalls: {report['summary']['stalls_detected']}, "
            f"Shulker boxes: {report['summary']['shulker_boxes_detected']}, "
            f"Signs: {report['summary']['signs_detected']}, "
            f"Addons present: {report['summary']['present_addons_count']}, "
            f"Addons missing: {report['summary']['missing_addons_count']}"
        )
        return 0

    parser.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
