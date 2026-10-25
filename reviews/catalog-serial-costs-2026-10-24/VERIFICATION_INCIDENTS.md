# Verification incidents

- First focused test attempt:4 assertions failed,13passed. Tests wrongly required
FIFO close order instead of ExitStack LIFO, and expected only provider-specific
runtime error wording although the earlier compiled-source guard also rejects it.
Corrected expected LIFO order and accepted either precise guard message; required
ValueError, source rejection and actual native handle closure remain enforced.
- First serving attempt:13failed,39passed in89.14s. Benchmark-owned check.py lacked
its multiprocessing main guard; spawned query workers reran pytest and could not
send startup acknowledgements. Evidence: nested pytest progress in captured child
stdout with original check.py unconditional pytest.main. Guard corrected; no
production changes or relaxed startup limits. Failure retained and fully charged.
- A premature final receipt attempt correctly refused a still-running test ledger.
It did not write a success receipt; rerun only after checks are terminal.
