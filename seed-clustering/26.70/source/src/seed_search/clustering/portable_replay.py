"""In-memory portable replay parity verification for archived v3 cases (no disk or CLI)."""
from contextlib import contextmanager
import json

import numpy as np

from . import campaign as C, sampling as S

KIND_A_COPIES = 64
KIND_A_MAX_BUFFER_BYTES = 4 << 30


class ReplayError(RuntimeError):
    """Raised when a portable replay case is invalid or fails parity verification."""


def _require_int(value, name, *, minimum=None, maximum=None):
    if type(value) is not int:
        raise ReplayError(f'{name} must be an int, got {type(value).__name__}')
    if minimum is not None and value < minimum:
        raise ReplayError(f'{name} must be >= {minimum}, got {value}')
    if maximum is not None and value > maximum:
        raise ReplayError(f'{name} must be <= {maximum}, got {value}')
    return value


def _parse_signed_seed(seed_str):
    if not isinstance(seed_str, str):
        raise ReplayError(f'seed must be a signed decimal string, got {type(seed_str).__name__}')
    try:
        seed_int = int(seed_str, 10)
    except ValueError as exc:
        raise ReplayError(f'seed {seed_str!r} is not a valid decimal integer') from exc
    if str(seed_int) != seed_str or not -(1 << 63) <= seed_int < (1 << 63):
        raise ReplayError(f'seed {seed_str!r} is not a canonical signed 64-bit decimal string')
    return seed_int & S.M64


def _strip_top_telemetry(record):
    if not isinstance(record, dict):
        raise ReplayError(f'Record must be a dict, got {type(record).__name__}')
    return json.loads(json.dumps({k: v for k, v in record.items() if k not in C.TELEMETRY}, default=str))


def _normalize_a_record(record, expected_index, *, label):
    if not isinstance(record, dict):
        raise ReplayError(f'{label} record must be a dict, got {type(record).__name__}')
    if record.get('index') != expected_index:
        raise ReplayError(f'{label} top-level index {record.get("index")!r} != expected {expected_index}')
    anchors = record.get('anchors')
    if not isinstance(anchors, list) or not anchors:
        raise ReplayError(f'{label} record must have a nonempty anchors list')
    norm_anchors = []
    for i, anchor in enumerate(anchors):
        if not isinstance(anchor, dict):
            raise ReplayError(f'{label} anchor[{i}] must be a dict')
        if anchor.get('index') != expected_index:
            raise ReplayError(f'{label} anchor[{i}] index {anchor.get("index")!r} != expected {expected_index}')
        norm_anchors.append({**anchor, 'index': 0})
    cleaned = {k: v for k, v in record.items() if k not in C.TELEMETRY}
    cleaned['index'] = 0
    cleaned['anchors'] = norm_anchors
    return json.loads(json.dumps(cleaned, default=str))


@contextmanager
def _temporary_buffer_limit(evaluator, limit):
    policy = getattr(getattr(evaluator, 'proto', None), 'policy', None)
    if policy is None or not hasattr(policy, 'max_buffer_bytes'):
        yield
        return
    previous = policy.max_buffer_bytes
    policy.max_buffer_bytes = limit
    try:
        yield
    finally:
        policy.max_buffer_bytes = previous


def _validate_evaluators(evaluators):
    if not isinstance(evaluators, (list, tuple)) or not evaluators:
        raise ReplayError('evaluators must be a nonempty list or tuple')
    for i, ev in enumerate(evaluators):
        if not callable(getattr(ev, 'evaluate', None)):
            raise ReplayError(f'evaluator[{i}] does not provide a callable evaluate(seeds, start)')
    return list(evaluators)


def _evaluate_and_view(ev, seeds, start, *, is_kind_a):
    batch = np.array(seeds, dtype=np.uint64, copy=True)
    if is_kind_a:
        with _temporary_buffer_limit(ev, KIND_A_MAX_BUFFER_BYTES):
            out, receipt = ev.evaluate(batch, start)
    else:
        out, receipt = ev.evaluate(batch, start)
    if not isinstance(receipt, dict):
        raise ReplayError('Evaluator returned a non-dict receipt')
    missing = [k for k in C.RECEIPT_FIELDS if k not in receipt]
    if missing:
        raise ReplayError(f'Evaluator receipt missing fields: {missing}')
    if 'verdicts' not in receipt or not isinstance(receipt['verdicts'], list):
        raise ReplayError('Evaluator receipt missing verdicts list')
    if receipt['inputs'] != len(batch):
        raise ReplayError(f'Evaluator receipt inputs {receipt["inputs"]!r} != {len(batch)}')
    if not isinstance(out, (list, tuple)):
        raise ReplayError('Evaluator returned non-sequence qualifying outputs')
    view = C.evaluation_view(batch, out, receipt)
    return out, receipt, view


def _run_kind_a(case, evaluators):
    for key in ('seed', 'start', 'record'):
        if key not in case:
            raise ReplayError(f"Kind 'a' case missing required key {key!r}")
    seed_str = case['seed']
    unsigned_seed = _parse_signed_seed(seed_str)
    start = _require_int(case['start'], 'start', minimum=0)
    saved_record = case['record']
    if not isinstance(saved_record, dict):
        raise ReplayError('Kind \'a\' saved record must be a dict')
    if 'seed' not in saved_record or str(saved_record['seed']) != seed_str:
        raise ReplayError(f"Kind 'a' saved record seed {saved_record.get('seed')!r} != {seed_str!r}")
    expected_record = _normalize_a_record(saved_record, start, label="Kind 'a' saved")

    seeds = np.full(KIND_A_COPIES, unsigned_seed, dtype=np.uint64)
    expected_offsets = set(range(KIND_A_COPIES))
    reference_view = None
    total = 0

    for idx, ev in enumerate(evaluators):
        out, _, view = _evaluate_and_view(ev, seeds, start, is_kind_a=True)
        if len(out) != KIND_A_COPIES:
            raise ReplayError(f"Evaluator[{idx}] returned {len(out)} qualifiers for kind 'a', expected {KIND_A_COPIES}")
        entries = []
        for item in out:
            if not isinstance(item, (list, tuple)) or len(item) != 3:
                raise ReplayError(f'Evaluator[{idx}] returned malformed qualifier entry')
            off, _, rec = item
            if type(off) is not int and not isinstance(off, np.integer) or isinstance(off, bool):
                raise ReplayError(f'Evaluator[{idx}] returned invalid offset {off!r}')
            entries.append((int(off), rec))
        offsets = [off for off, _ in entries]
        if len(set(offsets)) != KIND_A_COPIES or set(offsets) != expected_offsets:
            raise ReplayError(f"Evaluator[{idx}] offset set {sorted(set(offsets))} != expected 0..{KIND_A_COPIES - 1}")
        for off_int, rec in entries:
            if not isinstance(rec, dict):
                raise ReplayError(f'Evaluator[{idx}] offset {off_int}: record is not a dict')
            if 'seed' not in rec or str(rec['seed']) != seed_str:
                raise ReplayError(f'Evaluator[{idx}] offset {off_int}: seed {rec.get("seed")!r} != {seed_str!r}')
            actual_record = _normalize_a_record(rec, start + off_int, label=f'Evaluator[{idx}] offset {off_int}')
            if actual_record != expected_record:
                raise ReplayError(f'Evaluator[{idx}] offset {off_int}: normalized record differs from saved record')
        if reference_view is None:
            reference_view = view
        elif view != reference_view:
            raise ReplayError(f'Evaluator[{idx}] C.evaluation_view differs from evaluator[0]')
        total += len(seeds)
    return total


def _validate_unit(unit):
    if not isinstance(unit, dict):
        raise ReplayError('unit must be a dict')
    kind = unit.get('kind')
    if kind == 'family':
        _require_int(unit.get('low32'), 'unit.low32', minimum=0, maximum=S.M32)
        _require_int(unit.get('offset'), 'unit.offset', minimum=0, maximum=S.M32)
        stride = _require_int(unit.get('stride'), 'unit.stride', minimum=1, maximum=S.M32)
        if stride % 2 == 0:
            raise ReplayError(f'unit.stride must be odd, got {stride}')
    elif kind in ('sibling32', 'sibling48'):
        _require_int(unit.get('low32'), 'unit.low32', minimum=0, maximum=S.M32)
        _require_int(unit.get('offset'), 'unit.offset', minimum=0, maximum=S.M32)
        stride = _require_int(unit.get('stride'), 'unit.stride', minimum=1, maximum=S.M32)
        if stride % 2 == 0:
            raise ReplayError(f'unit.stride must be odd, got {stride}')
    else:
        raise ReplayError(f'Unsupported unit kind {kind!r} for kind b replay')


def _parse_b_records(records, count, seeds):
    if not isinstance(records, dict):
        raise ReplayError("Kind 'b' records must be a dict")
    parsed = {}
    for key, rec in records.items():
        if not isinstance(key, str):
            raise ReplayError(f"Kind 'b' record key {key!r} must be a decimal offset string")
        try:
            off = int(key, 10)
        except ValueError as exc:
            raise ReplayError(f"Kind 'b' record key {key!r} is not a valid offset") from exc
        if str(off) != key or not 0 <= off < count:
            raise ReplayError(f"Kind 'b' record key {key!r} is outside [0, {count})")
        if not isinstance(rec, dict):
            raise ReplayError(f"Kind 'b' saved record at offset {off} must be a dict")
        expected_seed = str(S.signed(int(seeds[off])))
        if 'seed' not in rec or str(rec['seed']) != expected_seed:
            raise ReplayError(f"Kind 'b' saved record at offset {off}: seed {rec.get('seed')!r} != {expected_seed!r}")
        parsed[off] = (expected_seed, _strip_top_telemetry(rec))
    return parsed


def _run_kind_b(case, evaluators):
    for key in ('unit', 'start', 'end', 'receipt', 'verdicts', 'records'):
        if key not in case:
            raise ReplayError(f"Kind 'b' case missing required key {key!r}")
    _validate_unit(case['unit'])
    start = _require_int(case['start'], 'start', minimum=0)
    end = _require_int(case['end'], 'end', minimum=start + 1, maximum=1 << 32)
    count = end - start

    saved_receipt = case['receipt']
    if not isinstance(saved_receipt, dict):
        raise ReplayError("Kind 'b' receipt must be a dict")
    missing_receipt = [k for k in C.RECEIPT_FIELDS if k not in saved_receipt]
    if missing_receipt:
        raise ReplayError(f"Kind 'b' saved receipt missing fields: {missing_receipt}")
    if saved_receipt['inputs'] != count:
        raise ReplayError(f"Kind 'b' saved receipt inputs {saved_receipt['inputs']!r} != {count}")

    saved_verdicts = case['verdicts']
    if not isinstance(saved_verdicts, list):
        raise ReplayError("Kind 'b' verdicts must be a list")

    seeds = np.ascontiguousarray(C.unit_seeds(case['unit'], start, end), dtype=np.uint64)
    if len(seeds) != count:
        raise ReplayError(f'Recreated seed count {len(seeds)} != {count}')
    saved_records = _parse_b_records(case['records'], count, seeds)
    expected_offsets = set(saved_records)

    reference_view = None
    total = 0

    for idx, ev in enumerate(evaluators):
        out, receipt, view = _evaluate_and_view(ev, seeds, start, is_kind_a=False)
        for field, expected_val in saved_receipt.items():
            if field not in receipt or receipt[field] != expected_val:
                raise ReplayError(
                    f'Evaluator[{idx}] receipt field {field!r} {receipt.get(field)!r} != saved {expected_val!r}'
                )
        if receipt['verdicts'] != saved_verdicts:
            raise ReplayError(f'Evaluator[{idx}] verdicts differ from saved verdicts')
        if len(out) != len(saved_records):
            raise ReplayError(
                f"Evaluator[{idx}] returned {len(out)} qualifiers for kind 'b', expected {len(saved_records)}"
            )
        seen_offsets = []
        for item in out:
            if not isinstance(item, (list, tuple)) or len(item) != 3:
                raise ReplayError(f'Evaluator[{idx}] returned malformed qualifier entry')
            off, _, rec = item
            if type(off) is not int and not isinstance(off, np.integer) or isinstance(off, bool):
                raise ReplayError(f'Evaluator[{idx}] returned invalid offset {off!r}')
            off_int = int(off)
            seen_offsets.append(off_int)
            if off_int not in saved_records:
                raise ReplayError(f'Evaluator[{idx}] returned unexpected qualifying offset {off_int}')
            expected_seed, expected_rec = saved_records[off_int]
            if not isinstance(rec, dict):
                raise ReplayError(f'Evaluator[{idx}] offset {off_int}: record is not a dict')
            if 'seed' not in rec or str(rec['seed']) != expected_seed:
                raise ReplayError(f'Evaluator[{idx}] offset {off_int}: seed {rec.get("seed")!r} != {expected_seed!r}')
            if _strip_top_telemetry(rec) != expected_rec:
                raise ReplayError(f'Evaluator[{idx}] offset {off_int}: full record differs from saved record')
        if len(set(seen_offsets)) != len(saved_records) or set(seen_offsets) != expected_offsets:
            raise ReplayError(
                f'Evaluator[{idx}] qualifying offset set {sorted(set(seen_offsets))} != expected {sorted(expected_offsets)}'
            )
        if reference_view is None:
            reference_view = view
        elif view != reference_view:
            raise ReplayError(f'Evaluator[{idx}] C.evaluation_view differs from evaluator[0]')
        total += len(seeds)
    return total


def run_case(case, evaluators):
    """Replay one portable parity case ('a' or 'b') against one or more evaluators.

    Returns the total number of seed evaluations executed across the supplied evaluators.
    """
    if not isinstance(case, dict):
        raise ReplayError(f'case must be a dict, got {type(case).__name__}')
    evs = _validate_evaluators(evaluators)
    kind = case.get('kind')
    if kind == 'a':
        return _run_kind_a(case, evs)
    if kind == 'b':
        return _run_kind_b(case, evs)
    raise ReplayError(f'Unknown portable replay case kind: {kind!r}')
