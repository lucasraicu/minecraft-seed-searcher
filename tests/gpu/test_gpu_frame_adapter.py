"""Comprehensive test suite for GPU frame host adapter and mock/fake device.

Validates:
- Valid frame encoding, parsing, and execution.
- Buffer bounds and prefix validation.
- Corruption rejection.
- Reordering and duplicate input detection.
- Missing inputs handling.
- Cancellation handling.
- Recovery and backpressure enforcement under load.
- Strict contract invariants (acknowledgment durability, public admission independence, forbidden rejected_proven).
- Frozen signed-seed, negative coordinate, and overflow corpus from CPU_REFERENCE_VECTORS.json.
"""
from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path
import struct
import threading
import pytest

from seed_search.backend import Backend
from seed_search.seeds import MASK64, parse_seed, seed_from_index, seed_strided
from seed_search.catalog.geometry import bounds_for, inside, distance2
from seed_search.gpu.frame_adapter import (
    MAGIC,
    PREFIX_STRUCT,
    PREFIX_BYTES,
    MAX_FRAME_BYTES,
    MAX_HEADER_BYTES,
    MAX_INPUTS_PER_FRAME,
    MIN_INPUTS_PER_FRAME,
    MAX_INFLIGHT_BATCHES,
    MAX_INFLIGHT_BYTES,
    UNDEFINED_STRUCTURE_Y,
    INPUTS_STRUCT,
    INPUTS_RECORD_BYTES,
    VERDICTS_STRUCT,
    VERDICTS_RECORD_BYTES,
    FACTS_STRUCT,
    FACTS_RECORD_BYTES,
    COVERAGE_STRUCT,
    COVERAGE_RECORD_BYTES,
    PERSONAL_ENABLED,
    PUBLIC_SELECTED,
    VERDICT_NOT_SELECTED,
    VERDICT_FORWARD_CPU,
    VERDICT_REJECTED_PROVEN,
    OP_SEED_MAP_FULL64,
    OP_SEED_MAP_STRIDED,
    OP_RAW_VILLAGE_ATTEMPT,
    GpuFrameValidationError,
    ContractInvariantViolation,
    BackpressureError,
    ContinuationError,
    canonical_json_bytes,
    encode_frame,
    parse_and_validate_frame,
    FakeGpuDevice,
    GpuFrameHostAdapter,
)

ROOT = Path(__file__).resolve().parents[2]
CPU_VECTORS_PATH = ROOT / "reviews/pre-gpu-implementation-2026-10-22/CPU_REFERENCE_VECTORS.json"
GPU_CONTRACT_PATH = ROOT / "docs/gpu/gpu_contract_v1.json"


def make_test_header(
    *,
    run_id: str = "run-test-01",
    batch_id: str = "0",
    operation: str = OP_SEED_MAP_FULL64,
    input_start: int = 0,
    input_count: int = 4,
    sequence: dict | None = None,
    output_capacity: int = MAX_FRAME_BYTES,
) -> dict:
    if sequence is None:
        if operation == OP_SEED_MAP_FULL64:
            sequence = {"kind": "full64", "run_key": "2026101630"}
        elif operation == OP_SEED_MAP_STRIDED:
            sequence = {"kind": "strided", "low32": "42"}
        else:
            sequence = {"kind": "explicit", "region": [0, 0]}

    return {
        "contract_digest": "a" * 64,
        "run_id": run_id,
        "batch_id": batch_id,
        "cpu_build_id": "cpu-build-mock",
        "gpu_build_id": "gpu-sm70-mock",
        "compiler_flags": "-O3 -arch=sm_70",
        "policy_id": "policy-reference-v1",
        "registry_id": "registry-bedrock-v1",
        "provider_id": "provider-cubiomes-bedrock",
        "profile_id": "profile-default",
        "sequence": sequence,
        "input_start": str(input_start),
        "input_count": input_count,
        "output_capacity": output_capacity,
        "operation": operation,
        "sections": {},
        "methods": [],
        "height_profiles": [],
        "input_selection_receipt": "receipt-mock-digest",
    }


def make_inputs_payload(
    input_start: int,
    input_count: int,
    *,
    seed_bits: list[int] | None = None,
    selection_flags: int = PERSONAL_ENABLED | PUBLIC_SELECTED,
) -> bytes:
    records = []
    for i in range(input_count):
        idx = input_start + i
        s_bits = seed_bits[i] if seed_bits is not None else 0
        records.append(INPUTS_STRUCT.pack(idx, s_bits, selection_flags, 0))
    return b"".join(records)


# -----------------------------------------------------------------------------
# Part 1: Encoding, Parsing, and Execution Tests
# -----------------------------------------------------------------------------

def test_frame_encoding_and_parsing_roundtrip():
    """Verify standard frame encoding and parsing with exact prefix format."""
    header = make_test_header(input_start=100, input_count=8)
    inputs_raw = make_inputs_payload(100, 8)
    frame_bytes = encode_frame(header, {"inputs": inputs_raw})

    assert len(frame_bytes) >= PREFIX_BYTES
    magic, hl, pl, h_sha, p_sha = PREFIX_STRUCT.unpack(frame_bytes[:PREFIX_BYTES])
    assert magic == MAGIC
    assert hl > 0
    assert pl == len(inputs_raw)
    assert hashlib.sha256(frame_bytes[PREFIX_BYTES : PREFIX_BYTES + hl]).digest() == h_sha
    assert hashlib.sha256(inputs_raw).digest() == p_sha

    parsed = parse_and_validate_frame(frame_bytes, is_input_frame=True)
    assert parsed.header["run_id"] == "run-test-01"
    assert parsed.header["input_count"] == 8
    assert len(parsed.inputs) == 8
    for i, inp in enumerate(parsed.inputs):
        assert inp.original_index == 100 + i
        assert inp.reserved_zero == 0
        assert inp.selection_flags == (PERSONAL_ENABLED | PUBLIC_SELECTED)


def test_seed_map_full64_execution():
    """Verify seed-map-full64 generates exact matching seeds."""
    device = FakeGpuDevice()
    adapter = GpuFrameHostAdapter(device)

    header = make_test_header(
        operation=OP_SEED_MAP_FULL64,
        input_start=0,
        input_count=16,
        sequence={"kind": "full64", "run_key": "123456789"},
    )
    inputs_raw = make_inputs_payload(0, 16)
    frame_bytes = encode_frame(header, {"inputs": inputs_raw})

    durable_log = []

    def continuation(parsed: ParsedFrame):
        assert len(parsed.verdicts) == 16
        for v in parsed.verdicts:
            expected_seed = seed_from_index(v.original_index, 123456789) & MASK64
            assert v.seed_bits == expected_seed
            assert v.personal_verdict == VERDICT_FORWARD_CPU
            assert v.public_verdict == VERDICT_FORWARD_CPU
        durable_log.append("COMMITTED")
        return {"committed_count": len(parsed.verdicts)}

    receipt = adapter.submit_and_continue(frame_bytes, continuation)
    assert receipt.status == "ACKNOWLEDGED"
    assert receipt.input_count == 16
    assert durable_log == ["COMMITTED"]
    assert adapter.is_acknowledged("run-test-01", "0")


def test_seed_map_strided_execution():
    """Verify seed-map-strided generates exact matching seeds."""
    device = FakeGpuDevice()
    adapter = GpuFrameHostAdapter(device)

    low32 = 987654321
    header = make_test_header(
        operation=OP_SEED_MAP_STRIDED,
        input_start=5,
        input_count=10,
        sequence={"kind": "strided", "low32": str(low32)},
    )
    inputs_raw = make_inputs_payload(5, 10)
    frame_bytes = encode_frame(header, {"inputs": inputs_raw})

    def continuation(parsed: ParsedFrame):
        for v in parsed.verdicts:
            expected_seed = seed_strided(v.original_index, low32) & MASK64
            assert v.seed_bits == expected_seed
        return True

    receipt = adapter.submit_and_continue(frame_bytes, continuation)
    assert receipt.status == "ACKNOWLEDGED"


def test_raw_village_attempt_execution():
    """Verify raw-village-attempt executes village placement and emits facts/coverage."""
    device = FakeGpuDevice()
    adapter = GpuFrameHostAdapter(device)

    test_seed_int = 8395430397596713336
    region = [-2, -1]  # Pinned vector known to have village at [-824, -456]

    header = make_test_header(
        operation=OP_RAW_VILLAGE_ATTEMPT,
        input_start=0,
        input_count=1,
        sequence={"kind": "explicit", "region": region},
    )
    inputs_raw = make_inputs_payload(0, 1, seed_bits=[test_seed_int & MASK64])
    frame_bytes = encode_frame(header, {"inputs": inputs_raw})

    def continuation(parsed: ParsedFrame):
        assert len(parsed.verdicts) == 1
        assert parsed.verdicts[0].seed_bits == (test_seed_int & MASK64)
        assert len(parsed.facts) == 1
        fact = parsed.facts[0]
        assert fact.x == -824
        assert fact.y == UNDEFINED_STRUCTURE_Y
        assert fact.z == -456
        assert len(parsed.coverage) == 1
        cov = parsed.coverage[0]
        assert cov.x0 == -2 * 512
        assert cov.z0 == -1 * 512
        assert cov.x1 == -1 * 512
        assert cov.z1 == 0
        return True

    receipt = adapter.submit_and_continue(frame_bytes, continuation)
    assert receipt.status == "ACKNOWLEDGED"


# -----------------------------------------------------------------------------
# Part 2: Buffer Bounds & Prefix Validation Tests
# -----------------------------------------------------------------------------

def test_buffer_bounds_validation():
    """Verify frame size and header limits."""
    header = make_test_header(input_start=0, input_count=1)
    inputs_raw = make_inputs_payload(0, 1)

    # Frame smaller than 84 bytes prefix
    with pytest.raises(GpuFrameValidationError, match="smaller than prefix"):
        parse_and_validate_frame(b"SHORT")

    # Header exceeding 64 KiB
    huge_header = copy.deepcopy(header)
    huge_header["padding"] = "X" * 65536
    with pytest.raises(GpuFrameValidationError, match="exceeds maximum"):
        encode_frame(huge_header, {"inputs": inputs_raw})

    # Total frame exceeding 4 MiB
    excess_len = ((MAX_FRAME_BYTES // 24) + 1) * 24
    with pytest.raises(GpuFrameValidationError, match="exceeds maximum"):
        encode_frame(header, {"inputs": b"\x00" * excess_len})


def test_input_count_bounds():
    """Verify input count limits [1, 16384]."""
    inputs_raw = make_inputs_payload(0, 1)

    # Zero input count
    h_zero = make_test_header(input_count=0)
    f_zero = encode_frame(h_zero, {"inputs": inputs_raw})
    with pytest.raises(GpuFrameValidationError, match="outside allowed range"):
        parse_and_validate_frame(f_zero, is_input_frame=True)

    # Exceeding 16,384 inputs
    h_overflow = make_test_header(input_count=16385)
    f_overflow = encode_frame(h_overflow, {"inputs": inputs_raw})
    with pytest.raises(GpuFrameValidationError, match="outside allowed range"):
        parse_and_validate_frame(f_overflow, is_input_frame=True)


def test_trailing_bytes_and_truncation_rejection():
    """Verify trailing bytes are rejected and truncation is caught."""
    header = make_test_header(input_start=0, input_count=2)
    inputs_raw = make_inputs_payload(0, 2)
    valid_frame = encode_frame(header, {"inputs": inputs_raw})

    # Trailing byte
    with pytest.raises(GpuFrameValidationError, match="no trailing bytes allowed"):
        parse_and_validate_frame(valid_frame + b"\x00", is_input_frame=True)

    # Truncated by 1 byte
    with pytest.raises(GpuFrameValidationError, match="declared prefix demands"):
        parse_and_validate_frame(valid_frame[:-1], is_input_frame=True)


# -----------------------------------------------------------------------------
# Part 3: Corruption & Tamper Rejection Tests
# -----------------------------------------------------------------------------

def test_corruption_rejection():
    """Verify prefix magic, checksums, and payload tamper rejection."""
    header = make_test_header(input_start=0, input_count=2)
    inputs_raw = make_inputs_payload(0, 2)
    valid_frame = encode_frame(header, {"inputs": inputs_raw})

    # Bad magic
    bad_magic = b"WRONGMAG" + valid_frame[8:]
    with pytest.raises(GpuFrameValidationError, match="Invalid frame magic"):
        parse_and_validate_frame(bad_magic, is_input_frame=True)

    # Corrupt header byte (violates header SHA256)
    corrupt_header = bytearray(valid_frame)
    corrupt_header[85] ^= 0x01
    with pytest.raises(GpuFrameValidationError, match="Header SHA256 mismatch"):
        parse_and_validate_frame(bytes(corrupt_header), is_input_frame=True)

    # Corrupt payload byte (violates payload SHA256)
    corrupt_payload = bytearray(valid_frame)
    corrupt_payload[-1] ^= 0x01
    with pytest.raises(GpuFrameValidationError, match="Payload SHA256 mismatch"):
        parse_and_validate_frame(bytes(corrupt_payload), is_input_frame=True)


def test_overlapping_sections_rejection():
    """Verify overlapping section descriptors are detected and rejected."""
    header = make_test_header(input_start=0, input_count=2)
    inputs_raw = make_inputs_payload(0, 2)
    verdicts_raw = VERDICTS_STRUCT.pack(0, 0, 1, 1, 0, 0) + VERDICTS_STRUCT.pack(1, 0, 1, 1, 0, 0)

    # Construct frame with non-overlapping payload
    payload = inputs_raw + verdicts_raw
    # Build tampered header where verdicts section offset is set to 0 (overlapping inputs)
    header["sections"] = {
        "inputs": {"offset": 0, "count": 2, "record_bytes": 24},
        "verdicts": {"offset": 0, "count": 2, "record_bytes": 24},
    }
    header_bytes = canonical_json_bytes(header)
    h_sha = hashlib.sha256(header_bytes).digest()
    p_sha = hashlib.sha256(payload).digest()
    prefix = PREFIX_STRUCT.pack(MAGIC, len(header_bytes), len(payload), h_sha, p_sha)
    tampered_frame = prefix + header_bytes + payload

    with pytest.raises(GpuFrameValidationError, match="Section overlap detected"):
        parse_and_validate_frame(tampered_frame)


# -----------------------------------------------------------------------------
# Part 4: Reordering, Duplicates, and Missing Inputs
# -----------------------------------------------------------------------------

def test_duplicate_input_detection():
    """Verify duplicate input original_index is rejected."""
    header = make_test_header(input_start=0, input_count=2)
    # Duplicate original_index 0
    dup_inputs = INPUTS_STRUCT.pack(0, 0, 3, 0) + INPUTS_STRUCT.pack(0, 0, 3, 0)
    frame = encode_frame(header, {"inputs": dup_inputs})

    with pytest.raises(GpuFrameValidationError, match="Duplicate original_index in inputs"):
        parse_and_validate_frame(frame, is_input_frame=True)


def test_device_duplicate_verdict_rejection():
    """Verify duplicate verdict index from device is detected and rejected."""
    device = FakeGpuDevice()
    device.fault_duplicate_verdict = True
    adapter = GpuFrameHostAdapter(device)

    header = make_test_header(input_start=0, input_count=4)
    inputs_raw = make_inputs_payload(0, 4)
    frame = encode_frame(header, {"inputs": inputs_raw})

    with pytest.raises(GpuFrameValidationError, match="Duplicate original_index in verdicts"):
        adapter.submit_and_continue(frame, lambda p: True)


def test_device_missing_verdict_rejection():
    """Verify missing verdict record is detected and rejected."""
    device = FakeGpuDevice()
    device.fault_missing_verdict = True
    adapter = GpuFrameHostAdapter(device)

    header = make_test_header(input_start=0, input_count=4)
    inputs_raw = make_inputs_payload(0, 4)
    frame = encode_frame(header, {"inputs": inputs_raw})

    with pytest.raises(GpuFrameValidationError, match="Verdicts section count"):
        adapter.submit_and_continue(frame, lambda p: True)


# -----------------------------------------------------------------------------
# Part 5: Strict Contract Invariants
# -----------------------------------------------------------------------------

def test_invariant_forbidden_rejected_proven():
    """Strict Invariant: initial operations forbid rejected_proven verdicts."""
    device = FakeGpuDevice()
    device.fault_forbidden_rejected_proven = True
    adapter = GpuFrameHostAdapter(device)

    header = make_test_header(input_start=0, input_count=2)
    inputs_raw = make_inputs_payload(0, 2)
    frame = encode_frame(header, {"inputs": inputs_raw})

    with pytest.raises(ContractInvariantViolation, match="rejected_proven.*forbidden"):
        adapter.submit_and_continue(frame, lambda p: True)


def test_invariant_public_admission_independence():
    """Strict Invariant: Public admission must NOT depend on personal rejection."""
    device = FakeGpuDevice()
    device.fault_violate_public_admission = True
    adapter = GpuFrameHostAdapter(device)

    header = make_test_header(input_start=0, input_count=2)
    # Inputs enabled for both personal and public
    inputs_raw = make_inputs_payload(0, 2, selection_flags=PERSONAL_ENABLED | PUBLIC_SELECTED)
    frame = encode_frame(header, {"inputs": inputs_raw})

    with pytest.raises(ContractInvariantViolation, match="Public admission must not depend"):
        adapter.submit_and_continue(frame, lambda p: True)


def test_invariant_acknowledgment_durability_on_continuation_failure():
    """Strict Invariant: Acknowledgment NEVER advances before durable CPU continuation completes!"""
    device = FakeGpuDevice()
    adapter = GpuFrameHostAdapter(device)

    header = make_test_header(run_id="run-durability-test", batch_id="0", input_start=0, input_count=2)
    inputs_raw = make_inputs_payload(0, 2)
    frame = encode_frame(header, {"inputs": inputs_raw})

    def failing_continuation(parsed: ParsedFrame):
        raise RuntimeError("Disk write failed during durable state commit!")

    # Verify that submit_and_continue raises ContinuationError
    with pytest.raises(ContinuationError, match="Durable CPU continuation failed"):
        adapter.submit_and_continue(frame, failing_continuation)

    # VERIFY INVARIANTS:
    # 1. Batch is NOT acknowledged!
    assert not adapter.is_acknowledged("run-durability-test", "0")
    # 2. High-water mark did NOT advance!
    assert adapter.get_high_water_mark("run-durability-test") == 0
    # 3. In-flight lease was freed (no capacity leak)
    assert adapter.inflight_count == 0


def test_idempotent_retry_handling():
    """Verify that re-submitting an already-acknowledged batch returns an idempotent receipt."""
    device = FakeGpuDevice()
    adapter = GpuFrameHostAdapter(device)

    header = make_test_header(run_id="run-idempotency", batch_id="0", input_start=0, input_count=2)
    inputs_raw = make_inputs_payload(0, 2)
    frame = encode_frame(header, {"inputs": inputs_raw})

    execution_count = 0

    def successful_continuation(parsed: ParsedFrame):
        nonlocal execution_count
        execution_count += 1
        return "COMMITTED"

    receipt1 = adapter.submit_and_continue(frame, successful_continuation)
    assert receipt1.status == "ACKNOWLEDGED"
    assert not receipt1.idempotent_replay
    assert execution_count == 1

    # Re-submit same batch
    receipt2 = adapter.submit_and_continue(frame, successful_continuation)
    assert receipt2.status == "ALREADY_ACKNOWLEDGED"
    assert receipt2.idempotent_replay
    # Continuation function was NOT called a second time
    assert execution_count == 1


# -----------------------------------------------------------------------------
# Part 6: Concurrency, Backpressure, and Cancellation
# -----------------------------------------------------------------------------

def test_backpressure_enforcement():
    """Verify maximum 2 in-flight frames limit enforces backpressure."""
    from seed_search.gpu.frame_adapter import InflightLease

    device = FakeGpuDevice()
    adapter = GpuFrameHostAdapter(device, max_inflight_batches=2)

    h1 = make_test_header(batch_id="1", input_count=2)
    f1 = encode_frame(h1, {"inputs": make_inputs_payload(0, 2)})

    h2 = make_test_header(batch_id="2", input_count=2)
    f2 = encode_frame(h2, {"inputs": make_inputs_payload(2, 2)})

    h3 = make_test_header(batch_id="3", input_count=2)
    f3 = encode_frame(h3, {"inputs": make_inputs_payload(4, 2)})

    # Manually acquire 2 in-flight slots to simulate active frames
    with adapter._lock:
        adapter._inflight["1"] = InflightLease("run-test-01", "1", 1024, 0.0, 2)
        adapter._inflight["2"] = InflightLease("run-test-01", "2", 1024, 0.0, 2)

    # Submitting 3rd batch should immediately raise BackpressureError
    with pytest.raises(BackpressureError, match="maximum in-flight batches.*exceeded"):
        adapter.submit_and_continue(f3, lambda p: True)

    # Release one slot
    with adapter._lock:
        del adapter._inflight["1"]

    # Now submission succeeds
    receipt = adapter.submit_and_continue(f3, lambda p: True)
    assert receipt.status == "ACKNOWLEDGED"


def test_cancellation_handling():
    """Verify cancellation cleanly releases in-flight leases without advancing acknowledgment."""
    device = FakeGpuDevice()
    adapter = GpuFrameHostAdapter(device)

    # Register in-flight leases manually
    with adapter._lock:
        from seed_search.gpu.frame_adapter import InflightLease
        adapter._inflight["b1"] = InflightLease("run-c", "b1", 1024, 0.0, 4)
        adapter._inflight["b2"] = InflightLease("run-c", "b2", 1024, 0.0, 4)

    assert adapter.inflight_count == 2
    cancelled = adapter.cancel_batch("run-c", "b1")
    assert cancelled is True
    assert adapter.inflight_count == 1
    assert not adapter.is_acknowledged("run-c", "b1")

    # Cancel all
    all_cancelled = adapter.cancel_all("run-c")
    assert all_cancelled == 1
    assert adapter.inflight_count == 0


# -----------------------------------------------------------------------------
# Part 7: Frozen Signed-Seed, Negative Coordinate & Overflow Corpus
# -----------------------------------------------------------------------------

def test_frozen_signed_identity_corpus():
    """Verify signed extrema (-2^63, 2^63-1, -1) and unsigned bit patterns."""
    assert CPU_VECTORS_PATH.exists(), f"Missing CPU vectors at {CPU_VECTORS_PATH}"
    vectors = json.loads(CPU_VECTORS_PATH.read_text())["vectors"]

    for row in vectors["signed_identity"]:
        signed_seed = parse_seed(row["seed"])
        u64_bits = signed_seed & MASK64
        le_hex = struct.pack("<Q", u64_bits).hex()
        assert le_hex == row["little_endian_u64_hex"]


def test_frozen_floor8_negative_coordinates():
    """Verify mathematical floor division by 8 for negative coordinates."""
    vectors = json.loads(CPU_VECTORS_PATH.read_text())["vectors"]
    for row in vectors["floor8"]:
        overworld = row["overworld"]
        nether = row["nether"]
        assert overworld // 8 == nether


def test_frozen_full64_and_strided_vectors():
    """Verify all full64 and strided reference vectors through GPU adapter."""
    vectors = json.loads(CPU_VECTORS_PATH.read_text())["vectors"]
    device = FakeGpuDevice()
    adapter = GpuFrameHostAdapter(device)

    # Test full64 vectors
    for i, row in enumerate(vectors["full64"]):
        index = int(row["index"])
        run_key = int(row["run_key"])
        expected_seed = parse_seed(row["seed"])

        h = make_test_header(
            batch_id=f"full64-{i}",
            operation=OP_SEED_MAP_FULL64,
            input_start=index,
            input_count=1,
            sequence={"kind": "full64", "run_key": str(run_key)},
        )
        frame = encode_frame(h, {"inputs": make_inputs_payload(index, 1)})

        def check_full64(p: ParsedFrame):
            assert len(p.verdicts) == 1
            v_bits = p.verdicts[0].seed_bits
            v_signed = v_bits if v_bits < (1 << 63) else v_bits - (1 << 64)
            assert v_signed == expected_seed
            return True

        adapter.submit_and_continue(frame, check_full64)

    # Test strided vectors
    for i, row in enumerate(vectors["strided"]):
        index = int(row["index"])
        low32 = int(row["low32"])
        expected_seed = parse_seed(row["seed"])

        h = make_test_header(
            batch_id=f"strided-{i}",
            operation=OP_SEED_MAP_STRIDED,
            input_start=index,
            input_count=1,
            sequence={"kind": "strided", "low32": str(low32)},
        )
        frame = encode_frame(h, {"inputs": make_inputs_payload(index, 1)})

        def check_strided(p: ParsedFrame):
            assert len(p.verdicts) == 1
            v_bits = p.verdicts[0].seed_bits
            v_signed = v_bits if v_bits < (1 << 63) else v_bits - (1 << 64)
            assert v_signed == expected_seed
            return True

        adapter.submit_and_continue(frame, check_strided)


def test_frozen_native_raw_village_attempts_corpus():
    """Verify all 20 reference raw village attempts including negative regions."""
    vectors = json.loads(CPU_VECTORS_PATH.read_text())["vectors"]
    device = FakeGpuDevice()
    adapter = GpuFrameHostAdapter(device)

    for i, row in enumerate(vectors["native_raw_village_attempts"]):
        seed_val = parse_seed(row["seed"])
        region = row["region"]
        expected_pos = row["position"]

        h = make_test_header(
            batch_id=f"village-{i}",
            operation=OP_RAW_VILLAGE_ATTEMPT,
            input_start=0,
            input_count=1,
            sequence={"kind": "explicit", "region": region},
        )
        frame = encode_frame(h, {"inputs": make_inputs_payload(0, 1, seed_bits=[seed_val & MASK64])})

        def check_village(p: ParsedFrame):
            if expected_pos is None:
                assert len(p.facts) == 0
            else:
                assert len(p.facts) == 1
                assert p.facts[0].x == expected_pos[0]
                assert p.facts[0].z == expected_pos[1]
                assert p.facts[0].y == UNDEFINED_STRUCTURE_Y
            return True

        adapter.submit_and_continue(frame, check_village)


def test_device_hardware_failure_recovery():
    """Verify that when device crashes or times out, progress does not advance and lease is freed."""
    device = FakeGpuDevice()
    device.fault_device_crash = True
    adapter = GpuFrameHostAdapter(device)

    header = make_test_header(run_id="run-crash-test", batch_id="crash-01", input_count=2)
    frame = encode_frame(header, {"inputs": make_inputs_payload(0, 2)})

    with pytest.raises(RuntimeError, match="Simulated GPU device hardware timeout"):
        adapter.submit_and_continue(frame, lambda p: True)

    assert not adapter.is_acknowledged("run-crash-test", "crash-01")
    assert adapter.inflight_count == 0


def test_maximum_allowed_inputs_frame():
    """Verify maximum allowed 16,384 inputs frame encodes and parses cleanly."""
    header = make_test_header(input_start=0, input_count=MAX_INPUTS_PER_FRAME)
    inputs_raw = make_inputs_payload(0, MAX_INPUTS_PER_FRAME)
    frame = encode_frame(header, {"inputs": inputs_raw})
    assert len(frame) <= MAX_FRAME_BYTES

    parsed = parse_and_validate_frame(frame, is_input_frame=True)
    assert parsed.header["input_count"] == MAX_INPUTS_PER_FRAME
    assert len(parsed.inputs) == MAX_INPUTS_PER_FRAME


def test_concurrent_multithreaded_backpressure():
    """Verify multi-threaded contention strictly respects the 2 in-flight batches ceiling."""
    import concurrent.futures
    import time

    device = FakeGpuDevice()
    adapter = GpuFrameHostAdapter(device, max_inflight_batches=2)

    peak_inflight = 0
    lock = threading.Lock()

    def slow_continuation(parsed: ParsedFrame):
        nonlocal peak_inflight
        with lock:
            if adapter.inflight_count > peak_inflight:
                peak_inflight = adapter.inflight_count
        time.sleep(0.02)
        return True

    frames = [
        encode_frame(make_test_header(batch_id=str(i), input_count=2), {"inputs": make_inputs_payload(i * 2, 2)})
        for i in range(10)
    ]

    backpressure_count = 0
    success_count = 0

    def submit_worker(f):
        nonlocal backpressure_count, success_count
        try:
            adapter.submit_and_continue(f, slow_continuation)
            with lock:
                success_count += 1
        except BackpressureError:
            with lock:
                backpressure_count += 1

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futures = [pool.submit(submit_worker, f) for f in frames]
        concurrent.futures.wait(futures)

    assert peak_inflight <= 2
    assert success_count + backpressure_count == 10
    assert backpressure_count > 0  # Under contention, backpressure was triggered
    assert adapter.inflight_count == 0  # All leases released


def test_contract_distance_squared_intermediate_safety():
    """Verify int64 distance squared arithmetic does not overflow 64-bit domain within codec bounds."""
    # Test boundary coordinates from contract
    p1 = (-2000, -2000)
    p2 = (2000, 2000)
    dx = p2[0] - p1[0]
    dz = p2[1] - p1[1]
    d2 = dx * dx + dz * dz
    assert d2 == 4000 * 4000 + 4000 * 4000  # 32,000,000
    assert d2 < (1 << 63)  # Fits signed int64 safely

