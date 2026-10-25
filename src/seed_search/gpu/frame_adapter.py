"""GPU frame host adapter and mock/fake device implementation.

Adheres strictly to docs/gpu/GPU_CONTRACT_V1.md and docs/gpu/gpu_contract_v1.json.
CPU-buildable test harness enforcing:
- 84-byte frame prefix (<8sIQ32s32s, magic SSGPUV1\\0).
- 4MiB maximum frame size.
- 16,384 maximum inputs per frame.
- Maximum 2 in-flight frames / 8MiB concurrency.
- Scope: seed mapping (full64, strided) and raw village placement only.
- Strict contract invariants:
    1. Acknowledgment NEVER advances before durable CPU continuation completes.
    2. Public admission must NOT depend on personal rejection.
    3. Initial operations forbid rejected_proven verdicts.
"""
from __future__ import annotations

import copy
import dataclasses
import hashlib
import json
import struct
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

from ..backend import Backend
from ..seeds import MASK64, parse_seed, seed_from_index, seed_strided

# -----------------------------------------------------------------------------
# Protocol Constants and Struct Definitions
# -----------------------------------------------------------------------------

MAGIC = b"SSGPUV1\0"
PREFIX_STRUCT = struct.Struct("<8sIQ32s32s")
PREFIX_BYTES = PREFIX_STRUCT.size  # Exactly 84 bytes

MAX_FRAME_BYTES = 4 * 1024 * 1024  # 4 MiB
MAX_HEADER_BYTES = 64 * 1024       # 64 KiB
MAX_INPUTS_PER_FRAME = 16384
MIN_INPUTS_PER_FRAME = 1

MAX_INFLIGHT_BATCHES = 2
MAX_INFLIGHT_BYTES = 8 * 1024 * 1024  # 8 MiB

UNDEFINED_STRUCTURE_Y = -2147483648  # INT32_MIN

# Section Record Structs
# Inputs: original_index (u64), seed_bits (u64), selection_flags (u32), reserved_zero (u32)
INPUTS_STRUCT = struct.Struct("<QQII")
INPUTS_RECORD_BYTES = INPUTS_STRUCT.size  # 24 bytes

# Verdicts: original_index (u64), seed_bits (u64), personal_verdict (u8), public_verdict (u8), error_flags (u16), stage_completeness (u32)
VERDICTS_STRUCT = struct.Struct("<QQBBHI")
VERDICTS_RECORD_BYTES = VERDICTS_STRUCT.size  # 24 bytes

# Facts: input_ordinal (u32), feature_slot (u16), evidence_kind (u8), dimension (u8), x (i32), y (i32), z (i32), value (u32)
FACTS_STRUCT = struct.Struct("<IHBBiiiI")
FACTS_RECORD_BYTES = FACTS_STRUCT.size  # 24 bytes

# Coverage: input_ordinal (u32), feature_slot (u16), stage (u8), dimension (u8), x0 (i32), z0 (i32), x1 (i32), z1 (i32),
#           status (u8), method_slot (u8), height_profile_slot (u16), reserved_zero (u32)
COVERAGE_STRUCT = struct.Struct("<IHBBiiiiBBHI")
COVERAGE_RECORD_BYTES = COVERAGE_STRUCT.size  # 32 bytes

# Input selection flags
PERSONAL_ENABLED = 1
PUBLIC_SELECTED = 2

# Verdict codes
VERDICT_NOT_SELECTED = 0
VERDICT_FORWARD_CPU = 1
VERDICT_REJECTED_PROVEN = 2
VERDICT_PENDING = 3
VERDICT_ERROR = 4

VERDICT_NAMES = {
    VERDICT_NOT_SELECTED: "not_selected",
    VERDICT_FORWARD_CPU: "forward_cpu",
    VERDICT_REJECTED_PROVEN: "rejected_proven",
    VERDICT_PENDING: "pending",
    VERDICT_ERROR: "error",
}

# Coverage status codes
COVERAGE_UNKNOWN = 0
COVERAGE_PARTIAL = 1
COVERAGE_COMPLETE_FOR_DECLARED_BOUNDS = 2
COVERAGE_FAILED = 3

# Dimensions
DIMENSION_OVERWORLD = 0
DIMENSION_NETHER = 1

# Evidence kinds
EVIDENCE_RAW_STRUCTURE_ATTEMPT = 1

# Stage completeness bits
STAGE_RAW_REGION_COMPLETE = 1

# Operations
OP_SEED_MAP_FULL64 = "seed-map-full64"
OP_SEED_MAP_STRIDED = "seed-map-strided"
OP_RAW_VILLAGE_ATTEMPT = "raw-village-attempt"

SUPPORTED_OPERATIONS = frozenset({
    OP_SEED_MAP_FULL64,
    OP_SEED_MAP_STRIDED,
    OP_RAW_VILLAGE_ATTEMPT,
})

REQUIRED_HEADER_FIELDS = (
    "contract_digest",
    "run_id",
    "batch_id",
    "cpu_build_id",
    "gpu_build_id",
    "compiler_flags",
    "policy_id",
    "registry_id",
    "provider_id",
    "profile_id",
    "sequence",
    "input_start",
    "input_count",
    "output_capacity",
    "operation",
    "sections",
    "methods",
    "height_profiles",
    "input_selection_receipt",
)


# -----------------------------------------------------------------------------
# Custom Exceptions
# -----------------------------------------------------------------------------

class GpuFrameError(Exception):
    """Base exception for all GPU frame adapter errors."""
    pass


class GpuFrameValidationError(GpuFrameError):
    """Raised when frame prefix, header, or section records violate binary ABI."""
    pass


class ContractInvariantViolation(GpuFrameError):
    """Raised when a strict contract invariant is violated (e.g. public admission)."""
    pass


class BackpressureError(GpuFrameError):
    """Raised when host queue/concurrency limits are exceeded."""
    pass


class ContinuationError(GpuFrameError):
    """Raised when downstream durable CPU continuation fails."""
    pass


# -----------------------------------------------------------------------------
# Record Dataclasses
# -----------------------------------------------------------------------------

@dataclasses.dataclass(frozen=True)
class InputRecord:
    original_index: int
    seed_bits: int
    selection_flags: int
    reserved_zero: int = 0


@dataclasses.dataclass(frozen=True)
class VerdictRecord:
    original_index: int
    seed_bits: int
    personal_verdict: int
    public_verdict: int
    error_flags: int = 0
    stage_completeness: int = 0


@dataclasses.dataclass(frozen=True)
class FactRecord:
    input_ordinal: int
    feature_slot: int
    evidence_kind: int
    dimension: int
    x: int
    y: int
    z: int
    value: int = 0


@dataclasses.dataclass(frozen=True)
class CoverageRecord:
    input_ordinal: int
    feature_slot: int
    stage: int
    dimension: int
    x0: int
    z0: int
    x1: int
    z1: int
    status: int
    method_slot: int = 0
    height_profile_slot: int = 0
    reserved_zero: int = 0


@dataclasses.dataclass
class ParsedFrame:
    header: dict[str, Any]
    inputs: list[InputRecord]
    verdicts: list[VerdictRecord]
    facts: list[FactRecord]
    coverage: list[CoverageRecord]
    raw_bytes: bytes


@dataclasses.dataclass
class BatchReceipt:
    run_id: str
    batch_id: str
    status: str
    input_count: int = 0
    idempotent_replay: bool = False
    continuation_result: Any = None


# -----------------------------------------------------------------------------
# Binary Frame Encoding & Decoding
# -----------------------------------------------------------------------------

def canonical_json_bytes(obj: Any) -> bytes:
    """Serialize object to canonical, deterministic UTF-8 JSON without extra spaces."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def encode_frame(
    header: dict[str, Any],
    payload_sections: dict[str, bytes],
) -> bytes:
    """Encode header and payload sections into an 84-byte prefixed binary frame."""
    payload_parts: list[bytes] = []
    sections_meta: dict[str, dict[str, int]] = {}
    current_offset = 0

    # Ensure canonical section ordering: inputs, verdicts, facts, coverage
    section_order = ["inputs", "verdicts", "facts", "coverage"]
    for name in section_order:
        if name in payload_sections:
            data = payload_sections[name]
            record_bytes = {
                "inputs": INPUTS_RECORD_BYTES,
                "verdicts": VERDICTS_RECORD_BYTES,
                "facts": FACTS_RECORD_BYTES,
                "coverage": COVERAGE_RECORD_BYTES,
            }[name]
            if len(data) % record_bytes != 0:
                raise GpuFrameValidationError(
                    f"Section '{name}' length {len(data)} is not a multiple of record size {record_bytes}"
                )
            count = len(data) // record_bytes
            sections_meta[name] = {
                "offset": current_offset,
                "count": count,
                "record_bytes": record_bytes,
            }
            payload_parts.append(data)
            current_offset += len(data)

    payload = b"".join(payload_parts)
    header_with_sections = copy.deepcopy(header)
    header_with_sections["sections"] = sections_meta

    header_bytes = canonical_json_bytes(header_with_sections)
    header_len = len(header_bytes)
    if header_len > MAX_HEADER_BYTES:
        raise GpuFrameValidationError(
            f"Header size {header_len} exceeds maximum {MAX_HEADER_BYTES}"
        )
    if header_len == 0:
        raise GpuFrameValidationError("Header cannot be empty")

    payload_len = len(payload)
    total_len = PREFIX_BYTES + header_len + payload_len
    if total_len > MAX_FRAME_BYTES:
        raise GpuFrameValidationError(
            f"Total frame size {total_len} exceeds maximum {MAX_FRAME_BYTES}"
        )

    header_sha = hashlib.sha256(header_bytes).digest()
    payload_sha = hashlib.sha256(payload).digest()

    prefix = PREFIX_STRUCT.pack(MAGIC, header_len, payload_len, header_sha, payload_sha)
    return prefix + header_bytes + payload


def parse_and_validate_frame(
    raw: bytes,
    *,
    is_input_frame: bool = False,
    expected_contract_digest: Optional[str] = None,
) -> ParsedFrame:
    """Parse, checksum, and thoroughly validate an 84-byte prefixed binary frame.

    Enforces all invariants from docs/gpu/GPU_CONTRACT_V1.md.
    """
    total_len = len(raw)
    if total_len < PREFIX_BYTES:
        raise GpuFrameValidationError(
            f"Frame size {total_len} is smaller than prefix size {PREFIX_BYTES}"
        )
    if total_len > MAX_FRAME_BYTES:
        raise GpuFrameValidationError(
            f"Frame size {total_len} exceeds maximum {MAX_FRAME_BYTES}"
        )

    magic, header_len, payload_len, header_sha, payload_sha = PREFIX_STRUCT.unpack(raw[:PREFIX_BYTES])

    if magic != MAGIC:
        raise GpuFrameValidationError(f"Invalid frame magic: {magic!r}, expected {MAGIC!r}")

    if header_len <= 0 or header_len > MAX_HEADER_BYTES:
        raise GpuFrameValidationError(
            f"Invalid header length {header_len} (limit: {MAX_HEADER_BYTES})"
        )

    expected_total = PREFIX_BYTES + header_len + payload_len
    if total_len != expected_total:
        raise GpuFrameValidationError(
            f"Frame length mismatch: buffer has {total_len} bytes, declared prefix demands {expected_total} bytes (no trailing bytes allowed)"
        )

    header_raw = raw[PREFIX_BYTES : PREFIX_BYTES + header_len]
    payload_raw = raw[PREFIX_BYTES + header_len :]

    actual_header_sha = hashlib.sha256(header_raw).digest()
    if actual_header_sha != header_sha:
        raise GpuFrameValidationError(
            f"Header SHA256 mismatch: calculated {actual_header_sha.hex()}, prefix declares {header_sha.hex()}"
        )

    actual_payload_sha = hashlib.sha256(payload_raw).digest()
    if actual_payload_sha != payload_sha:
        raise GpuFrameValidationError(
            f"Payload SHA256 mismatch: calculated {actual_payload_sha.hex()}, prefix declares {payload_sha.hex()}"
        )

    try:
        header = json.loads(header_raw.decode("utf-8"))
    except Exception as exc:
        raise GpuFrameValidationError(f"Failed to parse header JSON: {exc}") from exc

    # Validate required header fields
    for field in REQUIRED_HEADER_FIELDS:
        if field not in header:
            raise GpuFrameValidationError(f"Header missing required field: {field}")

    if expected_contract_digest and header.get("contract_digest") != expected_contract_digest:
        raise GpuFrameValidationError(
            f"Contract digest mismatch: header has {header.get('contract_digest')}, expected {expected_contract_digest}"
        )

    operation = header["operation"]
    if operation not in SUPPORTED_OPERATIONS:
        raise GpuFrameValidationError(f"Unsupported operation: {operation}")

    input_count = header["input_count"]
    if not isinstance(input_count, int) or not (MIN_INPUTS_PER_FRAME <= input_count <= MAX_INPUTS_PER_FRAME):
        raise GpuFrameValidationError(
            f"input_count {input_count} outside allowed range [{MIN_INPUTS_PER_FRAME}, {MAX_INPUTS_PER_FRAME}]"
        )

    input_start = int(header["input_start"])
    if input_start < 0 or input_start + input_count > (1 << 64):
        raise GpuFrameValidationError(f"input_start {input_start} invalid for 64-bit sequence")

    # Section validation
    sections = header.get("sections", {})
    spans: list[tuple[int, int, str]] = []

    for s_name, s_meta in sections.items():
        if s_name not in ("inputs", "verdicts", "facts", "coverage"):
            raise GpuFrameValidationError(f"Unknown section descriptor: {s_name}")
        offset = s_meta.get("offset")
        count = s_meta.get("count")
        rec_bytes = s_meta.get("record_bytes")
        expected_rec_bytes = {
            "inputs": INPUTS_RECORD_BYTES,
            "verdicts": VERDICTS_RECORD_BYTES,
            "facts": FACTS_RECORD_BYTES,
            "coverage": COVERAGE_RECORD_BYTES,
        }[s_name]

        if rec_bytes != expected_rec_bytes:
            raise GpuFrameValidationError(
                f"Section '{s_name}' record_bytes {rec_bytes} != expected {expected_rec_bytes}"
            )
        if offset < 0 or count < 0:
            raise GpuFrameValidationError(f"Section '{s_name}' negative offset or count")
        span_len = count * rec_bytes
        if offset + span_len > payload_len:
            raise GpuFrameValidationError(
                f"Section '{s_name}' span [{offset}, {offset + span_len}) escapes payload length {payload_len}"
            )
        spans.append((offset, offset + span_len, s_name))

    # Verify sections do not overlap
    spans.sort(key=lambda s: s[0])
    for i in range(len(spans) - 1):
        if spans[i][1] > spans[i + 1][0]:
            raise GpuFrameValidationError(
                f"Section overlap detected between {spans[i][2]} and {spans[i + 1][2]}"
            )

    parsed_inputs: list[InputRecord] = []
    input_indices: set[int] = set()
    input_selection_by_index: dict[int, int] = {}

    if "inputs" in sections:
        meta = sections["inputs"]
        if is_input_frame and meta["count"] != input_count:
            raise GpuFrameValidationError(
                f"Inputs section record count {meta['count']} != header input_count {input_count}"
            )
        offset = meta["offset"]
        for i in range(meta["count"]):
            rec_raw = payload_raw[offset + i * INPUTS_RECORD_BYTES : offset + (i + 1) * INPUTS_RECORD_BYTES]
            orig_idx, seed_bits, flags, rsv = INPUTS_STRUCT.unpack(rec_raw)
            if rsv != 0:
                raise GpuFrameValidationError(f"Input record {i} reserved field is non-zero: {rsv}")
            if flags & ~3 != 0:
                raise GpuFrameValidationError(f"Input record {i} invalid selection flags: {flags}")
            if orig_idx in input_indices:
                raise GpuFrameValidationError(f"Duplicate original_index in inputs: {orig_idx}")
            input_indices.add(orig_idx)
            input_selection_by_index[orig_idx] = flags
            parsed_inputs.append(InputRecord(orig_idx, seed_bits, flags, rsv))

    parsed_verdicts: list[VerdictRecord] = []
    verdict_indices: set[int] = set()

    if "verdicts" in sections:
        meta = sections["verdicts"]
        if meta["count"] != input_count:
            raise GpuFrameValidationError(
                f"Verdicts section count {meta['count']} != header input_count {input_count}"
            )
        offset = meta["offset"]
        for i in range(meta["count"]):
            rec_raw = payload_raw[offset + i * VERDICTS_RECORD_BYTES : offset + (i + 1) * VERDICTS_RECORD_BYTES]
            orig_idx, seed_bits, personal_v, public_v, error_flags, complete_flags = VERDICTS_STRUCT.unpack(rec_raw)

            # Detect reordering or duplicate/missing input coverage
            if orig_idx in verdict_indices:
                raise GpuFrameValidationError(f"Duplicate original_index in verdicts: {orig_idx}")
            verdict_indices.add(orig_idx)

            if personal_v not in VERDICT_NAMES or public_v not in VERDICT_NAMES:
                raise GpuFrameValidationError(
                    f"Unknown verdict code personal={personal_v}, public={public_v}"
                )

            # Strict Contract Invariant: initial operations forbid rejected_proven
            if personal_v == VERDICT_REJECTED_PROVEN or public_v == VERDICT_REJECTED_PROVEN:
                raise ContractInvariantViolation(
                    f"Verdict for index {orig_idx} is rejected_proven, which is forbidden for initial operations"
                )

            # Strict Contract Invariant: Public admission must NOT depend on personal rejection.
            # If an input was public_selected, its public_verdict cannot be not_selected or rejected_proven.
            if orig_idx in input_selection_by_index:
                selection = input_selection_by_index[orig_idx]
                if (selection & PUBLIC_SELECTED) and public_v == VERDICT_NOT_SELECTED:
                    raise ContractInvariantViolation(
                        f"Public selected input {orig_idx} was assigned public verdict not_selected. "
                        f"Public admission must not depend on personal rejection!"
                    )

            parsed_verdicts.append(
                VerdictRecord(orig_idx, seed_bits, personal_v, public_v, error_flags, complete_flags)
            )

        # Ensure verdicts cover inputs completely
        if input_indices and verdict_indices != input_indices:
            missing = input_indices - verdict_indices
            extra = verdict_indices - input_indices
            raise GpuFrameValidationError(
                f"Verdicts do not cover inputs exactly once. Missing: {missing}, Extra: {extra}"
            )

    parsed_facts: list[FactRecord] = []
    if "facts" in sections:
        meta = sections["facts"]
        offset = meta["offset"]
        for i in range(meta["count"]):
            rec_raw = payload_raw[offset + i * FACTS_RECORD_BYTES : offset + (i + 1) * FACTS_RECORD_BYTES]
            ord_idx, slot, ev_kind, dim, x, y, z, val = FACTS_STRUCT.unpack(rec_raw)
            if ord_idx >= input_count:
                raise GpuFrameValidationError(
                    f"Fact {i} input_ordinal {ord_idx} >= input_count {input_count}"
                )
            if ev_kind != EVIDENCE_RAW_STRUCTURE_ATTEMPT:
                raise GpuFrameValidationError(f"Fact {i} evidence_kind {ev_kind} != raw_structure_attempt")
            if dim not in (DIMENSION_OVERWORLD, DIMENSION_NETHER):
                raise GpuFrameValidationError(f"Fact {i} invalid dimension {dim}")
            if y != UNDEFINED_STRUCTURE_Y:
                raise GpuFrameValidationError(
                    f"Fact {i} raw structure y={y} must be UNDEFINED_STRUCTURE_Y ({UNDEFINED_STRUCTURE_Y})"
                )
            parsed_facts.append(FactRecord(ord_idx, slot, ev_kind, dim, x, y, z, val))

    parsed_coverage: list[CoverageRecord] = []
    if "coverage" in sections:
        meta = sections["coverage"]
        offset = meta["offset"]
        for i in range(meta["count"]):
            rec_raw = payload_raw[offset + i * COVERAGE_RECORD_BYTES : offset + (i + 1) * COVERAGE_RECORD_BYTES]
            ord_idx, slot, stage, dim, x0, z0, x1, z1, status, method, h_slot, rsv = COVERAGE_STRUCT.unpack(rec_raw)
            if ord_idx >= input_count:
                raise GpuFrameValidationError(
                    f"Coverage {i} input_ordinal {ord_idx} >= input_count {input_count}"
                )
            if rsv != 0:
                raise GpuFrameValidationError(f"Coverage {i} reserved_zero is non-zero: {rsv}")
            if status not in (
                COVERAGE_UNKNOWN,
                COVERAGE_PARTIAL,
                COVERAGE_COMPLETE_FOR_DECLARED_BOUNDS,
                COVERAGE_FAILED,
            ):
                raise GpuFrameValidationError(f"Coverage {i} unknown status {status}")
            if dim not in (DIMENSION_OVERWORLD, DIMENSION_NETHER):
                raise GpuFrameValidationError(f"Coverage {i} invalid dimension {dim}")
            parsed_coverage.append(
                CoverageRecord(ord_idx, slot, stage, dim, x0, z0, x1, z1, status, method, h_slot, rsv)
            )

    return ParsedFrame(
        header=header,
        inputs=parsed_inputs,
        verdicts=parsed_verdicts,
        facts=parsed_facts,
        coverage=parsed_coverage,
        raw_bytes=raw,
    )


# -----------------------------------------------------------------------------
# Fake / Mock GPU Device
# -----------------------------------------------------------------------------

class FakeGpuDevice:
    """Mock/fake GPU device executing frames on CPU matching GPU_CONTRACT_V1.md.

    Supports seed mapping (full64, strided) and raw village placement.
    Provides configurable fault injection for testing adapter error recovery.
    """

    def __init__(self, *, backend_factory: Optional[Callable[[int], Backend]] = None):
        self.backend_factory = backend_factory or (lambda s: Backend(s))
        self.execution_count = 0

        # Fault injection toggles
        self.fault_corrupt_magic = False
        self.fault_corrupt_checksum = False
        self.fault_corrupt_length = False
        self.fault_duplicate_verdict = False
        self.fault_missing_verdict = False
        self.fault_reorder_verdicts = False
        self.fault_forbidden_rejected_proven = False
        self.fault_violate_public_admission = False
        self.fault_device_crash = False
        self.fault_buffer_overflow = False

    def execute(self, frame_bytes: bytes) -> bytes:
        """Execute an input frame and produce a verified output frame."""
        if self.fault_device_crash:
            raise RuntimeError("Simulated GPU device hardware timeout / loss")

        input_frame = parse_and_validate_frame(frame_bytes, is_input_frame=True)
        self.execution_count += 1

        header = copy.deepcopy(input_frame.header)
        op = header["operation"]
        input_count = header["input_count"]
        inputs = input_frame.inputs

        verdicts_raw = bytearray()
        facts_raw = bytearray()
        coverage_raw = bytearray()

        if op == OP_SEED_MAP_FULL64:
            run_key = int(header["sequence"]["run_key"]) & MASK64
            for inp in inputs:
                generated_signed = seed_from_index(inp.original_index, run_key)
                gen_bits = generated_signed & MASK64

                personal_v = VERDICT_FORWARD_CPU if (inp.selection_flags & PERSONAL_ENABLED) else VERDICT_NOT_SELECTED
                public_v = VERDICT_FORWARD_CPU if (inp.selection_flags & PUBLIC_SELECTED) else VERDICT_NOT_SELECTED

                if self.fault_forbidden_rejected_proven:
                    personal_v = VERDICT_REJECTED_PROVEN

                if self.fault_violate_public_admission and (inp.selection_flags & PUBLIC_SELECTED):
                    public_v = VERDICT_NOT_SELECTED

                verdicts_raw.extend(
                    VERDICTS_STRUCT.pack(inp.original_index, gen_bits, personal_v, public_v, 0, 0)
                )

        elif op == OP_SEED_MAP_STRIDED:
            low32 = int(header["sequence"]["low32"])
            for inp in inputs:
                generated_signed = seed_strided(inp.original_index, low32)
                gen_bits = generated_signed & MASK64

                personal_v = VERDICT_FORWARD_CPU if (inp.selection_flags & PERSONAL_ENABLED) else VERDICT_NOT_SELECTED
                public_v = VERDICT_FORWARD_CPU if (inp.selection_flags & PUBLIC_SELECTED) else VERDICT_NOT_SELECTED

                if self.fault_forbidden_rejected_proven:
                    personal_v = VERDICT_REJECTED_PROVEN

                if self.fault_violate_public_admission and (inp.selection_flags & PUBLIC_SELECTED):
                    public_v = VERDICT_NOT_SELECTED

                verdicts_raw.extend(
                    VERDICTS_STRUCT.pack(inp.original_index, gen_bits, personal_v, public_v, 0, 0)
                )

        elif op == OP_RAW_VILLAGE_ATTEMPT:
            region = header["sequence"].get("region", [0, 0])
            rx, rz = region[0], region[1]
            x0, z0 = rx * 512, rz * 512
            x1, z1 = (rx + 1) * 512, (rz + 1) * 512

            for ordinal, inp in enumerate(inputs):
                seed_bits = inp.seed_bits
                # Convert uint64 bits to signed seed
                signed_seed = seed_bits if seed_bits < (1 << 63) else seed_bits - (1 << 64)

                with self.backend_factory(signed_seed) as backend:
                    pos = backend.attempt("village", rx, rz)

                if pos is not None:
                    vx, vz = pos[0], pos[1]
                    facts_raw.extend(
                        FACTS_STRUCT.pack(
                            ordinal,
                            0,  # feature_slot 0
                            EVIDENCE_RAW_STRUCTURE_ATTEMPT,
                            DIMENSION_OVERWORLD,
                            vx,
                            UNDEFINED_STRUCTURE_Y,
                            vz,
                            0,  # value 0
                        )
                    )

                coverage_raw.extend(
                    COVERAGE_STRUCT.pack(
                        ordinal,
                        0,  # feature_slot
                        STAGE_RAW_REGION_COMPLETE,
                        DIMENSION_OVERWORLD,
                        x0,
                        z0,
                        x1,
                        z1,
                        COVERAGE_COMPLETE_FOR_DECLARED_BOUNDS,
                        0,  # method_slot
                        0,  # height_profile_slot
                        0,  # reserved_zero
                    )
                )

                personal_v = VERDICT_FORWARD_CPU if (inp.selection_flags & PERSONAL_ENABLED) else VERDICT_NOT_SELECTED
                public_v = VERDICT_FORWARD_CPU if (inp.selection_flags & PUBLIC_SELECTED) else VERDICT_NOT_SELECTED

                if self.fault_forbidden_rejected_proven:
                    personal_v = VERDICT_REJECTED_PROVEN

                if self.fault_violate_public_admission and (inp.selection_flags & PUBLIC_SELECTED):
                    public_v = VERDICT_NOT_SELECTED

                verdicts_raw.extend(
                    VERDICTS_STRUCT.pack(
                        inp.original_index,
                        seed_bits,
                        personal_v,
                        public_v,
                        0,
                        STAGE_RAW_REGION_COMPLETE,
                    )
                )
        else:
            raise GpuFrameError(f"Unsupported operation: {op}")

        # Fault injections on verdict ordering / duplication / omissions
        if self.fault_duplicate_verdict and len(verdicts_raw) >= 2 * VERDICTS_RECORD_BYTES:
            # Overwrite second verdict with duplicate of first
            verdicts_raw[VERDICTS_RECORD_BYTES : 2 * VERDICTS_RECORD_BYTES] = verdicts_raw[:VERDICTS_RECORD_BYTES]

        if self.fault_missing_verdict and len(verdicts_raw) >= VERDICTS_RECORD_BYTES:
            # Drop last verdict record
            verdicts_raw = verdicts_raw[:-VERDICTS_RECORD_BYTES]

        if self.fault_reorder_verdicts and len(verdicts_raw) >= 2 * VERDICTS_RECORD_BYTES:
            # Swap first two verdict records
            first = bytes(verdicts_raw[:VERDICTS_RECORD_BYTES])
            second = bytes(verdicts_raw[VERDICTS_RECORD_BYTES : 2 * VERDICTS_RECORD_BYTES])
            verdicts_raw[:VERDICTS_RECORD_BYTES] = second
            verdicts_raw[VERDICTS_RECORD_BYTES : 2 * VERDICTS_RECORD_BYTES] = first

        payload_sections = {
            "inputs": bytes(input_frame.raw_bytes[
                PREFIX_BYTES + len(canonical_json_bytes(input_frame.header)) :
                PREFIX_BYTES + len(canonical_json_bytes(input_frame.header)) + len(inputs) * INPUTS_RECORD_BYTES
            ]),
            "verdicts": bytes(verdicts_raw),
        }
        if facts_raw:
            payload_sections["facts"] = bytes(facts_raw)
        if coverage_raw:
            payload_sections["coverage"] = bytes(coverage_raw)

        if self.fault_buffer_overflow:
            # Inflate payload beyond 4MiB
            payload_sections["facts"] = b"A" * (MAX_FRAME_BYTES + 1024)

        output_frame_bytes = encode_frame(header, payload_sections)

        # Wire-level corruptions
        if self.fault_corrupt_magic:
            output_frame_bytes = b"BADMAGIC" + output_frame_bytes[8:]

        if self.fault_corrupt_checksum:
            # Flip one bit in payload
            arr = bytearray(output_frame_bytes)
            arr[-1] ^= 0xFF
            output_frame_bytes = bytes(arr)

        if self.fault_corrupt_length:
            # Append trailing invalid byte
            output_frame_bytes = output_frame_bytes + b"\x00"

        return output_frame_bytes


# -----------------------------------------------------------------------------
# Host Adapter & Progress Coordinator
# -----------------------------------------------------------------------------

@dataclasses.dataclass
class InflightLease:
    run_id: str
    batch_id: str
    frame_size: int
    started_at: float
    input_count: int


class GpuFrameHostAdapter:
    """CPU host adapter coordinating GPU frames, backpressure, and durable progress.

    Enforces:
    - Maximum 2 in-flight frames and 8MiB concurrency.
    - Idempotent retries.
    - Contract invariant: Acknowledgment NEVER advances before durable CPU continuation completes!
    """

    def __init__(
        self,
        device: FakeGpuDevice,
        *,
        max_inflight_batches: int = MAX_INFLIGHT_BATCHES,
        max_inflight_bytes: int = MAX_INFLIGHT_BYTES,
    ):
        self.device = device
        self.max_inflight_batches = max_inflight_batches
        self.max_inflight_bytes = max_inflight_bytes

        self._lock = threading.RLock()
        self._inflight: dict[str, InflightLease] = {}
        self._acknowledged_batches: dict[str, set[str]] = {}
        self._high_water_marks: dict[str, int] = {}
        self._total_bytes_processed = 0
        self._total_batches_processed = 0

    @property
    def inflight_count(self) -> int:
        with self._lock:
            return len(self._inflight)

    @property
    def inflight_bytes(self) -> int:
        with self._lock:
            return sum(item.frame_size for item in self._inflight.values())

    def is_acknowledged(self, run_id: str, batch_id: str) -> bool:
        with self._lock:
            return batch_id in self._acknowledged_batches.get(run_id, set())

    def get_high_water_mark(self, run_id: str) -> int:
        with self._lock:
            return self._high_water_marks.get(run_id, 0)

    def cancel_batch(self, run_id: str, batch_id: str) -> bool:
        """Cancel an in-flight batch, releasing capacity without acknowledging progress."""
        with self._lock:
            if batch_id in self._inflight and self._inflight[batch_id].run_id == run_id:
                del self._inflight[batch_id]
                return True
            return False

    def cancel_all(self, run_id: Optional[str] = None) -> int:
        """Cancel all in-flight batches (or for a given run), releasing capacity without acknowledging."""
        with self._lock:
            cancelled = 0
            keys_to_remove = []
            for b_id, lease in self._inflight.items():
                if run_id is None or lease.run_id == run_id:
                    keys_to_remove.append(b_id)
            for b_id in keys_to_remove:
                del self._inflight[b_id]
                cancelled += 1
            return cancelled

    def submit_and_continue(
        self,
        frame_bytes: bytes,
        durable_continuation_fn: Callable[[ParsedFrame], Any],
    ) -> BatchReceipt:
        """Submit a frame, execute on device, run durable continuation, and acknowledge progress.

        Strict Contract Invariant:
        Acknowledgment NEVER advances before durable CPU continuation completes!
        """
        frame_len = len(frame_bytes)

        # 1. Backpressure admission check
        with self._lock:
            if len(self._inflight) >= self.max_inflight_batches:
                raise BackpressureError(
                    f"Backpressure: maximum in-flight batches ({self.max_inflight_batches}) exceeded"
                )
            current_bytes = sum(b.frame_size for b in self._inflight.values())
            if current_bytes + frame_len > self.max_inflight_bytes:
                raise BackpressureError(
                    f"Backpressure: in-flight bytes ({current_bytes + frame_len}) exceeds limit ({self.max_inflight_bytes})"
                )

            # Pre-parse input frame for run_id/batch_id and validation
            input_frame = parse_and_validate_frame(frame_bytes, is_input_frame=True)
            run_id = input_frame.header["run_id"]
            batch_id = input_frame.header["batch_id"]

            # Idempotency check: if already acknowledged, do not re-run or leak leases
            if self.is_acknowledged(run_id, batch_id):
                return BatchReceipt(
                    run_id=run_id,
                    batch_id=batch_id,
                    status="ALREADY_ACKNOWLEDGED",
                    input_count=input_frame.header["input_count"],
                    idempotent_replay=True,
                )

            # Register in-flight lease
            lease = InflightLease(
                run_id=run_id,
                batch_id=batch_id,
                frame_size=frame_len,
                started_at=time.monotonic(),
                input_count=input_frame.header["input_count"],
            )
            self._inflight[batch_id] = lease

        try:
            # 2. Execute on device
            output_raw = self.device.execute(frame_bytes)

            # 3. Parse and thoroughly validate device response
            parsed_output = parse_and_validate_frame(output_raw, is_input_frame=False)

            # 4. Durable CPU continuation
            # INVARIANT: Acknowledgment must NOT advance before durable continuation completes!
            try:
                continuation_res = durable_continuation_fn(parsed_output)
            except Exception as cont_exc:
                raise ContinuationError(f"Durable CPU continuation failed: {cont_exc}") from cont_exc

            # 5. Advance acknowledgment ONLY AFTER durable continuation succeeds
            with self._lock:
                self._inflight.pop(batch_id, None)
                self._acknowledged_batches.setdefault(run_id, set()).add(batch_id)

                # Advance contiguous high-water mark if batches are sequentially numbered integers
                try:
                    batch_num = int(batch_id)
                    cur_hwm = self._high_water_marks.get(run_id, 0)
                    if batch_num == cur_hwm:
                        # Advance sequentially through acknowledged set
                        next_hwm = cur_hwm + 1
                        while str(next_hwm) in self._acknowledged_batches[run_id]:
                            next_hwm += 1
                        self._high_water_marks[run_id] = next_hwm
                except ValueError:
                    pass

                self._total_bytes_processed += frame_len
                self._total_batches_processed += 1

            return BatchReceipt(
                run_id=run_id,
                batch_id=batch_id,
                status="ACKNOWLEDGED",
                input_count=lease.input_count,
                idempotent_replay=False,
                continuation_result=continuation_res,
            )

        except Exception:
            # In case of ANY failure (device failure, validation error, continuation error):
            # In-flight lease is released so capacity isn't leaked, but ACKNOWLEDGMENT NEVER ADVANCES!
            with self._lock:
                self._inflight.pop(batch_id, None)
            raise
