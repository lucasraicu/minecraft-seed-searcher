/**
 * Qualification Checksum & UTF-8 Parity and Performance Test Suite
 *
 * Exhaustively validates bit-for-bit parity between the optimized candidate functions
 * in persistence_envelope.mjs and the independent unaltered reference implementation
 * from production core/storage.ts.
 *
 * Test coverage includes:
 * - Empty string ("")
 * - NUL characters (embedded, leading, trailing, multiple)
 * - ASCII ranges (0x00 - 0x7F)
 * - Latin / Greek 2-byte ranges (0x80 - 0x7FF)
 * - BMP / CJK 3-byte ranges (0x800 - 0xFFFF except surrogates)
 * - Valid surrogate pairs (4-byte astral plane UTF-16, up to 0x10FFFF)
 * - Unpaired / lone high surrogates (0xD800 - 0xDBFF)
 * - Unpaired / lone low surrogates (0xDC00 - 0xDFFF)
 * - Reversed surrogates (low before high) and high at end-of-string
 * - Realistic shard descriptors and category keys
 * - 4KiB, 16KiB, and 30KiB serialized JSON payloads
 * - Node benchmark comparing candidate against unaltered reference using median timing
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { performance } from 'node:perf_hooks';

import {
  computeChecksum,
  utf8ByteLength,
  PERSISTENCE_CEILINGS,
  CATEGORY_DEFINITIONS,
  generateDeterministicDataSet,
} from '../../tools/qualification/persistence_envelope.mjs';

/**
 * Independent, unaltered reference checksum implementation
 * Copied directly from production core/storage.ts without modifications.
 */
function referenceStorageComputeChecksum(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ (code & 0xff), 0x01000193);
    h2 = Math.imul(h2 ^ ((code >> 8) & 0xff), 0x5bd1e995);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Independent, unaltered reference UTF-8 byte length implementation
 * Copied directly from production core/storage.ts without modifications.
 */
function referenceStorageUtf8ByteLength(str) {
  let s = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) s += 1;
    else if (code <= 0x7ff) s += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < str.length) {
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          s += 4;
          i++;
          continue;
        }
      }
      s += 3;
    } else s += 3;
  }
  return s;
}

test('Checksum parity on boundary test vectors: empty, NUL, and single characters', () => {
  const boundaryVectors = [
    '',
    '\0',
    '\0\0\0\0',
    'a\0b\0c',
    '\0'.repeat(128),
    'a',
    'Z',
    '0',
    '~',
    ' ',
    '\t\n\r',
    '§',
    '★',
    '🦊',
    '\u0000',
    '\u007F',
    '\u0080',
    '\u07FF',
    '\u0800',
    '\uD7FF',
    '\uE000',
    '\uFFFF',
  ];

  for (const str of boundaryVectors) {
    const expected = referenceStorageComputeChecksum(str);
    const actual = computeChecksum(str);
    assert.equal(actual, expected, `Mismatch for vector: ${JSON.stringify(str)}`);
    assert.match(actual, /^[0-9a-f]{16}$/);
  }
});

test('Checksum parity on exhaustive surrogate and invalid surrogate combinations', () => {
  const surrogateVectors = [
    // Lone high surrogates
    '\uD800',
    '\uD83D',
    '\uDBFF',
    'pre\uD83D',
    'pre\uD83Dpost',
    '\uD83D\uD83D',
    // Lone low surrogates
    '\uDC00',
    '\uDC4D',
    '\uDFFF',
    'pre\uDC4D',
    'pre\uDC4Dpost',
    '\uDC4D\uDC4D',
    // Inverted surrogates (low followed by high)
    '\uDC00\uD800',
    '\uDC4D\uD83D',
    // High surrogate followed by ASCII or BMP
    '\uD800a',
    '\uD83D ',
    '\uD83D\u0000',
    '\uD83D\u4E16',
    // Valid pairs
    '\uD83D\uDC4D', // thumbs up
    '\uD83E\uDD8A', // fox
    '\uD800\uDC00', // U+10000
    '\uDBFF\uDFFF', // U+10FFFF
    // Alternating valid and invalid
    '\uD83D\uDC4D\uD800\uD83D\uDC4D\uDC00\uD83D\uDC4D',
  ];

  for (const str of surrogateVectors) {
    const expected = referenceStorageComputeChecksum(str);
    const actual = computeChecksum(str);
    assert.equal(actual, expected, `Mismatch for surrogate vector: ${JSON.stringify(str)}`);
  }
});

test('Checksum parity across variable lengths (0 to 128 characters) for unroll coverage', () => {
  let acc = '';
  for (let len = 0; len <= 128; len++) {
    const expected = referenceStorageComputeChecksum(acc);
    const actual = computeChecksum(acc);
    assert.equal(actual, expected, `Mismatch at exact length ${len}`);
    acc += String.fromCharCode((len * 31 + 17) % 65536);
  }
});

test('UTF-8 byte length parity against independent reference and Buffer.byteLength', () => {
  const testCases = [
    '',
    'hello world',
    '§6Merchant_🦊',
    '12345678',
    '123456789',
    'a'.repeat(4096),
    '§b★'.repeat(500),
    '\uD83D\uDC4D', // surrogate pair
    '\uD800',       // lone high surrogate (3 bytes)
    '\uDC00',       // lone low surrogate (3 bytes)
    'abc\uD83Dxyz', // lone high surrogate surrounded by ASCII
    '\uDC4D\uD83D', // reversed surrogates (3 + 3 = 6 bytes)
    '\u0000\u007F\u0080\u07FF\u0800\uD7FF\uE000\uFFFF',
  ];

  for (const str of testCases) {
    const expected = referenceStorageUtf8ByteLength(str);
    const actual = utf8ByteLength(str);
    assert.equal(actual, expected, `UTF-8 byte length mismatch for: ${JSON.stringify(str)}`);

    // For strings with only well-formed Unicode (no unpaired surrogates), compare to Buffer.byteLength
    if (!/[\uD800-\uDFFF]/.test(str) || /^(\uD83D\uDC4D|§6Merchant_🦊|§b★)+$/.test(str)) {
      assert.equal(actual, Buffer.byteLength(str, 'utf8'), `Buffer.byteLength mismatch for: ${JSON.stringify(str)}`);
    }
  }
});

test('Checksum and UTF-8 parity on large JSON payloads (4KiB, 16KiB, 30KiB)', () => {
  // Generate realistic dataset
  const dataset = generateDeterministicDataSet(16, { seed: 999 });

  const recordPattern = JSON.stringify(dataset.accounts[0]);
  const chunks = [];
  while (chunks.join(',').length < 32000) {
    chunks.push(recordPattern);
  }

  const s4k = `[${chunks.slice(0, 3).join(',')}]`.slice(0, 4096);
  const s16k = `[${chunks.slice(0, 12).join(',')}]`.slice(0, 16384);
  const s30k = `[${chunks.join(',')}]`.slice(0, 30000);

  const targets = [
    { name: '4KiB', str: s4k },
    { name: '16KiB', str: s16k },
    { name: '30KiB', str: s30k },
  ];

  for (const { name, str } of targets) {
    const expectedChecksum = referenceStorageComputeChecksum(str);
    const actualChecksum = computeChecksum(str);
    assert.equal(actualChecksum, expectedChecksum, `Checksum mismatch on ${name} string`);

    const expectedUtf8 = referenceStorageUtf8ByteLength(str);
    const actualUtf8 = utf8ByteLength(str);
    assert.equal(actualUtf8, expectedUtf8, `UTF-8 byte length mismatch on ${name} string`);
  }
});

test('Checksum parity on all category descriptors and keys', () => {
  for (const cat of CATEGORY_DEFINITIONS) {
    for (let gen = 0; gen < 5; gen++) {
      for (let shard = 0; shard < 5; shard++) {
        const key = `${cat.prefix}_g${gen}_${shard}`;
        const desc = JSON.stringify({ key, byteLength: 4096 + shard * 100, checksum: '0123456789abcdef' });
        assert.equal(computeChecksum(key), referenceStorageComputeChecksum(key));
        assert.equal(computeChecksum(desc), referenceStorageComputeChecksum(desc));
      }
    }
  }
});

test('Node benchmark: candidate vs unaltered reference across 4KiB, 16KiB, 30KiB (median)', () => {
  function makeBenchmarkString(targetBytes) {
    const template = '{"id":"acc_0042","balance":1234567,"name":"§6Trader_🦊","tags":["verified","merchant"]}';
    let res = '[';
    while (res.length < targetBytes - 1) {
      if (res.length > 1) res += ',';
      res += template;
    }
    res += ']';
    return res.slice(0, targetBytes);
  }

  const sizes = [
    { label: '4KiB', str: makeBenchmarkString(4096) },
    { label: '16KiB', str: makeBenchmarkString(16384) },
    { label: '30KiB', str: makeBenchmarkString(30000) },
  ];

  const iterations = 50;
  const results = {};

  for (const { label, str } of sizes) {
    // Warmup
    for (let w = 0; w < 5; w++) {
      referenceStorageComputeChecksum(str);
      computeChecksum(str);
    }

    // Measure reference
    const refSamples = [];
    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now();
      referenceStorageComputeChecksum(str);
      const t1 = performance.now();
      refSamples.push(t1 - t0);
    }

    // Measure candidate
    const candSamples = [];
    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now();
      computeChecksum(str);
      const t1 = performance.now();
      candSamples.push(t1 - t0);
    }

    refSamples.sort((a, b) => a - b);
    candSamples.sort((a, b) => a - b);

    const refMedian = refSamples[Math.floor(iterations / 2)];
    const candMedian = candSamples[Math.floor(iterations / 2)];

    results[label] = {
      refMedianMs: Number(refMedian.toFixed(4)),
      candMedianMs: Number(candMedian.toFixed(4)),
      ratio: Number((refMedian / (candMedian || 0.0001)).toFixed(2)),
    };

    // Assert exact hash equality on benchmark string
    assert.equal(
      computeChecksum(str),
      referenceStorageComputeChecksum(str),
      `Hash mismatch during benchmark on ${label}`
    );
  }

  // Print truthful Node benchmark results (informational)
  console.log('NODE_CHECKSUM_BENCHMARK_RESULTS:', JSON.stringify(results));
});
