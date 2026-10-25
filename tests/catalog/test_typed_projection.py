"""Tests for catalog durable typed codec."""

import copy
import hashlib
import numpy as np
import pytest

from seed_search.catalog.typed_projection import (
    CODEC_VERSION,
    encode,
    decode,
    BLOCK_DTYPE,
    LazyBlockSequence,
    DecodedPayload,
)

SAMPLE_DEF = {
    "features": [
        {"id": "feat_biome", "kind": "biome_witness", "dimension": "overworld"},
        {"id": "feat_struct", "kind": "structure_count", "dimension": "overworld"},
    ]
}

VALID_HEX = "a" * 64


def _make_row(lid=VALID_HEX, anchor=None, modes=None, legacy=None, blocks=None):
    return [
        lid,
        [0, 0] if anchor is None else anchor,
        ["origin"] if modes is None else modes,
        {} if legacy is None else legacy,
        [
            [7, 3, None, None],
            [[10, 20, 30, 40], 5, 1000, [100, 64, -200]],
        ] if blocks is None else blocks,
    ]


def test_round_trip_basic():
    rows = [
        _make_row("1" * 64, blocks=[[0, 0, None, None], [[0, 0, 0, 0], 0, 0, [0, 0, 0]]]),
        _make_row("2" * 64, blocks=[[15, 15, 500, [10, None, 20]], [[200000, 1, 2, 3], 15, 7200000000000000, [30000000, 319, -30000000]]]),
    ]
    meta, payload = encode(rows, SAMPLE_DEF)
    assert meta["version"] == CODEC_VERSION
    assert meta["row_count"] == 2
    assert meta["feature_count"] == 2
    assert meta["payload_length"] == len(payload) == 2 * 2 * 38
    assert meta["payload_hash"] == hashlib.sha256(payload).hexdigest()

    decoded = decode(meta, payload, SAMPLE_DEF)
    assert isinstance(decoded, DecodedPayload)
    assert len(decoded.rows) == 2

    r0_blocks = decoded.rows[0][4]
    assert isinstance(r0_blocks, LazyBlockSequence)
    assert len(r0_blocks) == 2
    assert r0_blocks[0] == [0, 0, None, None]
    assert r0_blocks[1] == [[0, 0, 0, 0], 0, 0, [0, 0, 0]]

    r1_blocks = decoded.rows[1][4]
    assert r1_blocks[0] == [15, 15, 500, [10, None, 20]]
    assert r1_blocks[1] == [[200000, 1, 2, 3], 15, 7200000000000000, [30000000, 319, -30000000]]


def test_boundary_values():
    rows = [
        _make_row("a" * 64, anchor=[-30000000, 30000000], blocks=[
            [0, 0, None, None],
            [[0, 200000, 0, 200000], 15, 7200000000000000, [-30000000, -64, 30000000]],
        ]),
        _make_row("b" * 64, anchor=[30000000, -30000000], blocks=[
            [15, 15, 0, [0, None, 0]],
            [[200000, 0, 200000, 0], 0, 1, [30000000, 319, -30000000]],
        ]),
    ]
    meta, payload = encode(rows, SAMPLE_DEF)
    decoded = decode(meta, payload, SAMPLE_DEF)
    assert decoded.rows[0][4][1][3] == [-30000000, -64, 30000000]
    assert decoded.rows[1][4][0][3] == [0, None, 0]


def test_empty_rows():
    meta, payload = encode([], SAMPLE_DEF)
    assert meta["row_count"] == 0
    assert len(payload) == 0
    decoded = decode(meta, payload, SAMPLE_DEF)
    assert len(decoded.rows) == 0


def test_corrupt_hash_and_size():
    meta, payload = encode([_make_row()], SAMPLE_DEF)
    corrupt_payload = bytearray(payload)
    corrupt_payload[0] ^= 0xFF
    with pytest.raises(ValueError, match="sha256 mismatch"):
        decode(meta, bytes(corrupt_payload), SAMPLE_DEF)

    with pytest.raises(ValueError, match="Payload length"):
        decode(meta, payload[:-1], SAMPLE_DEF)
    with pytest.raises(ValueError, match="Payload length"):
        decode(meta, payload + b"\x00", SAMPLE_DEF)


def test_corrupt_metadata_keys_and_version():
    meta, payload = encode([_make_row()], SAMPLE_DEF)
    bad_meta = copy.deepcopy(meta)
    del bad_meta["payload_hash"]
    with pytest.raises(ValueError, match="Metadata keys"):
        decode(bad_meta, payload, SAMPLE_DEF)

    bad_meta = copy.deepcopy(meta)
    bad_meta["extra"] = 123
    with pytest.raises(ValueError, match="Metadata keys"):
        decode(bad_meta, payload, SAMPLE_DEF)

    bad_meta = copy.deepcopy(meta)
    bad_meta["version"] = 99
    with pytest.raises(ValueError, match="Unsupported codec version"):
        decode(bad_meta, payload, SAMPLE_DEF)


def test_corrupt_feature_order():
    meta, payload = encode([_make_row()], SAMPLE_DEF)
    reversed_def = {"features": list(reversed(SAMPLE_DEF["features"]))}
    with pytest.raises(ValueError, match="Feature order digest mismatch"):
        decode(meta, payload, reversed_def)


def test_corrupt_payload_values():
    valid_meta, valid_payload = encode([_make_row()], SAMPLE_DEF)
    arr = np.frombuffer(valid_payload, dtype=BLOCK_DTYPE).copy().reshape(1, 2)

    arr["presence"][0, 0] = 2
    raw = arr.tobytes()
    bad_meta = {
        "version": CODEC_VERSION, "first4": [_make_row()[:4]],
        "feature_order_digest": valid_meta["feature_order_digest"],
        "row_count": 1, "feature_count": 2, "payload_length": len(raw),
        "payload_hash": hashlib.sha256(raw).hexdigest(),
    }
    with pytest.raises(ValueError, match="Invalid presence"):
        decode(bad_meta, raw, SAMPLE_DEF)

    arr = np.frombuffer(valid_payload, dtype=BLOCK_DTYPE).copy().reshape(1, 2)
    arr["counts"][0, 1, 0] = 200001
    raw = arr.tobytes()
    bad_meta["payload_length"] = len(raw)
    bad_meta["payload_hash"] = hashlib.sha256(raw).hexdigest()
    with pytest.raises(ValueError, match="Structure count out of range"):
        decode(bad_meta, raw, SAMPLE_DEF)

    arr = np.frombuffer(valid_payload, dtype=BLOCK_DTYPE).copy().reshape(1, 2)
    arr["presence"][0, 0] = 0
    arr["d2"][0, 0] = 42
    raw = arr.tobytes()
    bad_meta["payload_length"] = len(raw)
    bad_meta["payload_hash"] = hashlib.sha256(raw).hexdigest()
    with pytest.raises(ValueError, match="Canonical d2 must be 0"):
        decode(bad_meta, raw, SAMPLE_DEF)

    arr = np.frombuffer(valid_payload, dtype=BLOCK_DTYPE).copy().reshape(1, 2)
    arr["presence"][0, 1] = 1
    arr["xyz"][0, 1, 1] = 50
    raw = arr.tobytes()
    bad_meta["payload_length"] = len(raw)
    bad_meta["payload_hash"] = hashlib.sha256(raw).hexdigest()
    with pytest.raises(ValueError, match="Canonical y must be 0"):
        decode(bad_meta, raw, SAMPLE_DEF)


def test_input_validation():
    bad_row = _make_row(blocks=[[True, 3, None, None], [[1, 2, 3, 4], 0, None, None]])
    with pytest.raises(TypeError, match="must be int"):
        encode([bad_row], SAMPLE_DEF)

    bad_row = _make_row(blocks=[[1, 1, 100, None], [[1, 2, 3, 4], 0, None, None]])
    with pytest.raises(ValueError, match="Witness and distance"):
        encode([bad_row], SAMPLE_DEF)

    r1 = _make_row("c" * 64)
    r2 = _make_row("c" * 64)
    with pytest.raises(ValueError, match="Duplicate layout_id"):
        encode([r1, r2], SAMPLE_DEF)

    meta, payload = encode([_make_row()], SAMPLE_DEF)
    with pytest.raises(TypeError, match="must be immutable bytes"):
        decode(meta, memoryview(bytearray(payload)), SAMPLE_DEF)


def test_readonly_view_over_mutable_storage_is_rejected():
    meta, payload = encode([_make_row()], SAMPLE_DEF)
    view = memoryview(bytearray(payload)).toreadonly()
    with pytest.raises((TypeError, ValueError)):
        decode(meta, view, SAMPLE_DEF)


@pytest.mark.parametrize('key,value', [('version', True), ('payload_length', 76.0)])
def test_metadata_scalar_types_are_exact(key, value):
    meta, payload = encode([_make_row()], SAMPLE_DEF)
    meta[key] = value
    with pytest.raises((TypeError, ValueError)):
        decode(meta, payload, SAMPLE_DEF)


def test_unknown_feature_kind_rejected():
    definition = copy.deepcopy(SAMPLE_DEF)
    definition['features'][1]['kind'] = 'not-a-feature-kind'
    with pytest.raises((TypeError, ValueError)):
        encode([_make_row()], definition)


def test_decoded_rows_own_metadata_and_feature_kinds():
    definition = copy.deepcopy(SAMPLE_DEF)
    meta, payload = encode([_make_row()], definition)
    decoded = decode(meta, payload, definition)
    meta['first4'][0][1][0] = 99
    definition['features'][0]['kind'] = 'structure_count'
    assert decoded.rows[0][1][0] == 0
    assert decoded.rows[0][4][0][0] == 7
