### Outcome
**Independent Implementation & Security Review: PASSED WITH REQUIRED FIXES.**
The preflight and cached native qualification design enforces strict fail-closed boundaries, prevents unapproved writes and command expansion, and ensures genuine file/receipt and denial proofs. However, **2 concrete defects** and **3 operational/concurrency edge risks** were identified in the source files.

---

### Verified Defects

#### 1. Static command validation rejects new runnable scripts created by coding workers
* **Location:** [`preflight.py` L64-L68](file:///preflight.py#L64-L68)
* **Evidence:**
  ```python
  if cmd[0] in {'node','python','python3'} and len(cmd)>1 and not cmd[1].startswith('-'):
      p=safe_path(work,cmd[1])
      if not p.is_file():raise PreflightError(f'Command {index}: missing script: {cmd[1]}')
  ```
* **Impact:** If an authorized coding task declares a permitted command to execute a new script being implemented in the task (e.g. `owned_paths=["tool.py"]`, `permitted_commands=[["python3", "tool.py"]]`), preflight evaluates `p.is_file()` against the *unmodified initial baseline*. Because the file does not exist prior to model execution, preflight unconditionally raises `PreflightError('Command 0: missing script: tool.py')`.
* **Minimum Fix:** Exempt paths declared in `spec.owned_paths` (unless the command is also declared in `spec.preflight_commands`, which must exist upfront):
  ```python
  is_owned = any(owned(cmd[1], spec.owned_paths))
  if not is_owned and not p.is_file():
      raise PreflightError(f'Command {index}: missing script: {cmd[1]}')
  ```

#### 2. `ensure_qualified` ignores active account pauses on cache miss
* **Location:** [`qualification.py` L35-L42](file:///qualification.py#L35-L42), [`manager.py` L258-L261](file:///manager.py#L258-L261)
* **Evidence:** When `ensure_qualified` runs on a cache miss, it enters `self.qualification_lock`. If Task 1 triggers `quota_exhausted` or `rate_limited`, it records `manager.pause` and fails. Task 2, queued behind the lock, immediately starts executing `call('positive', ...)` without checking `manager.pause` or `manager.pause_file.exists()`.
* **Impact:** Violates the shared quota policy by repeatedly submitting headless qualification tasks against an already exhausted Google account.
* **Minimum Fix:** Check pause state at the entry of `ensure_qualified`:
  ```python
  if getattr(manager, 'pause', None):
      raise ValueError(f"Dispatch paused: {manager.pause['reason']}")
  ```

---

### Concurrency & Environment Risks

#### 3. Unlocked cache temporary file across coordinator processes
* **Location:** [`qualification.py` L140](file:///qualification.py#L140)
* **Evidence:** `temp=cache.with_suffix('.tmp'); temp.write_text(...); temp.replace(cache)` writes to static path `headless-qualification.json.tmp`.
* **Impact:** While `Manager` has an in-memory `asyncio.Lock`, running `qualify_bridge.py` concurrently with the daemon will collide on the same `.tmp` path without an OS file lock.
* **Minimum Fix:** Use a PID/UUID-unique temp path (`cache.with_name(f'{cache.name}.{os.getpid()}.tmp')`).

#### 4. Environment asymmetry: `PYTHONPATH` differs between preflight and acceptance
* **Location:** [`manager.py` L245](file:///manager.py#L245) vs [L299](file:///manager.py#L299)
* **Evidence:** `execute` sets `PYTHONPATH=str(work/'src')` during preflight smoke, whereas acceptance check sets `PYTHONPATH=str(work/'src')+os.pathsep+str(work)`.
* **Impact:** An isolated smoke command (`python3 -I -c "import ..."` or testing a top-level module) will fail during preflight smoke despite being valid for acceptance.
* **Minimum Fix:** Align preflight `PYTHONPATH` to include `str(work)`.

#### 5. Silent read-probe bypass when `context_files` is empty and root has no files
* **Location:** [`preflight.py` L58-L61](file:///preflight.py#L58-L61)
* **Evidence:** If `context_files` is empty and `work.iterdir()` contains only directories (e.g. `src/`, `tests/`), `reads` evaluates to `[]`. `ACCESS_PROBE` executes zero read tests and logs `reads: []` without proving the read sandbox.
* **Minimum Fix:** Fall back to recursively discovering the first regular file (`next((str(p.relative_to(work)) for p in work.rglob('*') if p.is_file() and '.git' not in p.parts), None)`).

---

### Security & Boundary Assessment

1. **Fail-Open Behavior:** None detected. Preflight failures re-raise and mark task state as `failed` before launching `worker_argv`.
2. **Read-Only Boundaries:** Verified preserved. Writable paths are constrained to `work/owned_path` and `tmp`. Read-only roles receive zero write grants in both CLI settings and macOS Seatbelt; `.git` writes are blocked by mandatory deny rules.
3. **False Native Proof:** Genuine. Positive qualification requires explicit cryptographic nonces (`read_nonce`, `search_nonce`, `receipt_nonce`) round-tripped through actual tool operations and external verification scripts. Denials are verified via `denied_actions` and strict file preservation (`readonly.txt == 'keep'`). Crucially, expected denials are rejected in production tasks ([`manager.py` L282](file:///manager.py#L282)).
4. **Diagnostic Script Isolation:** Confirmed. `qualify_bridge.py` reassigns `manager.STATE` to an isolated temp directory before instantiating `Manager`, preventing process lease recovery or disruption of live active leases.

### Summary
No architectural redesign is needed. Applying minimal fixes for script existence checks (#1) and pause checking in `ensure_qualified` (#2) resolves the primary implementation defects.
