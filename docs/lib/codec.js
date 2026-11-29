// ZVD Lab — pure codec (no DOM). Base-5 digit <-> byte, FEC3X, density math.
//
// A byte (0..255) is written as four base-5 digits, most-significant first:
//   d0 = floor(b / 125), d1 = floor((b % 125) / 25),
//   d2 = floor((b % 25) / 5), d3 = b % 5
// The 4-digit range is 0..624; only 0..255 are valid byte values, so decode
// rejects any 4-digit group whose value exceeds 255 (should not occur for a
// clean channel, only for corrupted camera input).

import { TILE_PX } from './tiles.js';

export const BASE = 5;
export const DIGITS_PER_BYTE = 4;
export const BYTE_RADIX = BASE ** DIGITS_PER_BYTE; // 625 representable, 256 used
export const MAX_BYTE = 255;

// Canonical QR reference: version 40, error-correction level L.
export const QR_V40 = Object.freeze({
  version: 40,
  modulesPerSide: 177,
  modules: 177 * 177, // 31329
  maxBytes: 2953, // binary mode, EC level L
});

export function byteToDigits(b) {
  if (!Number.isInteger(b) || b < 0 || b > MAX_BYTE) {
    throw new RangeError(`byte out of range: ${b}`);
  }
  return [
    Math.floor(b / 125),
    Math.floor((b % 125) / 25),
    Math.floor((b % 25) / 5),
    b % 5,
  ];
}

export function digitsToByte(d0, d1, d2, d3) {
  const v = d0 * 125 + d1 * 25 + d2 * 5 + d3;
  if (v > MAX_BYTE) {
    throw new RangeError(
      `tile group does not map to a byte: ${v} (${d0},${d1},${d2},${d3})`
    );
  }
  return v;
}

// bytes -> class digits, length = 4 * n.
export function encodeBytes(bytes) {
  const n = bytes.length;
  const out = new Uint8Array(n * DIGITS_PER_BYTE);
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    const b = bytes[i];
    out[o] = (b / 125) | 0;
    out[o + 1] = ((b % 125) / 25) | 0;
    out[o + 2] = ((b % 25) / 5) | 0;
    out[o + 3] = b % 5;
  }
  return out;
}

// class digits -> bytes. Requires length % 4 === 0, rejects groups > 255.
// With { lenient: true } an out-of-range group is folded into a byte instead
// of throwing (used by the camera path to *measure* uncorrectable errors).
export function decodeBytes(classes, opts = {}) {
  const lenient = !!opts.lenient;
  if (classes.length % DIGITS_PER_BYTE !== 0) {
    throw new Error(`class array length ${classes.length} is not a multiple of 4`);
  }
  const n = classes.length / DIGITS_PER_BYTE;
  const out = new Uint8Array(n);
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    const v =
      classes[o] * 125 + classes[o + 1] * 25 + classes[o + 2] * 5 + classes[o + 3];
    if (v > MAX_BYTE) {
      if (!lenient) {
        throw new RangeError(`invalid byte value from tiles: ${v} at byte ${i}`);
      }
      out[i] = v & 0xff;
    } else {
      out[i] = v;
    }
  }
  return out;
}

// FEC3X: repeat every tile three times. Overhead is exactly 3x tiles.
export function encodeFEC3X(classes) {
  const n = classes.length;
  const out = new Uint8Array(n * 3);
  for (let i = 0, o = 0; i < n; i++, o += 3) {
    const c = classes[i];
    out[o] = c;
    out[o + 1] = c;
    out[o + 2] = c;
  }
  return out;
}

// Majority vote per triple. Corrects 1 error per triple, not 2.
export function correctFEC3X(fec) {
  if (fec.length % 3 !== 0) {
    throw new Error(`FEC array length ${fec.length} is not a multiple of 3`);
  }
  const n = fec.length / 3;
  const out = new Uint8Array(n);
  for (let i = 0, o = 0; i < n; i++, o += 3) {
    const a = fec[o];
    const b = fec[o + 1];
    const c = fec[o + 2];
    // Pick the value that appears at least twice; if all three differ
    // (2 errors) the result is arbitrary and decode will report a mismatch.
    out[i] = a === b || a === c ? a : b;
  }
  return out;
}

export function decodeBytesFEC(fec, opts = {}) {
  return decodeBytes(correctFEC3X(fec), opts);
}

// Bit density, all computed from first principles (never hardcoded).
//   raw      : 8 bits per 4 tiles * 64 px
//   binary   : 1 bit per 8x8 cell (baseline)
//   fec3x    : 8 bits per 12 tiles * 64 px
//   fiveAry  : log2(5) * 4 digits / 256 px (informational, full entropy)
//   qr8px    : QR v40 net bits / (modules * 64 px), 8x8 px per module
export function density() {
  const px = TILE_PX; // 64
  const raw = 8 / (4 * px);
  const binary = 1 / px;
  const fec3x = 8 / (12 * px);
  const fiveAry = (Math.log2(5) * 4) / (4 * px);
  const qrBits = QR_V40.maxBytes * 8;
  const qrModules = QR_V40.modules;
  const qr8px = qrBits / (qrModules * px);
  return {
    raw,
    binary,
    fec3x,
    fiveAry,
    qr8px,
    qrBitsPerModule: qrBits / qrModules,
    qrBits,
    qrModules,
    ratios: {
      rawBinary: raw / binary,
      rawQR: raw / qr8px,
      fecQR: fec3x / qr8px,
    },
  };
}

// How many distinct states a payload of `bytes` bytes can occupy: 2^(8*bytes).
export function stateSpace(bytes) {
  return { bytes, bits: bytes * 8, exponent: bytes * 8 };
}
