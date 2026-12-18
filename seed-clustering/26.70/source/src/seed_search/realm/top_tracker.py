"""In-memory Top-50 candidate tracker with pure arithmetic ordering and persistence.

Maintains the top 50 discovered realm candidate seeds in memory with zero
per-batch disk bottleneck, matching the exact candidate_leaderboard_v2 ordering.
Provides O(1) cutoff score inspection and periodic serialization to JSON/SQLite.

Publishing is change-driven: the tracker starts dirty, any accepted observe()
marks it dirty again, and publish() clears the flag only after all three JSON
files and the SQLite rows are written.

Scan cutoff and reporting rank. Both come from the same key (_extract_key): the
record wrapper's ranking fields first, then the first anchor's. Native pipeline
wrappers are seed rows, which carry no ranking fields, so the key is the anchor's
baseline_score_observed, deficit_categories, radial_key, origin_distance_squared,
evaluation_center and id. cutoff_score() is that score at the capacity-th place
(winners plus reserves) and is the only value passed to the native sweep. A
rescore rewrites candidate payloads, but for master_seed_blueprint_v1 candidates
(the only contract the native pipeline writes) every rescore path computes these
fields from fixed formulas and the record itself: the bonus/score weights a
rescore may change are never read. The rescored key therefore equals the scan
key, and a resume after a rescore replays the same cutoff
(tests/test_2670_leaderboard.py checks this).
"""
import copy
import heapq
import json
import sqlite3
import time
from typing import Any, Dict, List, Optional, Tuple


def committed_record(seed_payload, candidate_payload):
    """Leaderboard record for one committed candidate row: its seed row with the anchor attached.

    The scan, resume replay and rescore rebuild all use this one shape.
    """
    candidate = json.loads(candidate_payload)
    if seed_payload is None:
        record = {'seed': str(candidate.get('seed', ''))}
    else:
        record = json.loads(seed_payload)
        record.pop('anchor_ids', None)
    record['anchors'] = [candidate]
    return record


def replay_committed(tracker, db, *, batch_rows=256):
    """Observe every committed candidate in id order, reading in bounded batches."""
    cursor = db.execute(
        'SELECT s.result,c.result FROM candidates c LEFT JOIN seeds s ON s.idx=c.idx ORDER BY c.id')
    while rows := cursor.fetchmany(batch_rows):
        for seed_payload, candidate_payload in rows:
            tracker.observe(committed_record(seed_payload, candidate_payload))


class RevStr:
    """Reversed string wrapper for binary lexical comparison in min-heaps.

    In a min-heap storing (key, ...), smaller keys represent worse candidates.
    ORDER_V2 orders candidates by `id ASC` (smaller lexical ID is better).
    Therefore, a better candidate (smaller id) must have a larger RevStr key,
    and a worse candidate (larger id) must have a smaller RevStr key.
    """
    __slots__ = ('s',)

    def __init__(self, s: str):
        self.s = str(s)

    def __lt__(self, other: Any) -> bool:
        if isinstance(other, RevStr):
            return self.s > other.s
        return self.s > str(other)

    def __le__(self, other: Any) -> bool:
        if isinstance(other, RevStr):
            return self.s >= other.s
        return self.s >= str(other)

    def __gt__(self, other: Any) -> bool:
        if isinstance(other, RevStr):
            return self.s < other.s
        return self.s < str(other)

    def __ge__(self, other: Any) -> bool:
        if isinstance(other, RevStr):
            return self.s <= other.s
        return self.s <= str(other)

    def __eq__(self, other: Any) -> bool:
        if isinstance(other, RevStr):
            return self.s == other.s
        return self.s == str(other)

    def __ne__(self, other: Any) -> bool:
        if isinstance(other, RevStr):
            return self.s != other.s
        return self.s != str(other)

    def __repr__(self) -> str:
        return f"RevStr({self.s!r})"


def _first_not_none(*values):
    for value in values:
        if value is not None:
            if isinstance(value, bool):
                raise ValueError('Boolean rank value')
            return int(value)
    return 0


class Top50Tracker:
    """Bounded in-memory priority queue maintaining the top N candidates."""

    def __init__(self, capacity: int = 50, *, winner_limit=None, reserve_policy=None):
        if capacity < 1:
            raise ValueError("Capacity must be at least 1")
        self.capacity = capacity
        self.winner_limit = capacity if winner_limit is None else winner_limit
        if type(self.winner_limit) is not int or not 0 <= self.winner_limit <= capacity:
            raise ValueError("Invalid winner limit")
        self.reserve_policy = reserve_policy
        # Min-heap storing tuples: (sort_key, insertion_index, record)
        # sort_key is constructed so that WORSE candidates have SMALLER keys,
        # placing the worst candidate among the top N at root (index 0).
        self._heap: List[Tuple[Tuple[Any, ...], int, Dict[str, Any]]] = []
        self._seed_map: Dict[str, Tuple[Tuple[Any, ...], int, Dict[str, Any]]] = {}
        self._counter: int = 0
        # Start dirty so the first publish repairs stale or missing JSON and SQL.
        self.dirty: bool = True
        self.publishes: int = 0
        self.publish_seconds: float = 0.0

    def _extract_seed(self, record: Dict[str, Any]) -> str:
        s = record.get('seed')
        if s is None:
            anchor = record['anchors'][0] if (isinstance(record.get('anchors'), list) and record['anchors']) else record
            s = anchor.get('seed')
        return str(s) if s is not None else ''

    def _extract_key(self, record: Dict[str, Any]) -> Tuple[int, int, int, int, int, int, int, RevStr]:
        """Extract arithmetic ranking tuple matching ORDER_V2.

        ORDER_V2: ranking_tier ASC, smart_score DESC, unmet_requirements ASC,
                  radial_key ASC, origin_distance_squared ASC, eval_cx ASC, eval_cz ASC, id ASC.

        For min-heap (worst at root), worse candidate must have smaller key:
        - tier: higher is worse -> -tier
        - score: lower is worse -> +score
        - misses: higher is worse -> -misses
        - radial_key: higher is worse -> -radial_key
        - orig_dist_sq: higher is worse -> -orig_dist_sq
        - eval_cx: higher is worse -> -eval_cx
        - eval_cz: higher is worse -> -eval_cz
        - id: higher is worse -> RevStr(raw_id)
        """
        anchor = record['anchors'][0] if (isinstance(record.get('anchors'), list) and record['anchors']) else record

        # Tier: 0 for PREDICTED/VERIFIED, 1 for PENDING, 2 for FAILED/NEAR_MISS
        if 'ranking_tier' in record:
            tier = int(record['ranking_tier'])
        elif 'ranking_tier' in anchor:
            tier = int(anchor['ranking_tier'])
        else:
            qual = record.get('qualification') or anchor.get('qualification')
            if qual in ('VERIFIED', 'PREDICTED'):
                tier = 0
            elif qual == 'PENDING':
                tier = 1
            else:
                tier = 2

        score = _first_not_none(
            record.get('baseline_score_observed'),
            anchor.get('baseline_score_observed'),
            record.get('baseline_score'),
            anchor.get('baseline_score'),
            record.get('smart_score'),
            anchor.get('smart_score'),
            (record.get('ranking', {}).get('score') if isinstance(record.get('ranking'), dict) else None),
            (anchor.get('ranking', {}).get('score') if isinstance(anchor.get('ranking'), dict) else None)
        )

        deficits = record.get('deficit_categories') or anchor.get('deficit_categories')
        misses = len(deficits) if isinstance(deficits, list) else int(record.get('unmet_requirements', anchor.get('unmet_requirements', 0)))

        radial_key = _first_not_none(
            record.get('radial_key'),
            anchor.get('radial_key'),
            (record.get('ranking', {}).get('radial_key') if isinstance(record.get('ranking'), dict) else None),
            (anchor.get('ranking', {}).get('radial_key') if isinstance(anchor.get('ranking'), dict) else None)
        )

        orig_dist_sq = _first_not_none(
            record.get('origin_distance_squared'),
            anchor.get('origin_distance_squared'),
            (record.get('ranking', {}).get('origin_distance_squared') if isinstance(record.get('ranking'), dict) else None),
            (anchor.get('ranking', {}).get('origin_distance_squared') if isinstance(anchor.get('ranking'), dict) else None)
        )

        center = record.get('evaluation_center') or anchor.get('evaluation_center')
        if not center or len(center) < 2:
            cx, cz = 0, 0
        else:
            cx, cz = int(center[0]), int(center[1])

        raw_id = str(record.get('id') or anchor.get('id') or record.get('seed') or anchor.get('seed') or '')

        return (-tier, score, -misses, -radial_key, -orig_dist_sq, -cx, -cz, RevStr(raw_id))

    def observe(self, record: Dict[str, Any]) -> bool:
        """Observe a candidate record; an accepted record (True) marks the tracker dirty.

        That includes a reserve-only change and a better record for a seed already held.
        An equal-key record for a held seed is ignored and changes nothing.
        """
        accepted = self._observe(record)
        if accepted:
            self.dirty = True
        return accepted

    def _observe(self, record: Dict[str, Any]) -> bool:
        """Observe a candidate record. Returns True if accepted into top N, False otherwise.

        Deduplicates by seed: if the exact same seed already exists in the heap,
        updates it only if the new record is better, avoiding duplicate slots.
        Deep copies record on insertion so external mutations don't invalidate heap keys.
        """
        record_copy = copy.deepcopy(record)
        key = self._extract_key(record_copy)
        seed = self._extract_seed(record_copy)

        if seed != '' and seed in self._seed_map:
            existing_entry = self._seed_map[seed]
            existing_key = existing_entry[0]
            if key <= existing_key:
                return False
            # Better observation for the same seed: replace it in-place
            self._counter += 1
            new_entry = (key, self._counter, record_copy)
            self._seed_map[seed] = new_entry
            old_counter = existing_entry[1]
            for i, item in enumerate(self._heap):
                if item[1] == old_counter:
                    self._heap[i] = new_entry
                    heapq.heapify(self._heap)
                    break
            return True

        self._counter += 1
        entry = (key, self._counter, record_copy)

        if len(self._heap) < self.capacity:
            heapq.heappush(self._heap, entry)
            if seed != '':
                self._seed_map[seed] = entry
            return True

        # When at capacity, compare with current 50th-best (the heap root)
        if key > self._heap[0][0]:
            popped = heapq.heappushpop(self._heap, entry)
            popped_seed = self._extract_seed(popped[2])
            if popped_seed != '' and popped_seed in self._seed_map:
                del self._seed_map[popped_seed]
            if seed != '':
                self._seed_map[seed] = entry
            return True

        return False

    def cutoff_score(self) -> Optional[int]:
        """Return the minimum score required to displace the current Nth-best candidate.

        A scalar score is safe only when every occupied slot has the best ranking tier.
        """
        if len(self._heap) < self.capacity or self._heap[0][0][0] != 0:
            return None
        return self._heap[0][0][1]

    def cutoff_key(self) -> Optional[Tuple[Any, ...]]:
        """Return the raw sorting key of the Nth-best candidate."""
        if len(self._heap) < self.capacity:
            return None
        return self._heap[0][0]

    def __len__(self) -> int:
        return len(self._heap)

    def top_records(self) -> List[Dict[str, Any]]:
        """Return records sorted from Rank 1 (best) to Rank N (worst)."""
        # In our heap, larger key is better. So descending order gives Rank 1 first.
        sorted_entries = sorted(self._heap, key=lambda item: item[0], reverse=True)
        return [copy.deepcopy(item[2]) for item in sorted_entries]

    def publish(self, path: str, db_or_conn: Any, *, force: bool = False) -> bool:
        """Write the JSON files and the SQLite rows if anything changed (or if forced).

        Returns True if it wrote. The dirty flag is cleared only after every write
        succeeded; a failure leaves it set and propagates to the caller.
        """
        if not (self.dirty or force):
            return False
        before = time.perf_counter()
        try:
            self.save_to_json(path)
            self.flush(db_or_conn)
        finally:
            self.publish_seconds += time.perf_counter() - before
        self.dirty = False
        self.publishes += 1
        return True

    def save_to_json(self, path: str) -> None:
        """Atomically dump current top records to a JSON file."""
        records = self.top_records()
        if self.reserve_policy is not None:
            self._write_json(path + ".selection.json", dict(self.reserve_policy, primary_count=min(len(records), self.winner_limit), reserve_count=max(0,len(records)-self.winner_limit), evidence_status="predicted"))
            self._write_json(str(__import__("pathlib").Path(path).with_name("reserves.json")), records[self.winner_limit:])
        records = records[:self.winner_limit]
        tmp_path = f"{path}.tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(records, f, indent=2)
        import os
        os.replace(tmp_path, path)

    @staticmethod
    def _write_json(path, value):
        import os
        with open(str(path) + ".tmp", "w", encoding="utf-8") as f:
            json.dump(value, f, indent=2)
        os.replace(str(path) + ".tmp", path)

    def load_from_json(self, path: str) -> int:
        """Load candidate records from JSON file. Returns count loaded."""
        with open(path, "r", encoding="utf-8") as f:
            records = json.load(f)
        count = 0
        for r in records:
            if isinstance(r, dict):
                self.observe(r)
                count += 1
        return count

    def save_to_sqlite(self, db_or_conn: Any, table_name: str = "top_candidates", *, transactional: bool = True) -> None:
        """Save current top records into SQLite table."""
        records = self.top_records()
        is_path = isinstance(db_or_conn, (str, bytes)) or hasattr(db_or_conn, '__fspath__')
        conn = sqlite3.connect(db_or_conn) if is_path else getattr(db_or_conn, 'db', db_or_conn)
        try:
            with conn:
                conn.execute(f"""
                    CREATE TABLE IF NOT EXISTS {table_name} (
                        rank INTEGER PRIMARY KEY,
                        seed TEXT NOT NULL,
                        score INTEGER NOT NULL,
                        result TEXT NOT NULL
                    )
                """)
                conn.execute(f"DELETE FROM {table_name}")
                rows = []
                for rank, rec in enumerate(records, start=1):
                    anchor = rec['anchors'][0] if (isinstance(rec.get('anchors'), list) and rec['anchors']) else rec
                    s = rec.get('seed')
                    if s is None:
                        s = anchor.get('seed')
                    raw_seed = str(s) if s is not None else ''
                    score = _first_not_none(
                        anchor.get('baseline_score_observed'),
                        anchor.get('baseline_score'),
                        rec.get('baseline_score_observed'),
                        rec.get('baseline_score'),
                        (anchor.get('ranking', {}).get('score') if isinstance(anchor.get('ranking'), dict) else None),
                        (rec.get('ranking', {}).get('score') if isinstance(rec.get('ranking'), dict) else None)
                    )
                    rows.append((rank, raw_seed, score, json.dumps(rec)))
                if rows:
                    conn.executemany(
                        f"INSERT INTO {table_name} (rank, seed, score, result) VALUES (?, ?, ?, ?)",
                        rows
                    )
        finally:
            if is_path:
                conn.close()

    def flush(self, db_or_conn: Any, table_name: str = "top_candidates") -> None:
        """Periodic flush of current top records to SQLite."""
        self.save_to_sqlite(db_or_conn, table_name=table_name, transactional=True)

    def flush_transactional(self, db_or_conn: Any, table_name: str = "top_candidates") -> None:
        """Atomic transactional save of current top records to SQLite."""
        self.save_to_sqlite(db_or_conn, table_name=table_name, transactional=True)
