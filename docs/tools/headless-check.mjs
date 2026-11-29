#!/usr/bin/env node
// ZVD Lab — headless self-check. Run from docs/:
//   node tools/headless-check.mjs
// Exit code 0 only if every check passes.

import {
  PATTERNS,
  TILE_SIZE,
  TILE_PX,
  TILE_COUNT,
  rotate90,
} from '../lib/tiles.js';
import {
  encodeBytes,
  decodeBytes,
  encodeFEC3X,
  decodeBytesFEC,
  density,
} from '../lib/codec.js';
import {
  generateRandom,
  generateText,
  generatePDF,
  generatePNG,
  hashHex,
  bytesEqual,
  now,
  MB,
  runAllVariants,
} from '../lib/bench.js';

const results = [];
function record(name, pass, note = '') {
  results.push({ name, pass, note });
  const tag = pass ? 'PASS' : 'FAIL';
  console.log(`[${tag}] ${name}${note ? ' — ' + note : ''}`);
}

function section(title) {
  console.log(`\n== ${title} ==`);
}

// ---------------------------------------------------------------------------
section('1. tile patterns');
// ---------------------------------------------------------------------------
try {
  const okCount = PATTERNS.length === TILE_COUNT && PATTERNS.length === 5;
  const okDims = PATTERNS.every((p) => p.length === TILE_PX && TILE_PX === TILE_SIZE * TILE_SIZE);
  let pairwise = true;
  for (let i = 0; i < PATTERNS.length; i++) {
    for (let j = i + 1; j < PATTERNS.length; j++) {
      if (bytesEqual(PATTERNS[i], PATTERNS[j])) pairwise = false;
    }
  }
  // Triangles form the rotation chain 1 -> 2 -> 3 -> 4 -> 1.
  let chain = true;
  for (let c = 1; c <= 4; c++) {
    const next = c === 4 ? 1 : c + 1;
    if (!bytesEqual(rotate90(PATTERNS[c]), PATTERNS[next])) chain = false;
  }
  // Each triangle has four pairwise-distinct rotations.
  let rotDistinct = true;
  for (let c = 1; c <= 4; c++) {
    const rots = [PATTERNS[c]];
    for (let k = 0; k < 3; k++) rots.push(rotate90(rots[rots.length - 1]));
    for (let a = 0; a < 4; a++) {
      for (let b = a + 1; b < 4; b++) {
        if (bytesEqual(rots[a], rots[b])) rotDistinct = false;
      }
    }
  }
  // Solid is rotationally invariant by design (not a failure).
  const solidInvariant = bytesEqual(rotate90(PATTERNS[0]), PATTERNS[0]);

  record('5 patterns, each 8x8', okCount && okDims, `count=${PATTERNS.length}, px=${TILE_PX}`);
  record('all 5 patterns pairwise distinct', pairwise);
  record('triangles form 90-degree rotation chain 1->2->3->4->1', chain);
  record('each triangle has 4 distinct rotations', rotDistinct);
  record('solid class rotationally invariant (by design)', solidInvariant);
} catch (e) {
  record('pattern checks', false, e.message);
}

// ---------------------------------------------------------------------------
section('2. encode/decode byte-exact round trip');
// ---------------------------------------------------------------------------
const roundTripCases = [
  ['100 KB random seed 42', generateRandom(100 * 1024, 42)],
  ['1 MB UTF-8 RU+EN text', generateText(MB)],
  ['1 MB random seed 42', generateRandom(MB, 42)],
  ['100 KB PDF-like bytes', generatePDF(100 * 1024)],
  ['100 KB PNG-like bytes', generatePNG(100 * 1024)],
];
const roundTripNotes = [];
for (const [label, bytes] of roundTripCases) {
  try {
    const t0 = now();
    const enc = encodeBytes(bytes);
    const dec = decodeBytes(enc);
    const dt = now() - t0;
    const ok = dec.length === bytes.length && bytesEqual(dec, bytes);
    roundTripNotes.push(`${label}: ${ok ? 'OK' : 'MISMATCH'} (${dt.toFixed(1)} ms, tiles=${enc.length})`);
    record(label, ok, `${dt.toFixed(1)} ms, ${enc.length} tiles`);
  } catch (e) {
    record(label, false, e.message);
  }
}

// ---------------------------------------------------------------------------
section('3. FEC3X majority vote');
// ---------------------------------------------------------------------------
try {
  const bytes = generateRandom(2000, 42);
  const digits = encodeBytes(bytes); // 8000 tiles
  const fec = encodeFEC3X(digits); // 24000 tiles
  const overhead = fec.length / digits.length;

  // 1 corrupted tile per triple -> corrected.
  const fec1 = fec.slice();
  for (let i = 0; i < digits.length; i++) {
    const o = i * 3;
    fec1[o] = (fec1[o] + 1 + (i % 4)) % 5; // always different from original
  }
  const dec1 = decodeBytesFEC(fec1);
  let err1 = 0;
  for (let i = 0; i < bytes.length; i++) if (dec1[i] !== bytes[i]) err1++;

  // 2 corrupted tiles per triple -> not corrected (all three differ).
  const fec2 = fec.slice();
  for (let i = 0; i < digits.length; i++) {
    const o = i * 3;
    fec2[o] = (fec2[o] + 1) % 5;
    fec2[o + 1] = (fec2[o + 1] + 2) % 5;
  }
  const dec2 = decodeBytesFEC(fec2, { lenient: true });
  let err2 = 0;
  for (let i = 0; i < bytes.length; i++) if (dec2[i] !== bytes[i]) err2++;

  record('FEC3X overhead exactly 3x', overhead === 3, `overhead=${overhead}x`);
  record('1 corrupted tile per triple is corrected', err1 === 0, `byte errors=${err1}`);
  record('2 corrupted tiles per triple not corrected (reported)', err2 > 0, `byte errors=${err2}/${bytes.length}`);
} catch (e) {
  record('FEC3X checks', false, e.message);
}

// ---------------------------------------------------------------------------
section('4. density formulas');
// ---------------------------------------------------------------------------
try {
  const d = density();
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const round2 = (x) => Math.round(x * 100) / 100;
  console.log(
    `  raw=${d.raw.toFixed(8)} binary=${d.binary.toFixed(8)} fec3x=${d.fec3x.toFixed(8)} ` +
      `fiveAry=${d.fiveAry.toFixed(8)} qr8px=${d.qr8px.toFixed(8)}`
  );
  console.log(
    `  ratios: raw/binary=${d.ratios.rawBinary.toFixed(6)} raw/qr=${d.ratios.rawQR.toFixed(6)} ` +
      `fec/qr=${d.ratios.fecQR.toFixed(6)}`
  );
  record('raw == 0.03125', near(d.raw, 0.03125, 1e-12), d.raw.toString());
  record('binary == 0.015625', near(d.binary, 0.015625, 1e-12), d.binary.toString());
  record('FEC3X == 0.0104167', near(d.fec3x, 0.0104166666, 1e-6), d.fec3x.toFixed(8));
  record('QR8px within 1e-3 of 0.0117856', near(d.qr8px, 0.0117856, 1e-3), d.qr8px.toFixed(8));
  record('raw/binary == 2.0', near(d.ratios.rawBinary, 2.0, 1e-9), d.ratios.rawBinary.toFixed(6));
  // Exact value is 2.6523; the claim rounds it to 2.65. Check the rounded
  // displayed value, and separately bound the exact value.
  record(
    'raw/QR == 2.65 (rounded to 2 dp)',
    near(round2(d.ratios.rawQR), 2.65, 1e-9),
    `exact=${d.ratios.rawQR.toFixed(6)} -> ${round2(d.ratios.rawQR)}`
  );
  record('raw/QR exact within 3e-3 of 2.65', near(d.ratios.rawQR, 2.65, 3e-3), d.ratios.rawQR.toFixed(6));
  record('FEC3X/QR == 0.884', near(d.ratios.fecQR, 0.884, 1e-3), d.ratios.fecQR.toFixed(6));
} catch (e) {
  record('density checks', false, e.message);
}

// ---------------------------------------------------------------------------
section('5. 5 MB encode performance and exactness');
// ---------------------------------------------------------------------------
try {
  const big = generateRandom(5 * MB, 42);
  const t0 = now();
  const enc = encodeBytes(big);
  const encMs = now() - t0;
  const dec = decodeBytes(enc);
  const hashOk = hashHex(dec) === hashHex(big);
  record('5 MB encode under 5 s', encMs < 5000, `${encMs.toFixed(1)} ms, ${enc.length} tiles`);
  record('5 MB round trip byte-exact (hash)', hashOk, `${hashHex(big)} == ${hashHex(dec)}`);
} catch (e) {
  record('5 MB check', false, e.message);
}

// ---------------------------------------------------------------------------
section('6. output sanity (no NaN/undefined)');
// ---------------------------------------------------------------------------
try {
  const bytes = generateRandom(4096, 42);
  const enc = encodeBytes(bytes);
  const dec = decodeBytes(enc);
  let sane = true;
  for (let i = 0; i < enc.length; i++) {
    if (!Number.isInteger(enc[i]) || enc[i] < 0 || enc[i] > 4) sane = false;
  }
  for (let i = 0; i < dec.length; i++) {
    if (!Number.isInteger(dec[i]) || dec[i] < 0 || dec[i] > 255) sane = false;
  }
  const d = density();
  const finite = Object.values(d).every((v) =>
    typeof v === 'number' ? Number.isFinite(v) : true
  );
  record('encode digits are integers 0..4', sane, `n=${enc.length}`);
  record('decode bytes are integers 0..255', sane && bytesEqual(dec, bytes));
  record('density values finite (no NaN)', finite);
} catch (e) {
  record('sanity checks', false, e.message);
}

// ---------------------------------------------------------------------------
section('7. AAE variants V0..V4 (predict -> measure -> keep/discard)');
// ---------------------------------------------------------------------------
let variantRows = [];
try {
  const bytes = generateRandom(4096, 42);
  const t0 = now();
  const { rows, v4Blur, v4Noise } = runAllVariants(bytes, { scale: 2 });
  const dt = now() - t0;
  variantRows = rows;

  for (const r of rows) {
    const expected =
      r.id === 'V0' || r.id === 'V1' || r.id === 'V2'
        ? r.assertion_ok && r.status === 'KEEP'
        : r.assertion_ok && r.status === 'DISCARD';
    record(
      `${r.id} clean round-trip + verdict`,
      expected,
      `bits/px=${r.measured.toFixed(6)}, ratio=${r.ratio.toFixed(4)} ${r.ratioRef}, ${r.status}`
    );
  }
  record(
    'V1 fixes 1/triple, not 2/triple',
    rows[1].fec1 === 0 && rows[1].fec2 > 0,
    `1-err=${rows[1].fec1}, 2-err-bytes=${rows[1].fec2}`
  );
  record(
    'V4 classification collapses under blur (reported)',
    v4Blur[3].errorRate > v4Blur[0].errorRate,
    `blur0=${v4Blur[0].errorRate.toFixed(4)}, blur3=${v4Blur[3].errorRate.toFixed(4)}`
  );

  // Compact table.
  const pad = (s, n) => String(s).padEnd(n);
  const padL = (s, n) => String(s).padStart(n);
  console.log('\n  ' + pad('var', 4) + pad('bits/px', 11) + pad('ratio', 9) + pad('ref', 18) + pad('assert', 8) + 'status');
  for (const r of rows) {
    console.log(
      '  ' +
        pad(r.id, 4) +
        pad(r.measured.toFixed(6), 11) +
        pad(r.ratio.toFixed(4), 9) +
        pad(r.ratioRef, 18) +
        pad(r.assertion_ok ? 'true' : 'false', 8) +
        r.status
    );
  }
  console.log(`\n  V0..V4 total time: ${dt.toFixed(0)} ms (payload 4096 B, scale 2)`);
  console.log('  V4 blur error series: ' + v4Blur.map((x) => `r${x.blur}=${x.errorRate.toFixed(3)}`).join(' '));
  console.log('  V4 noise error series: ' + v4Noise.map((x) => `n${x.noise}=${x.errorRate.toFixed(3)}`).join(' '));
  console.log('  Verdicts: ' + rows.map((r) => `${r.id}:${r.status}`).join('  '));
} catch (e) {
  record('AAE variants', false, e.message);
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
const passed = results.filter((r) => r.pass).length;
const failed = results.length - passed;
console.log('\n================ SUMMARY ================');
console.log(`checks: ${results.length}  passed: ${passed}  failed: ${failed}`);
if (failed > 0) {
  console.log('\nFailed:');
  for (const r of results.filter((x) => !x.pass)) console.log(`  - ${r.name}: ${r.note}`);
}
console.log('\nRound-trip cases:');
for (const note of roundTripNotes) console.log(`  - ${note}`);

const d = density();
console.log('\nDensity table (bits/pixel):');
console.log('  raw         ', d.raw.toFixed(8));
console.log('  binary 8x8  ', d.binary.toFixed(8));
console.log('  FEC3X       ', d.fec3x.toFixed(8));
console.log('  5-ary max   ', d.fiveAry.toFixed(8));
console.log('  QR v40 @8px ', d.qr8px.toFixed(8));
console.log('  raw/binary  ', d.ratios.rawBinary.toFixed(4));
console.log('  raw/QR      ', d.ratios.rawQR.toFixed(4));
console.log('  FEC3X/QR    ', d.ratios.fecQR.toFixed(4));

console.log(failed === 0 ? '\nRESULT: ALL PASS' : '\nRESULT: FAILURES PRESENT');
process.exit(failed === 0 ? 0 : 1);
