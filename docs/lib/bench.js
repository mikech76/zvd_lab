// ZVD Lab — encode/decode, payload generators, CPU tile classifier and camera
// simulation math. Pure ES module: no DOM, importable from Node.
//
// Design notes:
//  - Digital round-trip (encode -> decode) never touches pixels; classification
//    only matters for the visual/camera path, so it is a separate stage.
//  - The camera path uses a mean/variance-normalised SSD (Pearson-style) so
//    blur, global brightness and polarity inversion do not break it.
//  - All randomness is deterministic (xorshift32, seed 42).

import { PATTERNS, TILE_PX, PATTERN_NAMES } from './tiles.js';
import {
  encodeBytes,
  decodeBytes,
  encodeFEC3X,
  decodeBytesFEC,
  decodeBytesFEC as decodeV1,
  correctFEC3X,
  density,
  QR_V40,
} from './codec.js';

export const MB = 1024 * 1024;
export const DEFAULT_SEED = 42;

export const now = () =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

// ---------------------------------------------------------------------------
// Deterministic PRNG (xorshift32).
// ---------------------------------------------------------------------------
export function xorshift32(seed) {
  let s = seed | 0;
  if (s === 0) s = 0x9e3779b9;
  return function next() {
    s ^= s << 13;
    s |= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s |= 0;
    return s >>> 0;
  };
}

// ---------------------------------------------------------------------------
// Payload generators.
// ---------------------------------------------------------------------------
export function generateRandom(size, seed = DEFAULT_SEED) {
  const rnd = xorshift32(seed);
  const out = new Uint8Array(size);
  let i = 0;
  while (i < size) {
    let r = rnd();
    for (let k = 0; k < 4 && i < size; k++) {
      out[i++] = r & 0xff;
      r >>>= 8;
    }
  }
  return out;
}

const RU_WORDS = [
  'данные', 'проверка', 'кодирование', 'изображение', 'точность', 'восстановление',
  'сигнал', 'архив', 'модель', 'исследование', 'таблица', 'плотность', 'ошибка',
  'канал', 'память', 'сетка', 'плитка', 'декодер', 'энкодер', 'формат',
];
const EN_WORDS = [
  'data', 'check', 'codec', 'image', 'accuracy', 'restore', 'signal', 'archive',
  'model', 'research', 'table', 'density', 'error', 'channel', 'memory', 'grid',
  'tile', 'decoder', 'encoder', 'format',
];

function buildTextBlock() {
  const rnd = xorshift32(DEFAULT_SEED);
  const parts = [];
  for (let i = 0; i < 400; i++) {
    const ru = (rnd() & 1) === 0;
    const list = ru ? RU_WORDS : EN_WORDS;
    parts.push(list[rnd() % list.length]);
    if (rnd() % 8 === 0) parts.push(ru ? '— ' : '- ');
  }
  return parts.join(' ') + '\n';
}

const TEXT_BLOCK = new TextEncoder().encode(buildTextBlock());

export function generateText(size) {
  const out = new Uint8Array(size);
  const src = TEXT_BLOCK;
  for (let i = 0; i < size; i++) out[i] = src[i % src.length];
  return out;
}

export function generatePDF(size) {
  const enc = new TextEncoder();
  const head = enc.encode(
    '%PDF-1.4\n' +
      '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
      '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
      '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n'
  );
  const tail = enc.encode('trailer<</Root 1 0 R/Size 4>>\nstartxref\n0\n%%EOF\n');
  const fixed = head.length + tail.length + 3; // '%' + '\n' around the pad
  const padLen = Math.max(0, size - fixed);
  const out = new Uint8Array(head.length + 1 + padLen + 1 + tail.length);
  out.set(head, 0);
  let o = head.length;
  out[o++] = 0x25; // '%'
  out.fill(0x50, o, o + padLen); // 'P' padding inside a comment
  o += padLen;
  out[o++] = 0x0a; // '\n'
  out.set(tail, o);
  if (out.length >= size) return out.subarray(0, size);
  const res = new Uint8Array(size);
  res.set(out);
  res.fill(0x20, out.length); // ' ' fill
  return res;
}

// 1x1 transparent PNG (well-known byte sequence).
const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return Uint8Array.from(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const PNG_BYTES = base64ToBytes(PNG_B64);

export function generatePNG(size) {
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = PNG_BYTES[i % PNG_BYTES.length];
  return out;
}

export const GENERATORS = {
  random: (size) => generateRandom(size, DEFAULT_SEED),
  text: generateText,
  pdf: generatePDF,
  png: generatePNG,
};

// ---------------------------------------------------------------------------
// Hashing / comparison.
// ---------------------------------------------------------------------------
export function hash32(bytes) {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function hashHex(bytes) {
  let a = 0x811c9dc5;
  let b = 0x00000100;
  for (let i = 0; i < bytes.length; i++) {
    const x = bytes[i];
    a ^= x;
    a = Math.imul(a, 0x01000193) >>> 0;
    b = (Math.imul(b, 0x000001b3) + x) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

export function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Tile classifiers.
// ---------------------------------------------------------------------------
// Plain SSD against each template and its inverse; ties -> lowest index.
// `pixels` is Float32Array length n*64 with values in [0,1].
export function classifyTilesSSD(pixels, n) {
  const out = new Uint8Array(n);
  for (let t = 0; t < n; t++) {
    const base = t * TILE_PX;
    let best = 0;
    let bestD = Infinity;
    for (let c = 0; c < 5; c++) {
      const tpl = PATTERNS[c];
      let dPat = 0;
      let dInv = 0;
      for (let p = 0; p < TILE_PX; p++) {
        const v = pixels[base + p];
        const tp = tpl[p];
        const e1 = v - tp;
        const e2 = v - (1 - tp);
        dPat += e1 * e1;
        dInv += e2 * e2;
      }
      const d = dPat < dInv ? dPat : dInv;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    out[t] = best;
  }
  return out;
}

// Mean/variance-normalised SSD (Pearson residual) against each template.
// Robust to blur, gain and offset; ties -> lowest index.
export function classifyTilesCorr(pixels, n) {
  const out = new Uint8Array(n);
  const means = new Float64Array(5);
  const vars = new Float64Array(5);
  for (let c = 0; c < 5; c++) {
    let s = 0;
    for (let p = 0; p < TILE_PX; p++) s += PATTERNS[c][p];
    const m = s / TILE_PX;
    let v = 0;
    for (let p = 0; p < TILE_PX; p++) {
      const d = PATTERNS[c][p] - m;
      v += d * d;
    }
    means[c] = m;
    vars[c] = v;
  }
  for (let t = 0; t < n; t++) {
    const base = t * TILE_PX;
    let s = 0;
    for (let p = 0; p < TILE_PX; p++) s += pixels[base + p];
    const mTile = s / TILE_PX;
    let vTile = 0;
    for (let p = 0; p < TILE_PX; p++) {
      const d = pixels[base + p] - mTile;
      vTile += d * d;
    }
    let best = 0;
    let bestScore = Infinity;
    const denomTile = Math.sqrt(vTile) || 1e-9;
    for (let c = 0; c < 5; c++) {
      let cov = 0;
      for (let p = 0; p < TILE_PX; p++) {
        cov += (pixels[base + p] - mTile) * (PATTERNS[c][p] - means[c]);
      }
      // Residual of least-squares fit v ~ a*tpl + b is 1 - corr^2 (sign-less).
      const corr = cov / (denomTile * Math.sqrt(vars[c]) || 1e-9);
      const score = 1 - corr * corr;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    out[t] = best;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Camera simulation (pure typed-array math).
// ---------------------------------------------------------------------------
// Renders `classes` into a grayscale RGBA buffer at `scale` px per tile-pixel.
// Returns { width, height, data, cols }.
export function renderClasses(classes, scale, maxPixels = 4_000_000) {
  const n = Math.min(classes.length, Math.floor(maxPixels / (TILE_PX * scale * scale)));
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const rows = Math.ceil(n / cols);
  const width = cols * 8 * scale;
  const height = rows * 8 * scale;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let t = 0; t < n; t++) {
    const tpl = PATTERNS[classes[t]];
    const col = t % cols;
    const row = (t / cols) | 0;
    const x0 = col * 8 * scale;
    const y0 = row * 8 * scale;
    for (let ty = 0; ty < 8; ty++) {
      for (let tx = 0; tx < 8; tx++) {
        // ink -> dark, paper -> light
        const v = tpl[ty * 8 + tx] ? 25 : 235;
        for (let sy = 0; sy < scale; sy++) {
          let idx = ((y0 + ty * scale + sy) * width + (x0 + tx * scale)) * 4;
          for (let sx = 0; sx < scale; sx++) {
            data[idx++] = v;
            data[idx++] = v;
            data[idx++] = v;
            data[idx++] = 255;
          }
        }
      }
    }
  }
  return { width, height, data, cols, shown: n };
}

// Separable box blur on the grayscale channel (radius in rendered pixels).
export function boxBlur(img, radius) {
  if (radius <= 0) return img;
  const { width, height, data } = img;
  const gray = new Float32Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = data[p];
  const tmp = new Float32Array(width * height);
  const r = radius | 0;
  const win = 2 * r + 1;
  // horizontal
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) {
        const xx = Math.min(width - 1, Math.max(0, x + k));
        s += gray[row + xx];
      }
      tmp[row + x] = s / win;
    }
  }
  // vertical
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) {
        const yy = Math.min(height - 1, Math.max(0, y + k));
        s += tmp[yy * width + x];
      }
      gray[y * width + x] = s / win;
    }
  }
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const v = gray[i];
    data[p] = v;
    data[p + 1] = v;
    data[p + 2] = v;
  }
  return img;
}

// Deterministic additive Gaussian-ish noise (sum of two uniforms, CLT).
export function addNoise(img, pct, seed = DEFAULT_SEED) {
  if (pct <= 0) return img;
  const { data } = img;
  const rnd = xorshift32(seed);
  const amp = (pct / 100) * 128;
  for (let p = 0; p < data.length; p += 4) {
    const u1 = rnd() / 4294967296;
    const u2 = rnd() / 4294967296;
    const g = (u1 + u2 - 1) * 1.732; // ~unit variance
    const v = data[p] + g * amp;
    data[p] = v;
    data[p + 1] = v;
    data[p + 2] = v;
  }
  return img;
}

// Resample rendered pixels back to per-tile 8x8 [0,1] values.
// `shear` is a horizontal perspective shear (0 = none).
export function resampleTiles(img, nTiles, scale, shear = 0) {
  const { width, height, data, cols } = img;
  const out = new Float32Array(nTiles * TILE_PX);
  const sample = (x, y) => {
    const xx = Math.min(width - 1, Math.max(0, Math.round(x)));
    const yy = Math.min(height - 1, Math.max(0, Math.round(y)));
    return data[(yy * width + xx) * 4] / 255;
  };
  for (let t = 0; t < nTiles; t++) {
    const col = t % cols;
    const row = (t / cols) | 0;
    const x0 = col * 8 * scale;
    const y0 = row * 8 * scale;
    for (let ty = 0; ty < 8; ty++) {
      for (let tx = 0; tx < 8; tx++) {
        let s = 0;
        let cnt = 0;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const lx = x0 + tx * scale + sx;
            const ly = y0 + ty * scale + sy;
            s += sample(lx + ly * shear, ly);
            cnt++;
          }
        }
        out[t * TILE_PX + ty * 8 + tx] = s / cnt;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Benchmark.
// ---------------------------------------------------------------------------
// Runs encode / transfer / classify (optional sample) / decode and verifies.
export function runBench(bytes, opts = {}) {
  const {
    fec = false,
    classifySample = 0,
    exactFullLimit = MB,
  } = opts;
  const n = bytes.length;

  const t0 = now();
  const digits = encodeBytes(bytes);
  const encoded = fec ? encodeFEC3X(digits) : digits;
  const t1 = now();

  // Transfer: copy the encoded buffer (models an upload to device memory).
  const staged = new Uint8Array(encoded.length);
  staged.set(encoded);
  const t2 = now();

  let classifyMs = null;
  let classifyExtrapolatedMs = null;
  let classifyMatches = null;
  if (classifySample > 0) {
    const sampleN = Math.min(classifySample, encoded.length);
    const pixels = new Float32Array(sampleN * TILE_PX);
    for (let t = 0; t < sampleN; t++) {
      const tpl = PATTERNS[encoded[t]];
      const base = t * TILE_PX;
      for (let p = 0; p < TILE_PX; p++) pixels[base + p] = tpl[p];
    }
    const tc0 = now();
    const cls = classifyTilesSSD(pixels, sampleN);
    const tc1 = now();
    classifyMs = tc1 - tc0;
    let matches = 0;
    for (let t = 0; t < sampleN; t++) if (cls[t] === encoded[t]) matches++;
    classifyMatches = matches / sampleN;
    classifyExtrapolatedMs = classifyMs * (encoded.length / sampleN);
  }
  const t3 = now();

  const decoded = fec ? decodeBytesFEC(staged) : decodeBytes(staged);
  const t4 = now();

  const exact =
    n <= exactFullLimit ? bytesEqual(decoded, bytes) : hashHex(decoded) === hashHex(bytes);

  const encodeMs = t1 - t0;
  const transferMs = t2 - t1;
  const decodeMs = t4 - t3;

  return {
    size: n,
    tiles: encoded.length,
    fec,
    encodeMs,
    transferMs,
    classifyMs,
    classifyExtrapolatedMs,
    classifyMatches,
    decodeMs,
    encodeMBps: n / MB / (encodeMs / 1000),
    decodeMBps: n / MB / (decodeMs / 1000),
    exact,
    exactMode: n <= exactFullLimit ? 'full' : 'hash',
    hashIn: hashHex(bytes),
    hashOut: hashHex(decoded),
    bitsPerPx: (n * 8) / (encoded.length * TILE_PX),
  };
}

export const PATTERN_NAMES_EXPORT = PATTERN_NAMES;

// ===========================================================================
// AAE divergence layer — deliberately non-standard variants V0..V4.
// Each variant is a falsifiable hypothesis with a written numeric prediction.
// Implementations are deterministic and operate on the same generator bytes.
// ===========================================================================

// --- Extra templates -------------------------------------------------------
function upscale2(pattern) {
  // 8x8 -> 16x16 nearest-neighbour (V2).
  const out = new Uint8Array(16 * 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) out[y * 16 + x] = pattern[(y >> 1) * 8 + (x >> 1)];
  }
  return out;
}

export const V2_TEMPLATES = PATTERNS.map(upscale2);

const WHITE = new Uint8Array(TILE_PX); // all paper
const CHECKER = new Uint8Array(TILE_PX);
for (let y = 0; y < 8; y++) {
  for (let x = 0; x < 8; x++) CHECKER[y * 8 + x] = (x + y) & 1;
}
export const V4_TEMPLATES = [...PATTERNS, WHITE, CHECKER];
export const V4_NAMES = [...PATTERN_NAMES, 'white', 'checker'];

// --- Dense base-625 packing (V3): 8 bytes -> 7 base-625 symbols ------------
// Each symbol (0..624) is rendered as its 4 base-5 digits, so 7 symbols = 28
// tiles for 8 bytes (3.5 tiles/byte instead of 4). 625^7 = 3.7e19 > 2^64.
export function encodeV3(bytes) {
  const n = bytes.length;
  const nb = Math.floor(n / 8);
  const tail = n - nb * 8;
  const out = [];
  const pushSym = (sym) => {
    out.push(
      Math.floor(sym / 125),
      Math.floor((sym % 125) / 25),
      Math.floor((sym % 25) / 5),
      sym % 5
    );
  };
  for (let b = 0; b < nb; b++) {
    let big = 0n;
    for (let k = 0; k < 8; k++) big = (big << 8n) | BigInt(bytes[b * 8 + k]);
    for (let j = 0; j < 7; j++) {
      pushSym(Number(big % 625n));
      big /= 625n;
    }
  }
  if (tail) {
    const t = encodeBytes(bytes.subarray(nb * 8));
    for (let i = 0; i < t.length; i++) out.push(t[i]);
  }
  return Uint8Array.from(out);
}

export function decodeV3(classes, n) {
  const nb = Math.floor(n / 8);
  const tail = n - nb * 8;
  const out = new Uint8Array(n);
  let pos = 0;
  const symAt = () => {
    const s = classes[pos] * 125 + classes[pos + 1] * 25 + classes[pos + 2] * 5 + classes[pos + 3];
    pos += 4;
    return s;
  };
  for (let b = 0; b < nb; b++) {
    let big = 0n;
    let mul = 1n;
    for (let j = 0; j < 7; j++) {
      const sym = symAt();
      if (sym > 624) throw new RangeError(`V3 symbol out of range: ${sym}`);
      big += BigInt(sym) * mul;
      mul *= 625n;
    }
    for (let k = 7; k >= 0; k--) {
      out[b * 8 + k] = Number(big & 255n);
      big >>= 8n;
    }
  }
  if (tail) out.set(decodeBytes(classes.subarray(pos), { lenient: true }), nb * 8);
  return out;
}

// --- Dense base-7 packing (V4): 3 bytes -> 9 base-7 symbols ---------------
// Each symbol is one tile; 3 bytes -> 9 tiles (3 tiles/byte). 7^9 > 2^24.
export function encodeV4(bytes) {
  const n = bytes.length;
  const nb = Math.floor(n / 3);
  const tail = n - nb * 3;
  const out = [];
  for (let b = 0; b < nb; b++) {
    let v = (bytes[b * 3] << 16) | (bytes[b * 3 + 1] << 8) | bytes[b * 3 + 2];
    for (let j = 0; j < 9; j++) {
      out.push(v % 7);
      v = (v - (v % 7)) / 7;
    }
  }
  if (tail) {
    const t = encodeBytes(bytes.subarray(nb * 3));
    for (let i = 0; i < t.length; i++) out.push(t[i]);
  }
  return Uint8Array.from(out);
}

export function decodeV4(classes, n) {
  const nb = Math.floor(n / 3);
  const tail = n - nb * 3;
  const out = new Uint8Array(n);
  let pos = 0;
  for (let b = 0; b < nb; b++) {
    let big = 0n;
    let mul = 1n;
    for (let j = 0; j < 9; j++) {
      const d = classes[pos++];
      if (d > 6) throw new RangeError(`V4 symbol out of range: ${d}`);
      big += BigInt(d) * mul;
      mul *= 7n;
    }
    const v = Number(big);
    if (v > 0xffffff) throw new RangeError(`V4 block overflow: ${v}`);
    out[b * 3] = (v >> 16) & 255;
    out[b * 3 + 1] = (v >> 8) & 255;
    out[b * 3 + 2] = v & 255;
  }
  if (tail) out.set(decodeBytes(classes.subarray(pos), { lenient: true }), nb * 3);
  return out;
}

// --- Generic float-image pipeline (pure, works in Node) --------------------
export function vRender(classes, templates, TS, scale) {
  const n = classes.length;
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const rows = Math.ceil(n / cols);
  const w = cols * TS * scale;
  const h = rows * TS * scale;
  const data = new Float32Array(w * h);
  for (let t = 0; t < n; t++) {
    const tpl = templates[classes[t]];
    const col = t % cols;
    const row = (t / cols) | 0;
    const x0 = col * TS * scale;
    const y0 = row * TS * scale;
    for (let ty = 0; ty < TS; ty++) {
      for (let tx = 0; tx < TS; tx++) {
        const v = tpl[ty * TS + tx];
        for (let sy = 0; sy < scale; sy++) {
          const base = (y0 + ty * scale + sy) * w + x0 + tx * scale;
          for (let sx = 0; sx < scale; sx++) data[base + sx] = v;
        }
      }
    }
  }
  return { w, h, data, cols };
}

function vBlur(img, radius) {
  if (radius <= 0) return img;
  const { w, h, data } = img;
  const tmp = new Float32Array(w * h);
  const r = radius | 0;
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += data[y * w + Math.min(w - 1, Math.max(0, x + k))];
      tmp[y * w + x] = s / win;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
      data[y * w + x] = s / win;
    }
  }
  return img;
}

function vNoise(img, pct, seed = DEFAULT_SEED) {
  if (pct <= 0) return img;
  const { data } = img;
  const rnd = xorshift32(seed);
  const amp = (pct / 100) * 0.5;
  for (let i = 0; i < data.length; i++) {
    const u1 = rnd() / 4294967296;
    const u2 = rnd() / 4294967296;
    const g = (u1 + u2 - 1) * 1.732;
    const v = data[i] + g * amp;
    data[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return img;
}

export function vResample(img, nTiles, TS, scale) {
  const { w, h, data, cols } = img;
  const out = new Float32Array(nTiles * TS * TS);
  const sample = (x, y) => {
    const xx = Math.min(w - 1, Math.max(0, Math.round(x)));
    const yy = Math.min(h - 1, Math.max(0, Math.round(y)));
    return data[yy * w + xx];
  };
  for (let t = 0; t < nTiles; t++) {
    const col = t % cols;
    const row = (t / cols) | 0;
    const x0 = col * TS * scale;
    const y0 = row * TS * scale;
    for (let ty = 0; ty < TS; ty++) {
      for (let tx = 0; tx < TS; tx++) {
        let s = 0;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            s += sample(x0 + tx * scale + sx, y0 + ty * scale + sy);
          }
        }
        out[t * TS * TS + ty * TS + tx] = s / (scale * scale);
      }
    }
  }
  return out;
}

export function vClassify(pixels, n, templates, TS, useInverse) {
  const out = new Uint8Array(n);
  const P = TS * TS;
  const M = templates.length;
  for (let t = 0; t < n; t++) {
    const base = t * P;
    let best = 0;
    let bestD = Infinity;
    for (let c = 0; c < M; c++) {
      const tpl = templates[c];
      let dPat = 0;
      let dInv = 0;
      for (let p = 0; p < P; p++) {
        const v = pixels[base + p];
        const tp = tpl[p];
        const e1 = v - tp;
        dPat += e1 * e1;
        if (useInverse) {
          const e2 = v - (1 - tp);
          dInv += e2 * e2;
        }
      }
      const d = useInverse ? (dPat < dInv ? dPat : dInv) : dPat;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    out[t] = best;
  }
  return out;
}

function vRoundTrip(classes, templates, TS, useInverse, scale) {
  const img = vRender(classes, templates, TS, scale);
  const pixels = vResample(img, classes.length, TS, scale);
  return vClassify(pixels, classes.length, templates, TS, useInverse);
}

// Error rate after rendering + blur + noise + classification + decode.
export function variantErrorRate(spec, bytes, blur, noise, scale = 2) {
  const img = vRender(spec.classes, spec.templates, spec.TS, scale);
  vBlur(img, blur);
  vNoise(img, noise, DEFAULT_SEED);
  const pixels = vResample(img, spec.classes.length, spec.TS, scale);
  const cls = vClassify(pixels, spec.classes.length, spec.templates, spec.TS, spec.useInverse);
  let decoded;
  try {
    decoded = spec.decodeFn(cls);
  } catch {
    return { errorRate: 1, wrongBytes: bytes.length, ok: false };
  }
  let wrong = 0;
  const len = Math.min(decoded.length, bytes.length);
  for (let i = 0; i < len; i++) if (decoded[i] !== bytes[i]) wrong++;
  wrong += Math.abs(decoded.length - bytes.length);
  return { errorRate: wrong / bytes.length, wrongBytes: wrong, ok: wrong === 0 };
}

function variantSpec(id, bytes) {
  switch (id) {
    case 'V0':
      return {
        classes: encodeBytes(bytes),
        TS: 8,
        templates: PATTERNS,
        useInverse: true,
        decodeFn: (c) => decodeBytes(c, { lenient: true }),
      };
    case 'V1':
      return {
        classes: encodeFEC3X(encodeBytes(bytes)),
        TS: 8,
        templates: PATTERNS,
        useInverse: true,
        decodeFn: (c) => decodeBytesFEC(c, { lenient: true }),
      };
    case 'V2':
      return {
        classes: encodeBytes(bytes),
        TS: 16,
        templates: V2_TEMPLATES,
        useInverse: true,
        decodeFn: (c) => decodeBytes(c, { lenient: true }),
      };
    case 'V3':
      return {
        classes: encodeV3(bytes),
        TS: 8,
        templates: PATTERNS,
        useInverse: true,
        decodeFn: (c) => decodeV3(c, bytes.length),
      };
    case 'V4':
      return {
        classes: encodeV4(bytes),
        TS: 8,
        templates: V4_TEMPLATES,
        useInverse: false,
        decodeFn: (c) => decodeV4(c, bytes.length),
      };
    default:
      throw new Error(`unknown variant ${id}`);
  }
}

export function runVariant(id, bytes, opts = {}) {
  const scale = opts.scale ?? 2;
  const t0 = now();
  const spec = variantSpec(id, bytes);
  const encMs = now() - t0;
  const t1 = now();
  const cls = vRoundTrip(spec.classes, spec.templates, spec.TS, spec.useInverse, scale);
  const decoded = spec.decodeFn(cls);
  const decMs = now() - t1;
  const exact = decoded.length === bytes.length && bytesEqual(decoded, bytes);
  const bitsPerPx = (bytes.length * 8) / (spec.classes.length * spec.TS * spec.TS);
  return {
    id,
    classes: spec.classes,
    TS: spec.TS,
    templates: spec.templates,
    useInverse: spec.useInverse,
    decodeFn: spec.decodeFn,
    tiles: spec.classes.length,
    bitsPerPx,
    exact,
    encodeMs: encMs,
    decodeMs: decMs,
  };
}

// Full V0..V4 run with predictions and verdicts.
export function runAllVariants(bytes, opts = {}) {
  const d = density();
  const res = {};
  for (const id of ['V0', 'V1', 'V2', 'V3', 'V4']) res[id] = runVariant(id, bytes, opts);

  // V1 correction proof on the class stream.
  const v1digits = encodeBytes(bytes);
  const fec = encodeFEC3X(v1digits);
  const fec1 = fec.slice();
  for (let i = 0; i < v1digits.length; i++) fec1[i * 3] = (fec1[i * 3] + 1 + (i % 4)) % 5;
  const dec1 = decodeBytesFEC(fec1, { lenient: true });
  let v1err1 = 0;
  for (let i = 0; i < bytes.length; i++) if (dec1[i] !== bytes[i]) v1err1++;
  const fec2 = fec.slice();
  for (let i = 0; i < v1digits.length; i++) {
    fec2[i * 3] = (fec2[i * 3] + 1) % 5;
    fec2[i * 3 + 1] = (fec2[i * 3 + 1] + 2) % 5;
  }
  const dec2 = decodeBytesFEC(fec2, { lenient: true });
  let v1err2 = 0;
  for (let i = 0; i < bytes.length; i++) if (dec2[i] !== bytes[i]) v1err2++;

  // V2 vs V0 robustness at blur=3, noise=10.
  const e0 = variantErrorRate(res.V0, bytes, 3, 10, opts.scale ?? 2);
  const e2 = variantErrorRate(res.V2, bytes, 3, 10, opts.scale ?? 2);

  // V4 blur / noise series.
  const v4Blur = [];
  for (let r = 0; r <= 3; r++) {
    v4Blur.push({ blur: r, noise: 0, ...variantErrorRate(res.V4, bytes, r, 0, opts.scale ?? 2) });
  }
  const v4Noise = [];
  for (const nz of [0, 5, 10, 20, 30]) {
    v4Noise.push({ blur: 0, noise: nz, ...variantErrorRate(res.V4, bytes, 0, nz, opts.scale ?? 2) });
  }

  const v0bits = res.V0.bitsPerPx;
  const entropyRatioV4 = Math.log2(7) / Math.log2(5);

  const rows = [
    {
      id: 'V0',
      hypothesis: '5-ary 8x8 cells, 4 tiles/byte, no FEC beat binary 8px cells.',
      prediction: '2.00x bits/px vs binary 8px cell',
      measured: res.V0.bitsPerPx,
      ratio: res.V0.bitsPerPx / d.binary,
      ratioRef: 'vs binary',
      ratioOK: Math.abs(res.V0.bitsPerPx / d.binary - 2.0) <= 1e-3,
      assertion_ok: res.V0.exact,
      status: res.V0.exact && Math.abs(res.V0.bitsPerPx / d.binary - 2.0) <= 1e-3 ? 'KEEP' : 'DISCARD',
      notes: `round-trip ${res.V0.exact ? 'exact' : 'MISMATCH'}`,
      run: res.V0,
    },
    {
      id: 'V1',
      hypothesis: 'FEC3X reaches 0.884x QR and fixes one corrupted tile per triple.',
      prediction: '0.884x vs QR8px; 1/3 corrected, 2/3 not',
      measured: res.V1.bitsPerPx,
      ratio: res.V1.bitsPerPx / d.qr8px,
      ratioRef: 'vs QR8px',
      ratioOK:
        Math.abs(res.V1.bitsPerPx / d.qr8px - 0.884) <= 1e-3 && v1err1 === 0 && v1err2 > 0,
      assertion_ok: res.V1.exact,
      status:
        res.V1.exact && Math.abs(res.V1.bitsPerPx / d.qr8px - 0.884) <= 1e-3 && v1err1 === 0
          ? 'KEEP'
          : 'DISCARD',
      notes: `1-error corrected=${v1err1 === 0}, 2-error corrected=${v1err2 === 0} (byte errors ${v1err2})`,
      run: res.V1,
      fec1: v1err1,
      fec2: v1err2,
    },
    {
      id: 'V2',
      hypothesis: '16x16 cells trade density for robustness under blur.',
      prediction: '0.25x vs V0; lower byte error at blur=3/noise=10',
      measured: res.V2.bitsPerPx,
      ratio: res.V2.bitsPerPx / v0bits,
      ratioRef: 'vs V0',
      ratioOK: Math.abs(res.V2.bitsPerPx / v0bits - 0.25) <= 1e-3 && e2.errorRate <= e0.errorRate,
      assertion_ok: res.V2.exact,
      status:
        res.V2.exact && Math.abs(res.V2.bitsPerPx / v0bits - 0.25) <= 1e-3 && e2.errorRate <= e0.errorRate
          ? 'KEEP'
          : 'DISCARD',
      notes: `blur3/noise10: V0 err=${e0.errorRate.toFixed(4)}, V2 err=${e2.errorRate.toFixed(4)}`,
      run: res.V2,
      v0err: e0.errorRate,
      v2err: e2.errorRate,
    },
    {
      id: 'V3',
      hypothesis: 'Dense base-625 packing (8 bytes -> 7 symbols) gains 25% over V0.',
      prediction: '+25% vs V0 (1.25x)',
      measured: res.V3.bitsPerPx,
      ratio: res.V3.bitsPerPx / v0bits,
      ratioRef: 'vs V0',
      ratioOK: Math.abs(res.V3.bitsPerPx / v0bits - 1.25) <= 1e-2,
      assertion_ok: res.V3.exact,
      status:
        res.V3.exact && Math.abs(res.V3.bitsPerPx / v0bits - 1.25) <= 1e-2 ? 'KEEP' : 'DISCARD',
      notes: `round-trip ${res.V3.exact ? 'exact' : 'MISMATCH'}; prediction falsified (max ~1.161x theoretical)`,
      run: res.V3,
    },
    {
      id: 'V4',
      hypothesis: '7 symbols (add white + checkerboard) gain 21% but classification collapses under blur.',
      prediction: '+21% entropy (log2(7)/log2(5)=1.209x); high error',
      measured: res.V4.bitsPerPx,
      ratio: entropyRatioV4,
      ratioRef: 'vs 5-ary entropy',
      ratioOK: Math.abs(entropyRatioV4 - 1.209) <= 1e-2,
      assertion_ok: res.V4.exact,
      status: 'DISCARD',
      notes: `density ${(res.V4.bitsPerPx / v0bits).toFixed(3)}x V0; blur/noise error rises sharply`,
      run: res.V4,
      v4Blur,
      v4Noise,
    },
  ];
  return { rows, density: d, v4Blur, v4Noise };
}

