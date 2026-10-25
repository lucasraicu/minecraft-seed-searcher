# Primary sources checked October24,2026

- SQLite WAL: https://sqlite.org/wal.html — one writer at a time; readers/checkpoint interactions; same-host shared memory requirement.
- SQLite online backup: https://sqlite.org/backup.html — consistent snapshot through backup API; do not copy an active WAL main file alone.
- DuckDB2.0 concurrency: https://duckdb.org/docs/2.0/connect/concurrency — multiple threads in embedded writer process; Quack client/server option for multiprocess writing. No Quack experiment here.
- DuckDB Parquet: https://duckdb.org/docs/extensions/parquet — projection/filter pushdown; compression changes storage/scan costs, not scorer semantics.
- Roaring: https://roaringbitmap.org/ and https://github.com/RoaringBitmap/RoaringFormatSpec — adaptive array/bitmap/run containers, portable format; performance claims require local measurement.
- PyRoaring distribution metadata: https://pypi.org/pypi/pyroaring/json — resolve exact version and wheel into isolated E-python; record version/hash before use.

These sources establish available architecture/features, not catalog speed. Compare full guarded HTTP output and timings separately from bitmap intersections.
