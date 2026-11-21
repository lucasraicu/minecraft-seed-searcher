#!/usr/bin/env python3
"""Bounded typed little-endian NBT codec. No asset qualification is implied."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import struct
import sys
from typing import Any, Dict, List, Optional, Tuple

# Little-Endian NBT Tag Types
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
    0: "TAG_End",
    1: "TAG_Byte",
    2: "TAG_Short",
    3: "TAG_Int",
    4: "TAG_Long",
    5: "TAG_Float",
    6: "TAG_Double",
    7: "TAG_Byte_Array",
    8: "TAG_String",
    9: "TAG_List",
    10: "TAG_Compound",
    11: "TAG_Int_Array",
    12: "TAG_Long_Array",
}

# Strict bounds for safety
MAX_DEPTH = 256
MAX_STRING_LEN = 65535
MAX_LIST_LEN = 1_000_000
MAX_ARRAY_LEN = 1_000_000
MAX_COMPOUND_KEYS = 100_000
MAX_FILE_SIZE = 32 * 1024 * 1024

# Bank Structure Constants
RAW_EXPECTED_SIZE = 271242
RAW_EXPECTED_SHA256 = "6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3"
SPLICE_OFFSETS = [9310, 42078, 74846, 107614, 140382, 173150, 205918, 238686]
SPLICE_LEN = 7
SPLICE_SUFFIX = b"\xf9\x7f\x03"
CHUNK_INTERVAL = 32768
CLEAN_DECHUNKED_SIZE = 271186
CLEAN_DECHUNKED_SHA256 = "4d68815f17cd74b664436cdf4da0cadfbeffb1402ff92fb585569a4e5a0f365e"
PROVEN_TAIL = b"\x01\x00z\x22\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00"
CANDIDATE_SIZE = 271200
CANDIDATE_SHA256 = "07522b7f5ed40d7b29f5ef5ce0c8c9f857f9206fa7672714d79250dcd6502959"

BANK_DIMENSIONS = (33, 32, 37)  # sx, sy, sz
WORLD_ORIGIN = (223, 65, 269)   # ox, oy, oz


class NBTError(Exception):
    """Base exception for all NBT errors."""


class NBTTruncationError(NBTError):
    """Raised when the byte stream terminates unexpectedly."""


class NBTBoundsError(NBTError):
    """Raised when recursion depth or collection length exceeds bounds."""


class NBTFormatError(NBTError):
    """Raised when tag type, format, or stream termination is invalid."""


class NBTReader:
    """Strict Little-Endian NBT parser with bounds and truncation enforcement."""

    def __init__(self, data: bytes, max_depth: int = MAX_DEPTH, tolerant: bool = False) -> None:
        if len(data) > MAX_FILE_SIZE:
            raise NBTBoundsError(f"Data size {len(data)} exceeds MAX_FILE_SIZE {MAX_FILE_SIZE}")
        self.data = data
        self.offset = 0
        self.length = len(data)
        self.max_depth = max_depth
        self.tolerant = tolerant

    def _ensure(self, n: int) -> None:
        if self.offset + n > self.length:
            raise NBTTruncationError(
                f"Unexpected EOF at offset {self.offset}: needed {n} bytes, "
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
            raise NBTBoundsError(f"Byte array length {count} exceeds MAX_ARRAY_LEN")
        self._ensure(count)
        val = self.data[self.offset : self.offset + count]
        self.offset += count
        return val

    def read_string(self) -> str:
        slen = self.read_ushort()
        if slen > MAX_STRING_LEN:
            raise NBTBoundsError(f"String length {slen} exceeds MAX_STRING_LEN")
        self._ensure(slen)
        raw = self.data[self.offset : self.offset + slen]
        self.offset += slen
        return raw.decode("utf-8", errors="strict")

    def read_list(self, depth: int) -> Tuple[int, List[Any]]:
        if depth > self.max_depth:
            raise NBTBoundsError(f"Nesting depth {depth} exceeds max_depth {self.max_depth}")
        item_type = self.read_ubyte()
        if item_type < 0 or item_type > 12:
            raise NBTFormatError(f"Invalid list item type: {item_type}")
        count = self.read_int()
        if count < 0:
            raise NBTFormatError(f"Negative list length: {count}")
        if count > MAX_LIST_LEN:
            raise NBTBoundsError(f"List length {count} exceeds MAX_LIST_LEN")
        items = []
        for _ in range(count):
            items.append(self.read_payload(item_type, depth + 1))
        return item_type, items

    def read_compound(self, depth: int) -> Dict[str, Tuple[int, Any]]:
        if depth > self.max_depth:
            raise NBTBoundsError(f"Nesting depth {depth} exceeds max_depth {self.max_depth}")
        res: Dict[str, Tuple[int, Any]] = {}
        keys = 0
        while True:
            if self.offset >= self.length:
                if self.tolerant:
                    break
                raise NBTTruncationError(f"Unexpected EOF in compound at offset {self.offset}")
            tag_type = self.read_ubyte()
            if tag_type == TAG_END:
                break
            if tag_type < 1 or tag_type > 12:
                if self.tolerant:
                    break
                raise NBTFormatError(
                    f"Invalid tag type {tag_type} in compound at offset {self.offset - 1}"
                )
            try:
                name = self.read_string()
                if name in res:
                    raise NBTFormatError(f"Duplicate compound key: {name}")
                val = self.read_payload(tag_type, depth + 1)
                res[name] = (tag_type, val)
            except NBTTruncationError:
                if self.tolerant:
                    break
                raise
            keys += 1
            if keys > MAX_COMPOUND_KEYS:
                raise NBTBoundsError(f"Compound keys count exceeded {MAX_COMPOUND_KEYS}")
        return res

    def read_int_array(self) -> List[int]:
        count = self.read_int()
        if count < 0:
            raise NBTFormatError(f"Negative int array length: {count}")
        if count > MAX_ARRAY_LEN:
            raise NBTBoundsError(f"Int array length {count} exceeds MAX_ARRAY_LEN")
        self._ensure(count * 4)
        vals = list(
            struct.unpack(f"<{count}i", self.data[self.offset : self.offset + count * 4])
        )
        self.offset += count * 4
        return vals

    def read_long_array(self) -> List[int]:
        count = self.read_int()
        if count < 0:
            raise NBTFormatError(f"Negative long array length: {count}")
        if count > MAX_ARRAY_LEN:
            raise NBTBoundsError(f"Long array length {count} exceeds MAX_ARRAY_LEN")
        self._ensure(count * 8)
        vals = list(
            struct.unpack(f"<{count}q", self.data[self.offset : self.offset + count * 8])
        )
        self.offset += count * 8
        return vals

    def read_payload(self, tag_type: int, depth: int) -> Any:
        if tag_type == TAG_BYTE: return self.read_byte()
        if tag_type == TAG_SHORT: return self.read_short()
        if tag_type == TAG_INT: return self.read_int()
        if tag_type == TAG_LONG: return self.read_long()
        if tag_type == TAG_FLOAT: return self.read_float()
        if tag_type == TAG_DOUBLE: return self.read_double()
        if tag_type == TAG_BYTE_ARRAY: return self.read_byte_array()
        if tag_type == TAG_STRING: return self.read_string()
        if tag_type == TAG_LIST: return self.read_list(depth)
        if tag_type == TAG_COMPOUND: return self.read_compound(depth)
        if tag_type == TAG_INT_ARRAY: return self.read_int_array()
        if tag_type == TAG_LONG_ARRAY: return self.read_long_array()
        raise NBTFormatError(f"Unsupported tag type: {tag_type}")

    def parse_root(self, strict_eof: bool = True) -> Tuple[str, Dict[str, Tuple[int, Any]]]:
        if self.length < 3:
            raise NBTTruncationError("Data too short to contain root compound")
        tag_type = self.read_ubyte()
        if tag_type != TAG_COMPOUND:
            raise NBTFormatError(f"Expected root TAG_Compound (10), got {tag_type}")
        name = self.read_string()
        payload = self.read_compound(depth=0)
        if strict_eof and self.offset != self.length:
            raise NBTFormatError(
                f"Unconsumed trailing bytes: {self.length - self.offset} bytes remain after root compound"
            )
        return name, payload


class NBTWriter:
    """Strict Little-Endian NBT serializer preserving types and explicit width."""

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

    def to_bytes(self, root_name: str, root_compound: Dict[str, Tuple[int, Any]]) -> bytes:
        self.buf = io.BytesIO()
        self.write_tag(TAG_COMPOUND, root_name, root_compound)
        return self.buf.getvalue()


def compound_get(comp: Dict[str, Tuple[int, Any]], key: str, default: Any = None) -> Any:
    if key in comp:
        return comp[key][1]
    return default


