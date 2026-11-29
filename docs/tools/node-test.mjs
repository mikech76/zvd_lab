#!/usr/bin/env node
// ZVD Lab — extra Node tests (edge cases, determinism, variant codecs).
// Run from docs/: node tools/node-test.mjs

import {
  byteToDigits,
  digitsToByte,
  decodeBytes,
  encodeBytes,
  encodeFEC3X,
  correctFEC3X,
  density,
} from '../lib/codec.js';
import {
  generateRandom,
  hashHex,
  bytesEqual,
  encodeV3,
  decodeV3,
  encodeV4,
  decodeV4,
  variantErrorRate,
  runVariant,
} from '../lib/bench.js';

let pass = 0;
let fail = 0;
function check(name, fn) {
  try {
    const r = fn();
    if (r === false) throw new Error('returned false');
    console.log(`[PASS] ${name}`);
    pass++;
  } catch (e) {
    console.log(`[FAIL] ${name} — ${e.message}`);
    fail++;
  }
}

check('byteToDigits(0) = [0,0,0,0]', () => {
  const d = byteToDigits(0);
  return d.length === 4 && d.every((x) => x === 0);
});
check('byteToDigits(255) = [2,0,1,0]', () => {
  const d = byteToDigits(255);
  return d.join(',') === '2,0,1,0';
});
check('digitsToByte(2,0,1,0) = 255', () => digitsToByte(2, 0, 1, 0) === 255);
check('digitsToByte rejects 624', () => {
  let threw = false;
  try {
    digitsToByte(4, 4, 4, 4);
  } catch {
    threw = true;
  }
  return threw;
});
check('decodeBytes rejects invalid group', () => {
  let threw = false;
  try {
    decodeBytes(Uint8Array.from([4, 4, 4, 4]));
  } catch {
    threw = true;
  }
  return threw;
});
check('all 256 bytes round-trip through digits', () => {
  for (let b = 0; b < 256; b++) {
    const d = byteToDigits(b);
    if (digitsToByte(d[0], d[1], d[2], d[3]) !== b) return false;
  }
  return true;
});
check('FEC overhead exactly 3x', () => {
  const c = encodeBytes(generateRandom(500, 42));
  return encodeFEC3X(c).length === c.length * 3;
});
check('correctFEC3X majority works', () => {
  const out = correctFEC3X(Uint8Array.from([1, 1, 2, 3, 4, 4]));
  return out[0] === 1 && out[1] === 4;
});
check('generator deterministic (seed 42)', () => {
  return bytesEqual(generateRandom(1000, 42), generateRandom(1000, 42));
});
check('different seeds differ', () => {
  return !bytesEqual(generateRandom(1000, 42), generateRandom(1000, 7));
});
check('hash deterministic', () => {
  const a = generateRandom(5000, 42);
  return hashHex(a) === hashHex(a);
});
check('V3 round-trip (4096 bytes)', () => {
  const b = generateRandom(4096, 42);
  return bytesEqual(decodeV3(encodeV3(b), b.length), b);
});
check('V4 round-trip (4098 bytes, tail path)', () => {
  const b = generateRandom(4098, 42);
  return bytesEqual(decodeV4(encodeV4(b), b.length), b);
});
check('variant error measurement deterministic', () => {
  const b = generateRandom(512, 42);
  const v4 = runVariant('V4', b, { scale: 2 });
  const a = variantErrorRate(v4, b, 2, 10, 2).errorRate;
  const c = variantErrorRate(v4, b, 2, 10, 2).errorRate;
  return a === c;
});
check('density values finite', () => {
  const d = density();
  return Object.values(d).every((v) => (typeof v === 'number' ? Number.isFinite(v) : true));
});

console.log(`\nSUMMARY: pass=${pass} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);
