"""Durable typed codec for catalog packed query rows."""

from collections.abc import Sequence
from collections import namedtuple
import copy
import hashlib
import json
import re
import numpy as np

CODEC_VERSION = 1
MAX_ROWS = 1024
MAX_FEATURES = 2048
MAX_PAYLOAD_BYTES = 16 * 1024 * 1024
ITEM_SIZE = 38
_HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
_VALID_MODES = frozenset({"origin", "recommended", "world_spawn_estimated", "world_spawn_observed"})
EXACT_METADATA_KEYS = frozenset({
    "version", "first4", "feature_order_digest",
    "row_count", "feature_count", "payload_length", "payload_hash"
})

BLOCK_DTYPE = np.dtype([
    ("counts", "<u4", (4,)),
    ("complete", "<u1"),
    ("presence", "<u1"),
    ("d2", "<i8"),
    ("xyz", "<i4", (3,)),
], align=False)


def _require_int(val, name, lo=None, hi=None):
    if type(val) is not int:
        raise TypeError(f"{name} must be int, got {type(val).__name__}")
    if lo is not None and val < lo:
        raise ValueError(f"{name} below minimum {lo}: {val}")
    if hi is not None and val > hi:
        raise ValueError(f"{name} above maximum {hi}: {val}")
    return val


def _feature_digest(features):
    return hashlib.sha256(json.dumps([[f['id'],f['kind']] for f in features],ensure_ascii=True,separators=(',',':')).encode()).hexdigest()


def _features(definition):
    if not isinstance(definition, dict) or not isinstance(definition.get('features'), list):
        raise ValueError('Definition must contain a feature list')
    features=definition['features']
    if len(features)>MAX_FEATURES:raise ValueError('Too many features')
    seen=set()
    for f in features:
        if (not isinstance(f,dict) or not isinstance(f.get('id'),str) or not f['id']
                or len(f['id'])>256 or f['id'] in seen or f.get('kind') not in ('structure_count','biome_witness')):
            raise ValueError('Invalid feature definition')
        seen.add(f['id'])
    return features


def _validate_first4(row, seen_lids=None):
    if not isinstance(row, (list, tuple)) or len(row) != 4:
        raise ValueError("First4 row must have 4 elements [layout_id, anchor, modes, legacy]")
    lid, anchor, modes, legacy = row
    if not isinstance(lid, str) or len(lid) != 64 or not _HEX64_RE.match(lid):
        raise ValueError(f"Invalid layout_id: {lid!r}")
    if seen_lids is not None:
        if lid in seen_lids:
            raise ValueError(f"Duplicate layout_id: {lid}")
        seen_lids.add(lid)
    if not isinstance(anchor, (list, tuple)) or len(anchor) != 2:
        raise ValueError("Anchor must be [x, z]")
    _require_int(anchor[0], "anchor x", -30000000, 30000000)
    _require_int(anchor[1], "anchor z", -30000000, 30000000)
    if not isinstance(modes, (list, tuple)) or not modes or len(modes) != len(set(modes)):
        raise ValueError("Anchor modes must be non-empty unique list")
    if any(not isinstance(m, str) or m not in _VALID_MODES for m in modes):
        raise ValueError("Invalid anchor mode")
    if not isinstance(legacy, dict):
        raise ValueError("Legacy must be a dict")


class LazyBlockSequence(Sequence):
    """Reconstructs packed feature blocks on demand from immutable structured array."""

    def __init__(self, arr, row_idx, features):
        self._arr = arr
        self._row_idx = row_idx
        self._features = tuple(f['kind'] for f in features)

    def __len__(self):
        return len(self._features)

    def __getitem__(self, idx):
        if isinstance(idx, slice):
            return [self[i] for i in range(*idx.indices(len(self)))]
        if idx < 0:
            idx += len(self._features)
        if not (0 <= idx < len(self._features)):
            raise IndexError("Block index out of range")
        item = self._arr[self._row_idx, idx]
        if self._features[idx] == "biome_witness":
            counts = int(item["counts"][0])
        else:
            counts = [int(c) for c in item["counts"]]
        complete = int(item["complete"])
        presence = int(item["presence"])
        if presence == 0:
            distance = None
            witness = None
        elif presence == 1:
            distance = int(item["d2"])
            witness = [int(item["xyz"][0]), None, int(item["xyz"][2])]
        elif presence == 3:
            distance = int(item["d2"])
            witness = [int(item["xyz"][0]), int(item["xyz"][1]), int(item["xyz"][2])]
        else:
            raise ValueError(f"Corrupt presence flag {presence}")
        return [counts, complete, distance, witness]


DecodedPayload = namedtuple('DecodedPayload', 'metadata rows')


def encode(packed_rows, definition):
    """Encode packed rows into (metadata, payload_bytes)."""
    features = _features(definition)

    if not isinstance(packed_rows, (list, tuple)):
        raise TypeError("packed_rows must be a list")
    if len(packed_rows) > MAX_ROWS:
        raise ValueError(f"Row count exceeds {MAX_ROWS}")

    row_count = len(packed_rows)
    feature_count = len(features)
    total_bytes = row_count * feature_count * ITEM_SIZE
    if total_bytes > MAX_PAYLOAD_BYTES:
        raise ValueError(f"Payload exceeds {MAX_PAYLOAD_BYTES} bytes")

    first4 = []
    payload_arr = np.zeros((row_count, feature_count), dtype=BLOCK_DTYPE)
    seen_lids = set()

    for i, row in enumerate(packed_rows):
        if not isinstance(row, (list, tuple)) or len(row) != 5:
            raise ValueError("Row must have 5 elements [layout_id, anchor, modes, legacy, blocks]")
        lid, anchor, modes, legacy, blocks = row
        _validate_first4([lid, anchor, modes, legacy], seen_lids)
        first4.append(copy.deepcopy([lid, anchor, modes, legacy]))

        if not isinstance(blocks, (list, tuple)) or len(blocks) != feature_count:
            raise ValueError("Row blocks length mismatch with features")

        for j, (feature, block) in enumerate(zip(features, blocks)):
            if not isinstance(block, (list, tuple)) or len(block) != 4:
                raise ValueError("Block must have 4 elements [counts, complete, distance, witness]")
            b_counts, b_complete, b_dist, b_wit = block
            complete = _require_int(b_complete, "complete", 0, 15)

            if feature["kind"] == "biome_witness":
                mask = _require_int(b_counts, "biome counts mask", 0, 15)
                c_vals = (mask, 0, 0, 0)
            else:
                if not isinstance(b_counts, (list, tuple)) or len(b_counts) != 4:
                    raise ValueError("Structure counts must be list of 4 ints")
                c_vals = tuple(_require_int(c, "structure count", 0, 200000) for c in b_counts)

            if (b_wit is None) != (b_dist is None):
                raise ValueError("Witness and distance must both be None or both present")

            if b_wit is None:
                presence = 0
                d2 = 0
                xyz = (0, 0, 0)
            else:
                d2 = _require_int(b_dist, "distance", 0, 7200000000000000)
                if not isinstance(b_wit, (list, tuple)) or len(b_wit) != 3:
                    raise ValueError("Witness must be [x, y, z]")
                wx = _require_int(b_wit[0], "witness x", -30000000, 30000000)
                wz = _require_int(b_wit[2], "witness z", -30000000, 30000000)
                wy = b_wit[1]
                if wy is None:
                    presence = 1
                    xyz = (wx, 0, wz)
                else:
                    _require_int(wy, "witness y", -64, 319)
                    presence = 3
                    xyz = (wx, wy, wz)

            payload_arr[i, j]["counts"] = c_vals
            payload_arr[i, j]["complete"] = complete
            payload_arr[i, j]["presence"] = presence
            payload_arr[i, j]["d2"] = d2
            payload_arr[i, j]["xyz"] = xyz

    payload_bytes = payload_arr.tobytes()
    metadata = {
        "version": CODEC_VERSION,
        "first4": first4,
        "feature_order_digest": _feature_digest(features),
        "row_count": row_count,
        "feature_count": feature_count,
        "payload_length": len(payload_bytes),
        "payload_hash": hashlib.sha256(payload_bytes).hexdigest(),
    }
    return metadata, payload_bytes


def decode(metadata, payload_bytes, definition):
    """Decode immutable payload and metadata into DecodedPayload(metadata, rows)."""
    features = _features(definition)

    if not isinstance(metadata, dict) or set(metadata.keys()) != EXACT_METADATA_KEYS:
        raise ValueError("Metadata keys must exactly match specification")
    if type(metadata["version"]) is not int or metadata["version"] != CODEC_VERSION:
        raise ValueError(f"Unsupported codec version: {metadata['version']!r}")

    row_count = metadata["row_count"]
    feature_count = metadata["feature_count"]
    if type(row_count) is not int or type(feature_count) is not int:
        raise TypeError("Row and feature counts must be ints")
    if not (0 <= row_count <= MAX_ROWS) or not (0 <= feature_count <= MAX_FEATURES):
        raise ValueError("Row or feature count out of limits")
    if feature_count != len(features):
        raise ValueError("Feature count does not match definition")

    expected_bytes = row_count * feature_count * ITEM_SIZE
    if expected_bytes > MAX_PAYLOAD_BYTES or type(metadata["payload_length"]) is not int or metadata["payload_length"] != expected_bytes:
        raise ValueError("Invalid payload length in metadata")
    if not isinstance(metadata["payload_hash"], str) or len(metadata["payload_hash"]) != 64 or not _HEX64_RE.match(metadata["payload_hash"]):
        raise ValueError("Invalid payload_hash")
    if metadata["feature_order_digest"] != _feature_digest(features):
        raise ValueError("Feature order digest mismatch")

    first4 = metadata["first4"]
    if not isinstance(first4, list) or len(first4) != row_count:
        raise ValueError("first4 length mismatch with row_count")
    seen_lids = set()
    for r in first4:
        _validate_first4(r, seen_lids)

    if type(payload_bytes) is not bytes:
        raise TypeError("payload_bytes must be immutable bytes")
    if len(payload_bytes) != expected_bytes:
        raise ValueError(f"Payload length {len(payload_bytes)} != expected {expected_bytes}")
    if hashlib.sha256(payload_bytes).hexdigest() != metadata["payload_hash"]:
        raise ValueError("Payload sha256 mismatch")

    arr = np.frombuffer(payload_bytes, dtype=BLOCK_DTYPE).reshape((row_count, feature_count))
    if row_count and feature_count:

        presence = arr["presence"]
        valid_p = (presence == 0) | (presence == 1) | (presence == 3)
        if not np.all(valid_p):
            raise ValueError("Invalid presence flag in payload")

        p0 = (presence == 0)
        if np.any(arr["d2"][p0] != 0):
            raise ValueError("Canonical d2 must be 0 for missing witness")
        if np.any(arr["xyz"][p0] != 0):
            raise ValueError("Canonical xyz must be 0 for missing witness")

        pw = (presence == 1) | (presence == 3)
        d2 = arr["d2"][pw]
        if np.any((d2 < 0) | (d2 > 7200000000000000)):
            raise ValueError("d2 out of range")
        x = arr["xyz"][..., 0][pw]
        z = arr["xyz"][..., 2][pw]
        if np.any((x < -30000000) | (x > 30000000)):
            raise ValueError("X out of range")
        if np.any((z < -30000000) | (z > 30000000)):
            raise ValueError("Z out of range")

        p1 = (presence == 1)
        if np.any(arr["xyz"][p1, 1] != 0):
            raise ValueError("Canonical y must be 0 for presence 1")

        p3 = (presence == 3)
        y = arr["xyz"][p3, 1]
        if np.any((y < -64) | (y > 319)):
            raise ValueError("Y out of range")

        if np.any(arr["complete"] > 15):
            raise ValueError("Complete mask out of range")

        for j, feat in enumerate(features):
            col = arr["counts"][:, j, :]
            if feat["kind"] == "biome_witness":
                if np.any(col[:, 0] > 15) or np.any(col[:, 1:] != 0):
                    raise ValueError(f"Invalid biome mask for feature {feat['id']}")
            else:
                if np.any(col > 200000):
                    raise ValueError(f"Structure count out of range for feature {feat['id']}")

    owned_metadata = copy.deepcopy(metadata)
    rows = []
    for i, r in enumerate(owned_metadata['first4']):
        rows.append([r[0], r[1], r[2], r[3], LazyBlockSequence(arr, i, features)])
    return DecodedPayload(owned_metadata, rows)
