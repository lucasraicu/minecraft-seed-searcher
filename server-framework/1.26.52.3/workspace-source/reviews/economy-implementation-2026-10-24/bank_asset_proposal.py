import argparse
import hashlib
import io
import json
import os
import struct
import sys
from typing import Any, Dict, List, Optional, Tuple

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
    0: "TAG_End", 1: "TAG_Byte", 2: "TAG_Short", 3: "TAG_Int",
    4: "TAG_Long", 5: "TAG_Float", 6: "TAG_Double", 7: "TAG_Byte_Array",
    8: "TAG_String", 9: "TAG_List", 10: "TAG_Compound",
    11: "TAG_Int_Array", 12: "TAG_Long_Array"
}

MAX_DEPTH = 512
MAX_STRING_LEN = 32767
MAX_LIST_LEN = 1000000
MAX_ARRAY_LEN = 1000000
MAX_COMPOUND_KEYS = 100000
MAX_FILE_SIZE = 16 * 1024 * 1024

EXPECTED_HASH = "6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3"
EXPECTED_SIZE = 271242
CHUNK_SIZE = 32768
SPLICE_LEN = 7
SPLICE_SUFFIX = b"\xf9\x7f\x03"
EXPECTED_SPLICE_COUNT = 8

class NBTError(Exception):
    """Base exception for NBT parsing and serialization errors."""

class NBTTruncationError(NBTError):
    """Raised when data ends unexpectedly before a tag or length is fully read."""

class NBTBoundsError(NBTError):
    """Raised when depth, string length, or array count exceeds safety limits."""

class NBTFormatError(NBTError):
    """Raised when tag type, structure, or EOF consumption is invalid."""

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
        return raw.decode("utf-8", errors="replace")

    def read_list(self, depth: int) -> Tuple[int, List[Any]]:
        if depth > self.max_depth:
            raise NBTBoundsError(f"Depth {depth} exceeds max_depth {self.max_depth}")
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
            raise NBTBoundsError(f"Depth {depth} exceeds max_depth {self.max_depth}")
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
                raise NBTFormatError(f"Invalid tag type {tag_type} in compound at offset {self.offset - 1}")
            try:
                name = self.read_string()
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
        vals = list(struct.unpack(f"<{count}i", self.data[self.offset : self.offset + count * 4]))
        self.offset += count * 4
        return vals

    def read_long_array(self) -> List[int]:
        count = self.read_int()
        if count < 0:
            raise NBTFormatError(f"Negative long array length: {count}")
        if count > MAX_ARRAY_LEN:
            raise NBTBoundsError(f"Long array length {count} exceeds MAX_ARRAY_LEN")
        self._ensure(count * 8)
        vals = list(struct.unpack(f"<{count}q", self.data[self.offset : self.offset + count * 8]))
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
    """Strict Little-Endian NBT serializer preserving tag width and structure."""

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

def validate_and_dechunk(raw_data: bytes) -> Tuple[bytes, List[Dict[str, Any]]]:
    """Verify exact 32 KiB chunk geometry and strip 8 x 7-byte extraction splices."""
    expected_offsets = [k * CHUNK_SIZE + (k - 1) * SPLICE_LEN for k in range(1, EXPECTED_SPLICE_COUNT + 1)]
    occurrences = []
    for i in range(len(raw_data) - 6):
        if raw_data[i + 4 : i + 7] == SPLICE_SUFFIX:
            occurrences.append(i)

    if len(occurrences) != EXPECTED_SPLICE_COUNT:
        raise NBTFormatError(
            f"Expected exactly {EXPECTED_SPLICE_COUNT} splices matching suffix, found {len(occurrences)}"
        )
    if occurrences != expected_offsets:
        raise NBTFormatError(
            f"Splice offsets do not match 32 KiB chunk geometry: found {occurrences}, expected {expected_offsets}"
        )

    clean = bytearray()
    last = 0
    records = []
    for off in expected_offsets:
        s_bytes = raw_data[off : off + SPLICE_LEN]
        records.append({
            "start_offset": off,
            "end_offset": off + SPLICE_LEN,
            "bytes_hex": s_bytes.hex(),
            "geometry_verified": True,
        })
        clean.extend(raw_data[last:off])
        last = off + SPLICE_LEN
    clean.extend(raw_data[last:])
    return bytes(clean), records

INDEX_FORMULAS = {
    "xyz": lambda x, y, z, sx, sy, sz: (x * sy + y) * sz + z,
    "xzy": lambda x, y, z, sx, sy, sz: (x * sz + z) * sy + y,
    "yxz": lambda x, y, z, sx, sy, sz: (y * sx + x) * sz + z,
    "yzx": lambda x, y, z, sx, sy, sz: (y * sz + z) * sx + x,
    "zxy": lambda x, y, z, sx, sy, sz: (z * sx + x) * sy + y,
    "zyx": lambda x, y, z, sx, sy, sz: (z * sy + y) * sx + x,
}

def invert_index(idx: int, form: str, sx: int, sy: int, sz: int) -> Tuple[int, int, int]:
    if form == "xyz":
        rem, z = divmod(idx, sz)
        x, y = divmod(rem, sy)
        return x, y, z
    if form == "xzy":
        rem, y = divmod(idx, sy)
        x, z = divmod(rem, sz)
        return x, y, z
    if form == "yzx":
        rem, x = divmod(idx, sx)
        y, z = divmod(rem, sz)
        return x, y, z
    if form == "zyx":
        rem, x = divmod(idx, sx)
        z, y = divmod(rem, sy)
        return x, y, z
    raise ValueError(f"Unsupported formula: {form}")

def validate_structure_schema(root_compound: Dict[str, Tuple[int, Any]]) -> Dict[str, Any]:
    """Strict schema validation of Bedrock mcstructure."""
    fmt = compound_get(root_compound, "format_version")
    if fmt is None or not isinstance(fmt, int):
        raise NBTFormatError("Missing or invalid format_version")

    size_tag = root_compound.get("size")
    if not size_tag or size_tag[0] != TAG_LIST:
        raise NBTFormatError("Missing size tag or not TAG_List")
    _, size_list = size_tag[1]
    if len(size_list) != 3:
        raise NBTFormatError(f"Size list must have 3 elements, got {len(size_list)}")
    sx, sy, sz = size_list
    total_blocks = sx * sy * sz

    structure = compound_get(root_compound, "structure")
    if not isinstance(structure, dict):
        raise NBTFormatError("Missing structure compound")

    indices_tag = structure.get("block_indices")
    if not indices_tag or indices_tag[0] != TAG_LIST:
        raise NBTFormatError("Missing block_indices tag or not TAG_List")
    _, layers = indices_tag[1]
    if len(layers) < 1:
        raise NBTFormatError(f"block_indices must have at least 1 layer, got {len(layers)}")
    for i, (_, layer) in enumerate(layers):
        if len(layer) != total_blocks:
            raise NBTFormatError(f"Layer {i} has {len(layer)} indices, expected {total_blocks}")

    palette = compound_get(structure, "palette")
    if not isinstance(palette, dict):
        raise NBTFormatError("Missing palette compound")
    default_palette = compound_get(palette, "default")
    if not isinstance(default_palette, dict):
        raise NBTFormatError("Missing default palette compound")
    block_palette_tag = default_palette.get("block_palette")
    if not block_palette_tag or block_palette_tag[0] != TAG_LIST:
        raise NBTFormatError("Missing block_palette tag")
    _, block_palette = block_palette_tag[1]
    palette_len = len(block_palette)

    for i, (_, layer) in enumerate(layers):
        for idx in layer:
            if idx < -1 or idx >= palette_len:
                raise NBTFormatError(f"Block index {idx} out of palette range [-1, {palette_len-1}]")

    entities_tag = structure.get("entities")
    entities_count = 0
    if entities_tag and entities_tag[0] == TAG_LIST:
        _, entities_list = entities_tag[1]
        entities_count = len(entities_list)
        for ent in entities_list:
            if isinstance(ent, dict):
                pos = compound_get(ent, "Pos")
                if pos and isinstance(pos, tuple) and len(pos[1]) == 3:
                    px, py, pz = pos[1]
                    if not (-5 <= px <= sx + 5 and -5 <= py <= sy + 5 and -5 <= pz <= sz + 5):
                        raise NBTFormatError(f"Entity pos ({px}, {py}, {pz}) outside bounds")

    bpd = compound_get(default_palette, "block_position_data")
    if not isinstance(bpd, dict):
        raise NBTFormatError("Missing block_position_data compound")

    shulker_count = 0
    sign_count = 0
    for k_str, (_, be_wrap) in bpd.items():
        be = compound_get(be_wrap, "block_entity_data") if isinstance(be_wrap, dict) and "block_entity_data" in be_wrap else be_wrap
        be_id = compound_get(be, "id", "")
        if "shulker" in be_id.lower():
            shulker_count += 1
        elif "sign" in be_id.lower():
            sign_count += 1

    return {
        "format_version": fmt,
        "size": [sx, sy, sz],
        "total_blocks": total_blocks,
        "layer_count": len(layers),
        "palette_count": palette_len,
        "entities_count": entities_count,
        "block_entities_count": len(bpd),
        "shulkers_count": shulker_count,
        "signs_count": sign_count,
    }

def extract_layout(root_compound: Dict[str, Tuple[int, Any]]) -> Dict[str, Any]:
    structure = compound_get(root_compound, "structure", {})
    palette = compound_get(structure, "palette", {})
    default_pal = compound_get(palette, "default", {})
    bpd = compound_get(default_pal, "block_position_data", {})
    _, size_list = root_compound.get("size", (0, [0, 0, 0]))[1]

    containers = []
    signs = []
    for k_str, (_, be_wrap) in sorted(bpd.items(), key=lambda kv: int(kv[0])):
        be = compound_get(be_wrap, "block_entity_data") if isinstance(be_wrap, dict) and "block_entity_data" in be_wrap else be_wrap
        be_id = compound_get(be, "id", "")
        x = compound_get(be, "x")
        y = compound_get(be, "y")
        z = compound_get(be, "z")
        pos = [x, y, z]

        be_id_l = be_id.lower()
        if any(c in be_id_l for c in ("shulker", "chest", "barrel", "hopper", "dispenser", "dropper")):
            items = compound_get(be, "Items")
            item_count = len(items[1]) if items and isinstance(items, tuple) else 0
            custom_name = compound_get(be, "CustomName", "")
            containers.append({
                "index": int(k_str),
                "id": be_id,
                "pos": pos,
                "custom_name": custom_name,
                "item_count": item_count,
            })
        elif "sign" in be_id_l:
            text = compound_get(be, "Text", "")
            if not text:
                text_lines = [compound_get(be, f"Text{i}", "") for i in range(1, 5)]
                text = "\n".join([line for line in text_lines if line])
            signs.append({
                "index": int(k_str),
                "id": be_id,
                "pos": pos,
                "text": text,
            })

    return {
        "dimensions": {"x": size_list[0], "y": size_list[1], "z": size_list[2]},
        "summary": {
            "total_containers": len(containers),
            "total_signs": len(signs),
            "total_block_entities": len(bpd),
        },
        "containers": containers,
        "signs": signs,
    }

def run_self_tests() -> bool:
    print("[TEST] Running strict NBT roundtrip tests...")
    writer = NBTWriter()
    test_compound = {
        "byte_val": (TAG_BYTE, 42),
        "short_val": (TAG_SHORT, 1000),
        "int_val": (TAG_INT, 123456),
        "long_val": (TAG_LONG, 9876543210),
        "float_val": (TAG_FLOAT, 3.14159),
        "double_val": (TAG_DOUBLE, 2.718281828459),
        "string_val": (TAG_STRING, "Bank Vault Test"),
        "byte_arr": (TAG_BYTE_ARRAY, b"\x01\x02\x03\x04"),
        "int_arr": (TAG_INT_ARRAY, [10, 20, 30]),
        "long_arr": (TAG_LONG_ARRAY, [100, 200, 300]),
        "list_val": (TAG_LIST, (TAG_INT, [1, 2, 3])),
        "nested": (TAG_COMPOUND, {"inner_str": (TAG_STRING, "nested_val")}),
    }
    raw = writer.to_bytes("", test_compound)
    reader = NBTReader(raw, tolerant=False)
    name, parsed = reader.parse_root(strict_eof=True)
    assert name == ""
    assert compound_get(parsed, "byte_val") == 42
    assert compound_get(parsed, "int_val") == 123456
    assert compound_get(parsed, "string_val") == "Bank Vault Test"
    assert compound_get(parsed, "int_arr") == [10, 20, 30]
    inner = compound_get(parsed, "nested")
    assert compound_get(inner, "inner_str") == "nested_val"

    print("[TEST] Running bounds and safety tests...")
    try:
        deep = {"a": (TAG_COMPOUND, {})}
        curr = deep["a"][1]
        for _ in range(MAX_DEPTH + 10):
            curr["a"] = (TAG_COMPOUND, {})
            curr = curr["a"][1]
        b = writer.to_bytes("", deep)
        NBTReader(b, max_depth=MAX_DEPTH).parse_root()
        assert False, "Should have raised NBTBoundsError for depth"
    except NBTBoundsError:
        pass

    print("[TEST] Running prefix truncation tests...")
    for cut in [1, 5, len(raw) - 1, len(raw) - 5]:
        try:
            NBTReader(raw[:cut], tolerant=False).parse_root(strict_eof=True)
            assert False, f"Should have raised NBTTruncationError for cut at {cut}"
        except NBTTruncationError:
            pass

    print("[TEST] Running strict EOF consumption tests...")
    try:
        junk_raw = raw + b"\x00\x00\x00"
        NBTReader(junk_raw, tolerant=False).parse_root(strict_eof=True)
        assert False, "Should have raised NBTFormatError for unconsumed trailing bytes"
    except NBTFormatError:
        pass

    print("[TEST] Running splice geometry validation tests...")
    chunk = b"\xaa" * CHUNK_SIZE
    splice = b"\x00\x01\x02\x03\xf9\x7f\x03"
    synth_corrupt = bytearray()
    for _ in range(8):
        synth_corrupt.extend(chunk)
        synth_corrupt.extend(splice)
    synth_corrupt.extend(b"\xbb" * 1024)
    dechunked, records = validate_and_dechunk(bytes(synth_corrupt))
    assert len(records) == 8
    assert len(dechunked) == 8 * CHUNK_SIZE + 1024

    misaligned = bytearray(synth_corrupt)
    misaligned[CHUNK_SIZE + 10 : CHUNK_SIZE + 17] = splice
    try:
        validate_and_dechunk(bytes(misaligned))
        assert False, "Should have rejected rogue splice"
    except NBTFormatError:
        pass

    print("[TEST] Running coordinate derivation and bijection tests...")
    sx, sy, sz = 33, 32, 37
    for form in ["xyz", "xzy"]:
        for test_x in [0, 16, 32]:
            for test_y in [0, 15, 31]:
                for test_z in [0, 18, 36]:
                    idx = INDEX_FORMULAS[form](test_x, test_y, test_z, sx, sy, sz)
                    rx, ry, rz = invert_index(idx, form, sx, sy, sz)
                    assert (rx, ry, rz) == (test_x, test_y, test_z), f"Failed bijection for {form}"

    print("[TEST] All self-tests passed successfully.")
    return True

def process_bank_asset(
    input_path: str,
    prepare_candidate: bool,
    output_path: Optional[str] = None,
    layout_path: Optional[str] = None,
    report_path: Optional[str] = None,
) -> Dict[str, Any]:
    report: Dict[str, Any] = {
        "status": "BLOCKED",
        "input_path": input_path,
        "input_hash_verified": False,
        "splice_geometry_verified": False,
        "candidate_prepared": False,
        "errors": [],
    }

    if not os.path.exists(input_path):
        err = f"Input asset {input_path} not found"
        report["errors"].append(err)
        if report_path:
            os.makedirs(os.path.dirname(report_path) or ".", exist_ok=True)
            with open(report_path, "w", encoding="utf-8") as f:
                json.dump(report, f, indent=2)
        print(f"[FAIL] {err}")
        return report

    with open(input_path, "rb") as f:
        raw_data = f.read()

    actual_hash = hashlib.sha256(raw_data).hexdigest()
    report["actual_hash"] = actual_hash
    report["actual_size"] = len(raw_data)

    if actual_hash != EXPECTED_HASH or len(raw_data) != EXPECTED_SIZE:
        err = f"Input hash/size mismatch: expected {EXPECTED_HASH} ({EXPECTED_SIZE}b), got {actual_hash} ({len(raw_data)}b)"
        report["errors"].append(err)
        if report_path:
            os.makedirs(os.path.dirname(report_path) or ".", exist_ok=True)
            with open(report_path, "w", encoding="utf-8") as f:
                json.dump(report, f, indent=2)
        print(f"[FAIL] {err}")
        return report

    report["input_hash_verified"] = True

    try:
        clean_bytes, splice_records = validate_and_dechunk(raw_data)
        report["splice_geometry_verified"] = True
        report["splice_records"] = splice_records
    except NBTFormatError as e:
        report["errors"].append(f"Splice geometry check failed: {e}")
        if report_path:
            os.makedirs(os.path.dirname(report_path) or ".", exist_ok=True)
            with open(report_path, "w", encoding="utf-8") as f:
                json.dump(report, f, indent=2)
        print(f"[FAIL] {e}")
        return report

    try:
        tol_reader = NBTReader(clean_bytes, tolerant=True)
        root_name, root_comp = tol_reader.parse_root(strict_eof=False)
    except Exception as e:
        report["errors"].append(f"Tolerant NBT parse failed: {e}")
        if report_path:
            os.makedirs(os.path.dirname(report_path) or ".", exist_ok=True)
            with open(report_path, "w", encoding="utf-8") as f:
                json.dump(report, f, indent=2)
        print(f"[FAIL] {e}")
        return report

    try:
        structure = compound_get(root_comp, "structure", {})
        palette = compound_get(structure, "palette", {})
        def_pal = compound_get(palette, "default", {})
        bpd = compound_get(def_pal, "block_position_data", {})
        _, size_list = root_comp.get("size", (0, [0, 0, 0]))[1]
        sx, sy, sz = size_list

        intact_bes = []
        missing_z_bes = []
        for k_str, (_, be_wrap) in bpd.items():
            be = compound_get(be_wrap, "block_entity_data") if isinstance(be_wrap, dict) and "block_entity_data" in be_wrap else be_wrap
            bx = compound_get(be, "x")
            by = compound_get(be, "y")
            bz = compound_get(be, "z")
            if bx is not None and by is not None and bz is not None:
                intact_bes.append((int(k_str), bx, by, bz))
            else:
                missing_z_bes.append((int(k_str), be, bx, by))

        matched_formula = None
        for form, func in INDEX_FORMULAS.items():
            if all(func(bx, by, bz, sx, sy, sz) == kidx for kidx, bx, by, bz in intact_bes):
                matched_formula = form
                break

        if not matched_formula:
            raise NBTFormatError("Could not find agreeing coordinate index formula across intact block entities")

        report["coordinate_formula"] = matched_formula
        report["intact_block_entities_count"] = len(intact_bes)

        recovered_count = 0
        for kidx, be, bx, by in missing_z_bes:
            rx, ry, rz = invert_index(kidx, matched_formula, sx, sy, sz)
            if bx != rx or by != ry:
                raise NBTFormatError(f"Derived coords ({rx}, {ry}) do not match parsed ({bx}, {by}) for idx {kidx}")
            be["z"] = (TAG_INT, rz)
            recovered_count += 1

        report["recovered_block_entities_count"] = recovered_count

        writer = NBTWriter()
        candidate_bytes = writer.to_bytes(root_name, root_comp)

        strict_reader = NBTReader(candidate_bytes, tolerant=False)
        cand_root_name, cand_root_comp = strict_reader.parse_root(strict_eof=True)
        schema_summary = validate_structure_schema(cand_root_comp)

        report["schema_summary"] = schema_summary
        cand_hash = hashlib.sha256(candidate_bytes).hexdigest()
        report["candidate_hash"] = cand_hash
        report["candidate_size"] = len(candidate_bytes)
        report["status"] = "PROPOSED_CANDIDATE_READY"

        if prepare_candidate and output_path:
            os.makedirs(os.path.dirname(output_path) or ".", exist_ok=True)
            with open(output_path, "wb") as f:
                f.write(candidate_bytes)
            report["candidate_prepared"] = True
            print(f"[SUCCESS] Wrote candidate mcstructure to {output_path} ({len(candidate_bytes)} bytes, sha256={cand_hash})")

        layout = extract_layout(cand_root_comp)
        if layout_path:
            os.makedirs(os.path.dirname(layout_path) or ".", exist_ok=True)
            with open(layout_path, "w", encoding="utf-8") as f:
                json.dump(layout, f, indent=2)
            print(f"[SUCCESS] Wrote bank layout to {layout_path}")

    except Exception as e:
        report["errors"].append(f"Validation or candidate preparation failed: {e}")
        report["status"] = "BLOCKED"
        print(f"[BLOCKED] {e}")

    if report_path:
        os.makedirs(os.path.dirname(report_path) or ".", exist_ok=True)
        with open(report_path, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)
        print(f"[SUCCESS] Wrote report to {report_path}")

    return report

def main() -> None:
    parser = argparse.ArgumentParser(description="Strict NBT validator and bank asset candidate proposal.")
    parser.add_argument("--self-test", action="store_true", help="Run comprehensive in-memory self-tests")
    parser.add_argument("--inspect", action="store_true", help="Inspect original bank asset and generate report")
    parser.add_argument("--prepare-candidate", action="store_true", help="Prepare separate candidate asset and layout")
    parser.add_argument("--input", default="bp/structures/bank.mcstructure", help="Input bank mcstructure path")
    parser.add_argument("--output", default="bp/structures/bank_candidate.mcstructure", help="Candidate mcstructure output path")
    parser.add_argument("--report", default="docs/BANK_ASSET_REPORT.json", help="Report JSON output path")
    parser.add_argument("--layout", default="config/bank-layout.json", help="Bank layout JSON output path")

    args = parser.parse_args()

    if args.self_test:
        ok = run_self_tests()
        sys.exit(0 if ok else 1)

    if args.inspect:
        res = process_bank_asset(
            input_path=args.input,
            prepare_candidate=False,
            report_path=args.report,
        )
        sys.exit(0 if res.get("status") == "PROPOSED_CANDIDATE_READY" else 1)

    if args.prepare_candidate:
        res = process_bank_asset(
            input_path=args.input,
            prepare_candidate=True,
            output_path=args.output,
            layout_path=args.layout,
            report_path=args.report,
        )
        sys.exit(0 if res.get("status") == "PROPOSED_CANDIDATE_READY" else 1)

    parser.print_help()
    sys.exit(1)

if __name__ == "__main__":
    main()
