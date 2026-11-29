// ZVD Lab — WebGPU tile classifier (browser only).
//
// One invocation classifies exactly one 8x8 tile: it computes the SSD against
// each of the 5 templates and their inverses and writes the argmin class.
// Workgroup size 64, one workgroup per 64 tiles.
//
// This module is imported only from the browser UI and selftest page. If
// navigator.gpu is missing (or no adapter is available) classifyTilesGPU
// resolves to null; callers must fall back to the CPU classifier.

import { PATTERNS_F32, TILE_PX } from './tiles.js';

const WGSL = /* wgsl */ `
struct Params {
  n: u32,
};

@group(0) @binding(0) var<storage, read> pixels: array<f32>;
@group(0) @binding(1) var<storage, read> templates: array<f32>;
@group(0) @binding(2) var<storage, read_write> out_class: array<u32>;
@group(0) @binding(3) var<uniform> params: Params;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let t: u32 = gid.x;
  if (t >= params.n) {
    return;
  }
  let base: u32 = t * 64u;
  var best: u32 = 0u;
  var best_dist: f32 = 1.0e30;
  for (var c: u32 = 0u; c < 5u; c = c + 1u) {
    let tbase: u32 = c * 64u;
    var d_pat: f32 = 0.0;
    var d_inv: f32 = 0.0;
    for (var p: u32 = 0u; p < 64u; p = p + 1u) {
      let v: f32 = pixels[base + p];
      let tp: f32 = templates[tbase + p];
      let e1: f32 = v - tp;
      let e2: f32 = v - (1.0 - tp);
      d_pat = d_pat + e1 * e1;
      d_inv = d_inv + e2 * e2;
    }
    let d: f32 = min(d_pat, d_inv);
    if (d < best_dist) {
      best_dist = d;
      best = c;
    }
  }
  out_class[t] = best;
}
`;

let devicePromise = null;
let pipelinePromise = null;
let lastError = null;

export function gpuSupported() {
  return typeof navigator !== 'undefined' && !!navigator.gpu;
}

export function gpuLastError() {
  return lastError;
}

async function getDevice() {
  if (devicePromise) return devicePromise;
  devicePromise = (async () => {
    if (!gpuSupported()) {
      lastError = 'navigator.gpu unavailable';
      return null;
    }
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) {
        lastError = 'no WebGPU adapter';
        return null;
      }
      return await adapter.requestDevice();
    } catch (e) {
      lastError = String(e && e.message ? e.message : e);
      return null;
    }
  })();
  return devicePromise;
}

async function getPipeline(device) {
  if (pipelinePromise) return pipelinePromise;
  pipelinePromise = (async () => {
    const module = device.createShaderModule({ code: WGSL });
    return device.createComputePipeline({
      layout: 'auto',
      compute: { module, entryPoint: 'main' },
    });
  })();
  return pipelinePromise;
}

// pixels: Float32Array length n*64, each value in [0,1].
// Returns Uint8Array length n, or null when WebGPU is unavailable.
export async function classifyTilesGPU(pixels, n) {
  if (!n) return new Uint8Array(0);
  if (pixels.length !== n * TILE_PX) {
    throw new Error(`pixels length ${pixels.length} != n*64 (${n * TILE_PX})`);
  }
  const device = await getDevice();
  if (!device) return null;
  const pipeline = await getPipeline(device);

  const usage = GPUBufferUsage;
  const pixelsBuf = device.createBuffer({
    size: pixels.byteLength,
    usage: usage.STORAGE | usage.COPY_DST,
  });
  device.queue.writeBuffer(pixelsBuf, 0, pixels);

  const tplBuf = device.createBuffer({
    size: PATTERNS_F32.byteLength,
    usage: usage.STORAGE | usage.COPY_DST,
  });
  device.queue.writeBuffer(tplBuf, 0, PATTERNS_F32);

  const outBuf = device.createBuffer({
    size: n * 4,
    usage: usage.STORAGE | usage.COPY_SRC,
  });
  const paramsBuf = device.createBuffer({
    size: 16,
    usage: usage.UNIFORM | usage.COPY_DST,
  });
  device.queue.writeBuffer(paramsBuf, 0, new Uint32Array([n, 0, 0, 0]));

  const bind = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: pixelsBuf } },
      { binding: 1, resource: { buffer: tplBuf } },
      { binding: 2, resource: { buffer: outBuf } },
      { binding: 3, resource: { buffer: paramsBuf } },
    ],
  });

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bind);
  pass.dispatchWorkgroups(Math.ceil(n / 64));
  pass.end();

  const readBuf = device.createBuffer({
    size: n * 4,
    usage: usage.COPY_DST | usage.MAP_READ,
  });
  encoder.copyBufferToBuffer(outBuf, 0, readBuf, 0, n * 4);
  device.queue.submit([encoder.finish()]);

  await readBuf.mapAsync(GPUMapMode.READ);
  const raw = new Uint32Array(readBuf.getMappedRange()).slice();
  readBuf.unmap();

  const result = new Uint8Array(n);
  for (let i = 0; i < n; i++) result[i] = raw[i];

  pixelsBuf.destroy();
  tplBuf.destroy();
  outBuf.destroy();
  paramsBuf.destroy();
  readBuf.destroy();

  return result;
}
