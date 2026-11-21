// Diagnostic-only inclusive costs. Disabled outside a DETAILED transaction.
// These observations overlap commit spans and must never be summed with them.
let active = null;
export const FOCUSED_OPTIMIZATIONS = { enabled: globalThis.__COW_FOCUSED_OPT__ === true };
let originalJSON = null;
const now = () => typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();

export function measured(label, action) {
  if (!active) return action();
  const start = now();
  try { return action(); }
  finally {
    const entry = active[label] || (active[label] = { calls: 0, ms: 0 });
    entry.calls++;
    entry.ms += Math.max(0, now() - start);
  }
}

export function beginDiagnostic() {
  if (active) throw new Error('Nested diagnostic transaction');
  active = {};
  originalJSON = { stringify: JSON.stringify, parse: JSON.parse };
  JSON.stringify = (...args) => measured('json_encode', () => originalJSON.stringify(...args));
  JSON.parse = (...args) => measured('json_decode', () => originalJSON.parse(...args));
}

export function endDiagnostic() {
  const result = active;
  if (originalJSON) {
    JSON.stringify = originalJSON.stringify;
    JSON.parse = originalJSON.parse;
  }
  active = null;
  originalJSON = null;
  return result;
}

export function diagnosticCalibration(checksum) {
  const text = 'x'.repeat(4096), loops = 64;
  const run = detailed => {
    if (detailed) beginDiagnostic();
    const start = now();
    let hash;
    for (let i = 0; i < loops; i++) hash = checksum(JSON.stringify({ text, i }));
    const elapsed = Math.max(0, now() - start);
    const costs = detailed ? endDiagnostic() : null;
    return { loops, input_code_units: text.length, elapsed_ms: elapsed, hash, inclusive_costs: costs };
  };
  // Alternating order exposes warmup/observer effects; not transaction evidence.
  return { order: ['MINIMAL', 'DETAILED', 'DETAILED', 'MINIMAL'], bursts: [run(false), run(true), run(true), run(false)] };
}
