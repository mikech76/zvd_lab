// ZVD Lab — DOM wiring: language, live codec, camera lab, benchmarks, variants,
// canvas charts. No libraries, no network.

import { PATTERNS, TILE_SIZE, TILE_PX, TILE_COUNT } from './tiles.js';
import {
  encodeBytes,
  decodeBytes,
  encodeFEC3X,
  decodeBytesFEC,
  density,
  QR_V40,
} from './codec.js';
import {
  runBench,
  runAllVariants,
  generateRandom,
  generateText,
  generatePDF,
  generatePNG,
  renderClasses,
  boxBlur,
  addNoise,
  resampleTiles,
  classifyTilesCorr,
  hashHex,
  bytesEqual,
  MB,
  now,
} from './bench.js';
import { classifyTilesGPU, gpuSupported } from './gpu.js';
import { makeT } from './i18n.js';

const $ = (id) => document.getElementById(id);
const state = {
  lang: 'ru',
  t: makeT('ru'),
  fileBytes: null,
  codec: null,
  benchResults: [],
  variantRows: [],
  cameraGrid: null,
  gpuOk: null,
};

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function setText(el, s) {
  if (el) el.textContent = s;
}
function fmtInt(n) {
  return n.toLocaleString('en-US');
}
function fmtSize(bytes) {
  if (bytes >= MB) return (bytes / MB).toFixed(0) + ' MB';
  return (bytes / 1024).toFixed(0) + ' KB';
}
function fmtMs(ms) {
  return ms >= 100 ? ms.toFixed(0) : ms.toFixed(1);
}

// ---------------------------------------------------------------------------
// i18n
// ---------------------------------------------------------------------------
function methodParagraphs(t) {
  return [t('methodP1'), t('methodP2'), t('methodP3'), t('methodP4'), t('methodP5'), t('methodP6')];
}
function limitItems(t) {
  return [t('limit1'), t('limit2'), t('limit3'), t('limit4')];
}

function applyLang(lang) {
  state.lang = lang;
  state.t = makeT(lang);
  const t = state.t;
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) {
    setText(el, t(el.getAttribute('data-i18n')));
  }
  $('btnRu').classList.toggle('active', lang === 'ru');
  $('btnEn').classList.toggle('active', lang === 'en');

  drawVerdict();
  drawMethod();
  updateGpuPill();
  if (state.codec) updateCodecStats();
  else setText($('codecBadge'), t('badgeIdle'));
  renderBenchTable();
  renderVariantTable();
  drawAllCharts();
}

function drawVerdict() {
  const t = state.t;
  const d = density();
  setText($('vRaw'), d.raw.toFixed(5));
  setText($('vQr'), d.qr8px.toFixed(6));
  setText($('vRatio'), (d.ratios.rawQR).toFixed(2) + '×');
  setText($('vFec'), d.fec3x.toFixed(5));
  setText($('vFecRatio'), (d.ratios.fecQR).toFixed(3) + '×');
  setText($('vStates334'), '2^2672');
  setText($('vStates1mb'), '2^8388608');
  $('claim265Body').textContent = t('claim265Body', {
    raw: d.raw.toFixed(5),
    qr: d.qr8px.toFixed(6),
    ratio: d.ratios.rawQR.toFixed(2),
    fec: d.fec3x.toFixed(5),
    fecRatio: d.ratios.fecQR.toFixed(3),
  });
}

function drawMethod() {
  const t = state.t;
  const box = $('methodBody');
  box.textContent = '';
  for (const p of methodParagraphs(t)) {
    const el = document.createElement('p');
    el.textContent = p;
    box.appendChild(el);
  }
  const ul = $('limitsBody');
  ul.textContent = '';
  for (const s of limitItems(t)) {
    const li = document.createElement('li');
    li.textContent = s;
    ul.appendChild(li);
  }
}

async function initGpuStatus() {
  if (!gpuSupported()) {
    state.gpuOk = false;
    updateGpuPill();
    return;
  }
  try {
    const px = new Float32Array(TILE_PX);
    const tpl = PATTERNS[1];
    for (let i = 0; i < TILE_PX; i++) px[i] = tpl[i];
    const res = await classifyTilesGPU(px, 1);
    state.gpuOk = !!res && res[0] === 1;
  } catch {
    state.gpuOk = false;
  }
  updateGpuPill();
}
function updateGpuPill() {
  const el = $('gpuStatus');
  if (!el) return;
  const t = state.t;
  if (state.gpuOk === null) return;
  el.textContent = state.gpuOk ? t('gpuAvailable') : t('gpuUnavailable');
  el.className = 'pill ' + (state.gpuOk ? 'good' : 'warn');
}

// ---------------------------------------------------------------------------
// codec live
// ---------------------------------------------------------------------------
function getCodecBytes() {
  if (state.fileBytes) return state.fileBytes;
  const s = $('codecText').value;
  if (!s) return null;
  return new TextEncoder().encode(s);
}

function drawRGBA(canvas, img) {
  const off = document.createElement('canvas');
  off.width = img.width;
  off.height = img.height;
  off.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0);
}

function renderCodec() {
  const t = state.t;
  const bytes = getCodecBytes();
  if (!bytes || bytes.length === 0) {
    setText($('codecMsg'), t('codecEmpty'));
    state.codec = null;
    setText($('codecBadge'), t('badgeIdle'));
    return null;
  }
  const base = encodeBytes(bytes);
  const fec = $('codecFec').checked;
  const displayed = fec ? encodeFEC3X(base) : base;
  state.codec = { bytes, base, displayed, fec };
  updateCodecStats();
  setText($('codecMsg'), '');
  const totalPx = displayed.length * TILE_PX;
  if (totalPx <= 4_000_000) {
    drawRGBA($('codecCanvas'), renderClasses(displayed, 1, 4_000_000));
  } else {
    // Render a capped preview only (never 5 MB worth of pixels).
    drawRGBA($('codecCanvas'), renderClasses(displayed, 1, 4_000_000));
  }
  return state.codec;
}

function updateCodecStats() {
  const c = state.codec;
  if (!c) return;
  setText($('statBytes'), fmtInt(c.bytes.length));
  setText($('statTiles'), fmtInt(c.displayed.length));
  const bitsPx = (c.bytes.length * 8) / (c.displayed.length * TILE_PX);
  setText($('statBits'), bitsPx.toFixed(5));
}

function decodeCodec() {
  const t = state.t;
  const c = state.codec || renderCodec();
  if (!c) return;
  let decoded;
  try {
    decoded = c.fec ? decodeBytesFEC(c.displayed, { lenient: true }) : decodeBytes(c.displayed, { lenient: true });
  } catch (e) {
    setText($('codecBadge'), t('badgeFail'));
    setText($('codecMsg'), String(e.message || e));
    return;
  }
  const ok = decoded.length === c.bytes.length && bytesEqual(decoded, c.bytes);
  setText($('codecBadge'), ok ? t('badgeOk') : t('badgeFail'));
  $('codecBadge').className = 'pill ' + (ok ? 'good' : 'bad');
  let diff = 0;
  for (let i = 0; i < Math.min(decoded.length, c.bytes.length); i++) if (decoded[i] !== c.bytes[i]) diff++;
  diff += Math.abs(decoded.length - c.bytes.length);
  setText(
    $('codecMsg'),
    ok ? `hash ${hashHex(decoded)}` : `${diff} byte(s) differ`
  );
}

// ---------------------------------------------------------------------------
// camera lab
// ---------------------------------------------------------------------------
const CAM_NOISE = [0, 5, 10, 20, 30];

function cameraBytes(scale) {
  const t = state.t;
  const text = $('cameraText').value;
  let bytes = new TextEncoder().encode(text);
  const allowedTiles = Math.floor(4_000_000 / (TILE_PX * scale * scale));
  const allowedBytes = Math.floor(allowedTiles / 4);
  if (bytes.length > allowedBytes) {
    bytes = bytes.subarray(0, allowedBytes);
    return { bytes, truncated: true };
  }
  return { bytes, truncated: false };
}

function classifyCamera(pixels, n) {
  return classifyTilesCorr(pixels, n);
}

function cameraErrorAt(classes, n, bytes, scale, blur, noise, shear) {
  const img = renderClasses(classes, scale, 4_000_000);
  boxBlur(img, blur);
  addNoise(img, noise, 42);
  const pixels = resampleTiles(img, n, scale, shear);
  const cls = classifyCamera(pixels, n);
  let decoded;
  try {
    decoded = decodeBytes(cls, { lenient: true });
  } catch {
    return { err: 1, img, wrongTiles: n };
  }
  let wrong = 0;
  const len = Math.min(decoded.length, bytes.length);
  for (let i = 0; i < len; i++) if (decoded[i] !== bytes[i]) wrong++;
  wrong += Math.abs(decoded.length - bytes.length);
  let wrongTiles = 0;
  for (let i = 0; i < n; i++) if (cls[i] !== classes[i]) wrongTiles++;
  return { err: wrong / bytes.length, img, wrongTiles };
}

async function runCamera() {
  const t = state.t;
  const scale = Number($('camScale').value);
  const { bytes, truncated } = cameraBytes(scale);
  if (bytes.length === 0) return;
  const shear = $('camPersp').checked ? 0.15 : 0;
  const classes = encodeBytes(bytes);
  const n = classes.length;

  // Full blur x noise grid (deterministic).
  const grid = [];
  for (let b = 0; b <= 3; b++) {
    for (const nz of CAM_NOISE) {
      const r = cameraErrorAt(classes, n, bytes, scale, b, nz, shear);
      grid.push({ blur: b, noise: nz, err: r.err, wrongTiles: r.wrongTiles });
    }
  }
  state.cameraGrid = grid;

  const blur = Number($('camBlur').value);
  const noise = Number($('camNoise').value);
  const cur = grid.find((g) => g.blur === blur && g.noise === noise);
  const disp = cameraErrorAt(classes, n, bytes, scale, blur, noise, shear);
  drawRGBA($('cameraCanvas'), disp.img);

  setText($('camErr'), (100 * cur.err).toFixed(2) + '%');
  setText($('camWrong'), `${cur.wrongTiles} / ${n}`);
  const msg = truncated ? 'payload truncated to fit the 4,000,000 px cap' : '';
  setText($('camMsg'), msg);
  drawErrorChart();
}

// ---------------------------------------------------------------------------
// benchmarks
// ---------------------------------------------------------------------------
const BENCH_SIZES = [
  { label: '100 KB', bytes: 100 * 1024, on: true },
  { label: '500 KB', bytes: 500 * 1024, on: false },
  { label: '1 MB', bytes: MB, on: true },
  { label: '5 MB', bytes: 5 * MB, on: false },
];
const BENCH_TYPES = [
  { id: 'random', label: 'random', gen: (s) => generateRandom(s, 42), on: true },
  { id: 'text', label: 'text', gen: (s) => generateText(s), on: true },
  { id: 'pdf', label: 'pdf', gen: (s) => generatePDF(s), on: false },
  { id: 'png', label: 'png', gen: (s) => generatePNG(s), on: false },
];

function buildBenchControls() {
  const sz = $('benchSizes');
  sz.textContent = '';
  state.benchSizes = BENCH_SIZES.map((s) => {
    const lab = document.createElement('label');
    lab.className = 'checks';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = s.on;
    cb.dataset.bytes = String(s.bytes);
    const span = document.createElement('span');
    span.textContent = s.label;
    lab.appendChild(cb);
    lab.appendChild(span);
    sz.appendChild(lab);
    return cb;
  });
  const ty = $('benchTypes');
  ty.textContent = '';
  state.benchTypes = BENCH_TYPES.map((s) => {
    const lab = document.createElement('label');
    lab.className = 'checks';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = s.on;
    cb.dataset.type = s.id;
    const span = document.createElement('span');
    span.textContent = s.label;
    lab.appendChild(cb);
    lab.appendChild(span);
    ty.appendChild(lab);
    return cb;
  });
}

const yieldToUI = () => new Promise((r) => setTimeout(r, 0));

async function runBenchmarks() {
  const t = state.t;
  const fec = $('benchFec').checked;
  const sizes = state.benchSizes.filter((c) => c.checked).map((c) => Number(c.dataset.bytes));
  const types = state.benchTypes.filter((c) => c.checked).map((c) => c.dataset.type);
  if (!sizes.length || !types.length) return;

  $('btnBench').disabled = true;
  setText($('benchStatus'), t('benchRunning'));
  state.benchResults = [];
  renderBenchTable();

  for (const size of sizes) {
    const effSize = fec ? Math.min(size, MB) : size;
    for (const type of types) {
      setText($('benchStatus'), `${t('benchRunning')} ${type} ${fmtSize(effSize)}`);
      await yieldToUI();
      const gen = BENCH_TYPES.find((x) => x.id === type).gen;
      const bytes = gen(effSize);
      const r = runBench(bytes, { fec, classifySample: 20000, exactFullLimit: MB });
      r.type = type;
      r.targetSize = size;
      r.fec = fec;
      state.benchResults.push(r);
      renderBenchTable();
      renderStage(r);
      await yieldToUI();
    }
  }
  $('btnBench').disabled = false;
  setText($('benchStatus'), `${state.benchResults.length} row(s)`);
  drawBenchCharts();
}

function renderStage(r) {
  const t = state.t;
  const box = $('stageBox');
  const parts = [
    `${t('stageEncode')} ${fmtMs(r.encodeMs)} ${t('unitMs')}`,
    `${t('stageTransfer')} ${fmtMs(r.transferMs)} ${t('unitMs')}`,
  ];
  if (r.classifyMs != null) {
    parts.push(
      `${t('stageClassify')} ${fmtMs(r.classifyMs)} ${t('unitMs')} (sample, ×${fmtInt(
        Math.round(r.classifyExtrapolatedMs / r.classifyMs)
      )} est. ${fmtMs(r.classifyExtrapolatedMs)} ${t('unitMs')})`
    );
  } else {
    parts.push(`${t('stageClassify')} —`);
  }
  parts.push(`${t('stageDecode')} ${fmtMs(r.decodeMs)} ${t('unitMs')}`);
  box.textContent = t('stageTitle') + ': ' + parts.join(' · ');
}

function renderBenchTable() {
  const t = state.t;
  const body = $('benchBody');
  body.textContent = '';
  for (const r of state.benchResults) {
    const tr = document.createElement('tr');
    const td = (txt, cls) => {
      const cell = document.createElement('td');
      cell.textContent = txt;
      if (cls) cell.className = cls;
      return cell;
    };
    tr.appendChild(td(r.type + (r.fec ? ' ·FEC' : '')));
    tr.appendChild(td(fmtSize(r.targetSize)));
    tr.appendChild(td(`${r.encodeMBps.toFixed(1)} ${t('unitMbs')} / ${fmtMs(r.encodeMs)}`));
    tr.appendChild(td(`${r.decodeMBps.toFixed(1)} ${t('unitMbs')} / ${fmtMs(r.decodeMs)}`));
    tr.appendChild(td(fmtInt(r.tiles)));
    tr.appendChild(td(r.bitsPerPx.toFixed(5)));
    const exact = td(r.exact ? 'OK' : 'FAIL', r.exact ? 'good' : 'bad');
    tr.appendChild(exact);
    body.appendChild(tr);
  }
}

// ---------------------------------------------------------------------------
// variants
// ---------------------------------------------------------------------------
async function runVariants() {
  const t = state.t;
  $('btnVariants').disabled = true;
  setText($('variantsStatus'), t('variantsRunning'));
  await yieldToUI();
  try {
    const bytes = generateRandom(2048, 42);
    const { rows } = runAllVariants(bytes, { scale: 2 });
    state.variantRows = rows;
    renderVariantTable();
    drawVariantChart();
    setText($('variantsStatus'), `V0..V4 · ${rows.filter((r) => r.status === 'KEEP').length} KEEP / ${rows.filter((r) => r.status === 'DISCARD').length} DISCARD`);
  } catch (e) {
    setText($('variantsStatus'), String(e.message || e));
  }
  $('btnVariants').disabled = false;
}

function renderVariantTable() {
  const t = state.t;
  const body = $('variantsBody');
  body.textContent = '';
  for (const r of state.variantRows) {
    const tr = document.createElement('tr');
    const td = (txt, cls) => {
      const cell = document.createElement('td');
      cell.textContent = txt;
      if (cls) cell.className = cls;
      return cell;
    };
    tr.appendChild(td(r.id));
    tr.appendChild(td(r.prediction));
    tr.appendChild(td(r.measured.toFixed(6)));
    tr.appendChild(td(`${r.ratio.toFixed(3)}× ${r.ratioRef}`));
    tr.appendChild(td(r.status, r.status === 'KEEP' ? 'good' : 'bad'));
    tr.appendChild(td(r.notes));
    body.appendChild(tr);
  }
}

// ---------------------------------------------------------------------------
// charts (canvas 2D, no libraries)
// ---------------------------------------------------------------------------
const COL = {
  grid: '#22303f',
  text: '#8b98a9',
  axis: '#3a4a5f',
  a: '#4ea1ff',
  b: '#6ee7b7',
  c: '#fbbf24',
  d: '#f87171',
  e: '#c084fc',
};

function chartSetup(canvas) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = COL.text;
  ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  return { ctx, W, H };
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * p;
}

function axes(ctx, W, H, pad, yMax, yLabel) {
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  ctx.strokeStyle = COL.grid;
  ctx.fillStyle = COL.text;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(pad.l + plotW, y);
    ctx.stroke();
    const val = yMax * (1 - i / 4);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(val >= 10 ? val.toFixed(0) : val.toFixed(2), pad.l - 6, y);
  }
  ctx.strokeStyle = COL.axis;
  ctx.beginPath();
  ctx.moveTo(pad.l, pad.t);
  ctx.lineTo(pad.l, pad.t + plotH);
  ctx.lineTo(pad.l + plotW, pad.t + plotH);
  ctx.stroke();
  if (yLabel) {
    ctx.save();
    ctx.translate(12, pad.t + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(yLabel, 0, 0);
    ctx.restore();
  }
  return { plotW, plotH, x0: pad.l, y0: pad.t };
}

function drawGroupedBars(canvas, labels, series, unit) {
  const { ctx, W, H } = chartSetup(canvas);
  const pad = { l: 52, r: 14, t: 26, b: 36 };
  let yMax = 0;
  for (const s of series) for (const v of s.values) yMax = Math.max(yMax, v);
  yMax = niceMax(yMax * 1.15) || 1;
  const { plotW, plotH, x0, y0 } = axes(ctx, W, H, pad, yMax, unit);
  const n = labels.length;
  const m = series.length;
  const groupW = plotW / Math.max(1, n);
  const barW = Math.min(34, (groupW * 0.7) / m);
  for (let i = 0; i < n; i++) {
    const gx = x0 + groupW * i + groupW / 2 - (barW * m) / 2;
    for (let j = 0; j < m; j++) {
      const v = series[j].values[i] || 0;
      const h = (v / yMax) * plotH;
      ctx.fillStyle = series[j].color;
      ctx.fillRect(gx + j * barW, y0 + plotH - h, barW - 2, h);
    }
    ctx.fillStyle = COL.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(labels[i], x0 + groupW * i + groupW / 2, y0 + plotH + 7);
  }
  // legend
  let lx = pad.l;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const s of series) {
    ctx.fillStyle = s.color;
    ctx.fillRect(lx, 10, 10, 10);
    ctx.fillStyle = COL.text;
    ctx.fillText(s.label, lx + 14, 15);
    lx += 18 + ctx.measureText(s.label).width + 12;
  }
}

function drawSimpleBars(canvas, items, unit) {
  const { ctx, W, H } = chartSetup(canvas);
  const pad = { l: 60, r: 14, t: 22, b: 42 };
  let yMax = 0;
  for (const it of items) yMax = Math.max(yMax, it.value);
  yMax = niceMax(yMax * 1.15) || 1;
  const { plotW, plotH, x0, y0 } = axes(ctx, W, H, pad, yMax, unit);
  const n = items.length;
  const slot = plotW / Math.max(1, n);
  const barW = Math.min(52, slot * 0.6);
  for (let i = 0; i < n; i++) {
    const it = items[i];
    const h = (it.value / yMax) * plotH;
    const bx = x0 + slot * i + slot / 2 - barW / 2;
    ctx.fillStyle = it.color || COL.a;
    ctx.fillRect(bx, y0 + plotH - h, barW, h);
    ctx.fillStyle = COL.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(it.value.toFixed(5), bx + barW / 2, y0 + plotH - h - 3);
    ctx.textBaseline = 'top';
    ctx.fillText(it.label, x0 + slot * i + slot / 2, y0 + plotH + 7);
  }
}

function drawLineChart(canvas, xVals, series, xLabel, yLabel) {
  const { ctx, W, H } = chartSetup(canvas);
  const pad = { l: 56, r: 16, t: 28, b: 40 };
  let yMax = 0;
  for (const s of series) for (const v of s.values) yMax = Math.max(yMax, v);
  yMax = Math.max(0.05, niceMax(yMax * 1.15));
  const { plotW, plotH, x0, y0 } = axes(ctx, W, H, pad, yMax, yLabel);
  const n = xVals.length;
  const xAt = (i) => x0 + (n === 1 ? plotW / 2 : (plotW * i) / (n - 1));
  for (const s of series) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = xAt(i);
      const y = y0 + plotH - (s.values[i] / yMax) * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = s.color;
    for (let i = 0; i < n; i++) {
      const x = xAt(i);
      const y = y0 + plotH - (s.values[i] / yMax) * plotH;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = COL.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; i < n; i++) ctx.fillText(String(xVals[i]), xAt(i), y0 + plotH + 8);
  if (xLabel) ctx.fillText(xLabel, x0 + plotW / 2, y0 + plotH + 22);
  // legend
  let lx = pad.l;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const s of series) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lx, 14);
    ctx.lineTo(lx + 16, 14);
    ctx.stroke();
    ctx.fillStyle = COL.text;
    ctx.fillText(s.label, lx + 20, 14);
    lx += 24 + ctx.measureText(s.label).width + 12;
  }
}

function drawErrorChart() {
  if (!state.cameraGrid) return;
  const series = [];
  for (let b = 0; b <= 3; b++) {
    const values = CAM_NOISE.map((nz) => {
      const g = state.cameraGrid.find((x) => x.blur === b && x.noise === nz);
      return g ? g.err : 0;
    });
    series.push({ label: `blur ${b}`, color: [COL.a, COL.b, COL.c, COL.d][b], values });
  }
  drawLineChart($('chartError'), CAM_NOISE, series, 'noise %', 'byte error rate');
}

function drawBenchCharts() {
  const t = state.t;
  // encode/decode grouped bars per size (random rows preferred).
  let rows = state.benchResults.filter((r) => r.type === 'random' && !r.fec);
  if (!rows.length) rows = state.benchResults.slice();
  const labels = rows.map((r) => fmtSize(r.targetSize));
  drawGroupedBars(
    $('chartBars'),
    labels,
    [
      { label: t('thEncode'), color: COL.a, values: rows.map((r) => r.encodeMBps) },
      { label: t('thDecode'), color: COL.b, values: rows.map((r) => r.decodeMBps) },
    ],
    t('unitMbs')
  );
  drawDensityChart();
}

function drawDensityChart() {
  const d = density();
  drawSimpleBars(
    $('chartDensity'),
    [
      { label: 'raw', value: d.raw, color: COL.a },
      { label: 'binary', value: d.binary, color: COL.b },
      { label: 'FEC3X', value: d.fec3x, color: COL.c },
      { label: '5-ary', value: d.fiveAry, color: COL.e },
      { label: 'QR8px', value: d.qr8px, color: COL.d },
    ],
    'bits/px'
  );
}

function drawVariantChart() {
  const items = state.variantRows.map((r) => ({
    label: r.id,
    value: r.measured,
    color: r.status === 'KEEP' ? COL.b : COL.d,
  }));
  if (!items.length) return;
  drawSimpleBars($('chartVariants'), items, 'bits/px');
}

function drawAllCharts() {
  drawDensityChart();
  if (state.benchResults.length) drawBenchCharts();
  if (state.cameraGrid) drawErrorChart();
  if (state.variantRows.length) drawVariantChart();
}

// ---------------------------------------------------------------------------
// wiring
// ---------------------------------------------------------------------------
function wire() {
  $('btnRu').addEventListener('click', () => applyLang('ru'));
  $('btnEn').addEventListener('click', () => applyLang('en'));

  $('btnEncode').addEventListener('click', () => {
    renderCodec();
    setText($('codecBadge'), state.t('badgeIdle'));
    $('codecBadge').className = 'pill';
  });
  $('btnDecode').addEventListener('click', decodeCodec);
  $('btnClear').addEventListener('click', () => {
    $('codecText').value = '';
    $('codecFile').value = '';
    state.fileBytes = null;
    state.codec = null;
    setText($('statBytes'), '—');
    setText($('statTiles'), '—');
    setText($('statBits'), '—');
    setText($('codecBadge'), state.t('badgeIdle'));
    $('codecBadge').className = 'pill';
    setText($('codecMsg'), state.t('codecEmpty'));
    const cv = $('codecCanvas');
    cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
  });
  $('codecFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    state.fileBytes = new Uint8Array(await f.arrayBuffer());
    state.codec = null;
    setText($('codecMsg'), f.name + ' · ' + fmtInt(state.fileBytes.length) + ' B');
    renderCodec();
  });
  $('codecText').addEventListener('input', () => {
    if (state.fileBytes) return;
    state.codec = null;
  });

  for (const id of ['camBlur', 'camNoise']) {
    $(id).addEventListener('input', () => {
      setText($(id + 'Val'), $(id).value);
    });
  }
  $('btnCamera').addEventListener('click', runCamera);

  $('btnBench').addEventListener('click', runBenchmarks);
  $('btnVariants').addEventListener('click', runVariants);
}

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
function boot() {
  buildBenchControls();
  wire();
  state.t = makeT('ru');
  // default camera payload
  const sample =
    'ZVD lab: проверка визуального кодека. The quick brown fox jumps over 13 lazy dogs. ' +
    'Данные должны восстанавливаться бит-в-бит. 0123456789.';
  $('cameraText').value = sample;
  $('codecText').value = 'Привет, мир! Hello world! 5-symbol codec.';
  applyLang('ru');
  renderCodec();
  drawDensityChart();
  initGpuStatus();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
