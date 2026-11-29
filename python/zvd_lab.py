#!/usr/bin/env python3
"""ZVD Lab — Python variant of the 5-symbol visual codec.

Clean-room reimplementation of the public "5-symbol visual codec" idea
(8x8 tiles, 5 states, base-5 digits). No code from the author's repository
was copied; the idea is reimplemented here to measure it independently.

What it does
------------
1. Encode random bytes -> 4 base-5 digits per byte -> 5-class tile stream.
2. Decode back and assert byte-exact round-trip (numpy vectorised).
3. FEC3X: repeat every tile 3x, majority vote. Corrects 1 corrupted tile per
   triple, fails on 2.
4. Render tiles into a float32 pixel buffer (N*64) and classify them with the
   same WGSL compute shader used by docs/lib/gpu.js (one invocation per tile,
   @workgroup_size(64)). Falls back to vectorised CPU SSD when no adapter is
   available.
5. Assert GPU classes == CPU classes on clean tiles, and that no NaN appears.

Run
---
    python develop/zvd_lab/python/zvd_lab.py --quick
    python develop/zvd_lab/python/zvd_lab.py            # full run
    python develop/zvd_lab/python/zvd_lab.py --json     # one JSON object

Exit code is non-zero if any assertion fails. No network, no installs, and
this module never imports numfast.
"""

from __future__ import annotations

import argparse
import json
import sys
import time

import numpy as np

# ---------------------------------------------------------------------------
# Tile patterns (identical construction to docs/lib/tiles.js)
# ---------------------------------------------------------------------------
TILE_SIZE = 8
TILE_PX = TILE_SIZE * TILE_SIZE  # 64
TILE_COUNT = 5

UP_ART = [
    "00011000",
    "00011000",
    "00111100",
    "00111100",
    "01111110",
    "01111110",
    "11111111",
    "11111111",
]


def _art_to_grid(art: list[str]) -> np.ndarray:
    g = np.zeros(TILE_PX, dtype=np.uint8)
    for y, row in enumerate(art):
        if len(row) != TILE_SIZE:
            raise ValueError(f"pattern row {y} has length {len(row)}")
        for x, ch in enumerate(row):
            g[y * TILE_SIZE + x] = 1 if ch == "1" else 0
    return g


def rotate90(grid: np.ndarray) -> np.ndarray:
    """Clockwise 90-degree rotation: dst(y, x) = src(7 - x, y)."""
    return grid.reshape(TILE_SIZE, TILE_SIZE)[::-1, :].T.reshape(TILE_PX).copy()


def build_patterns() -> np.ndarray:
    solid = np.ones(TILE_PX, dtype=np.uint8)
    up = _art_to_grid(UP_ART)
    right = rotate90(up)
    down = rotate90(right)
    left = rotate90(down)
    return np.stack([solid, up, right, down, left])


PATTERNS = build_patterns()                       # (5, 64) uint8
PATTERNS_F32 = PATTERNS.astype(np.float32)        # (5, 64) float32
PATTERNS_INV_F32 = (1.0 - PATTERNS_F32)           # (5, 64) float32

# ---------------------------------------------------------------------------
# Codec: byte <-> 4 base-5 digits, FEC3X
# ---------------------------------------------------------------------------
BASE = 5
DIGITS_PER_BYTE = 4
MAX_BYTE = 255


def encode_bytes(data: np.ndarray | bytes) -> np.ndarray:
    """bytes -> class digits, length 4*n. d0=b//125, d1=(b%125)//25, d2=(b%25)//5, d3=b%5."""
    b = np.asarray(data, dtype=np.uint8)
    if b.ndim != 1:
        b = b.ravel()
    v = b.astype(np.uint16)
    out = np.empty((b.size, DIGITS_PER_BYTE), dtype=np.uint8)
    out[:, 0] = v // 125
    out[:, 1] = (v % 125) // 25
    out[:, 2] = (v % 25) // 5
    out[:, 3] = v % 5
    return out.reshape(-1)


def decode_bytes(classes: np.ndarray, lenient: bool = False) -> np.ndarray:
    """class digits -> bytes. Rejects any 4-digit group whose value exceeds 255."""
    c = np.asarray(classes)
    if c.ndim != 1 or c.size % DIGITS_PER_BYTE != 0:
        raise ValueError(f"class array length {c.size} is not a multiple of 4")
    c = c.reshape(-1, DIGITS_PER_BYTE).astype(np.int32)
    val = c[:, 0] * 125 + c[:, 1] * 25 + c[:, 2] * 5 + c[:, 3]
    if not lenient and np.any(val > MAX_BYTE):
        bad = int(val[val > MAX_BYTE][0])
        raise ValueError(f"invalid byte value from tiles: {bad}")
    return (val & 0xFF).astype(np.uint8) if lenient else val.astype(np.uint8)


def encode_fec3x(classes: np.ndarray) -> np.ndarray:
    """Repeat every tile three times (exactly 3x overhead)."""
    return np.repeat(np.asarray(classes), 3)


def correct_fec3x(fec: np.ndarray) -> np.ndarray:
    """Majority vote per triple: fixes 1 error, not 2."""
    f = np.asarray(fec)
    if f.size % 3 != 0:
        raise ValueError(f"FEC array length {f.size} is not a multiple of 3")
    t = f.reshape(-1, 3)
    a, b, c = t[:, 0], t[:, 1], t[:, 2]
    return np.where(a == b, a, np.where(a == c, a, b)).astype(np.uint8)


def decode_bytes_fec(fec: np.ndarray, lenient: bool = False) -> np.ndarray:
    return decode_bytes(correct_fec3x(fec), lenient=lenient)


# ---------------------------------------------------------------------------
# Rendering: class digits -> float32 pixel buffer (n*64)
# ---------------------------------------------------------------------------
def render_tiles(classes: np.ndarray) -> np.ndarray:
    c = np.asarray(classes, dtype=np.int64)
    if c.size and (c.min() < 0 or c.max() >= TILE_COUNT):
        raise ValueError("class out of range 0..4")
    return PATTERNS_F32[c].reshape(-1)


# ---------------------------------------------------------------------------
# CPU classifier: SSD against 5 templates and their inverses (float32)
# ---------------------------------------------------------------------------
def classify_cpu(pixels: np.ndarray, n: int, chunk: int = 8192) -> np.ndarray:
    if pixels.size != n * TILE_PX:
        raise ValueError(f"pixels length {pixels.size} != n*64 ({n * TILE_PX})")
    out = np.empty(n, dtype=np.uint8)
    if n == 0:
        return out
    px = pixels.reshape(n, TILE_PX)
    for start in range(0, n, chunk):
        block = px[start:start + chunk]
        diff = block[:, None, :] - PATTERNS_F32[None, :, :]
        d_pat = np.einsum("ntp,ntp->nt", diff, diff)
        diff_inv = block[:, None, :] - PATTERNS_INV_F32[None, :, :]
        d_inv = np.einsum("ntp,ntp->nt", diff_inv, diff_inv)
        d = np.minimum(d_pat, d_inv)
        out[start:start + block.shape[0]] = np.argmin(d, axis=1).astype(np.uint8)
    return out


# ---------------------------------------------------------------------------
# GPU classifier: verbatim WGSL from docs/lib/gpu.js, via wgpu 0.33
# ---------------------------------------------------------------------------
WGSL = """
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
"""


def gpu_available() -> tuple[object, object, str]:
    """Return (device, pipeline_factory_state, adapter_name) or (None, None, reason)."""
    try:
        import wgpu  # noqa: F401
    except Exception as exc:  # pragma: no cover - depends on environment
        return None, None, f"wgpu import failed: {exc}"

    import wgpu

    try:
        adapter = wgpu.gpu.request_adapter_sync(power_preference="high-performance")
    except Exception:
        adapter = None
    if adapter is None:
        try:
            adapter = wgpu.gpu.request_adapter_sync()
        except Exception:
            adapter = None
    if adapter is None:
        return None, None, "no wgpu adapter"

    info = adapter.info
    name = str(info.get("device", "unknown adapter"))
    backend = str(info.get("backend_type", ""))
    kind = str(info.get("adapter_type", ""))
    vendor = str(info.get("vendor", ""))
    label = f"{name} [{backend}, {kind}, {vendor}]".replace("[]", "").strip()

    try:
        device = adapter.request_device_sync(required_features=[], required_limits=None)
    except Exception as exc:
        return None, None, f"request_device failed: {exc}"

    return device, None, label


class GpuClassifier:
    """Compute-pipeline wrapper with persistent, growable buffers.

    Shader compilation happens once in __init__. Buffers are allocated once for
    a given tile capacity and then reused, so a warmed classify() measures the
    dispatch + transfer, not driver allocation.
    """

    def __init__(self, device) -> None:
        import wgpu

        self._wgpu = wgpu
        self.device = device
        self.usage = wgpu.BufferUsage
        self.module = device.create_shader_module(code=WGSL)
        self.pipeline = device.create_compute_pipeline(
            layout="auto", compute={"module": self.module, "entry_point": "main"}
        )
        self.layout = self.pipeline.get_bind_group_layout(0)
        self.capacity = 0
        self._bufs = None
        self._bind = None

    def _allocate(self, n: int) -> None:
        usage = self.usage
        device = self.device
        for buf in self._bufs or ():
            try:
                buf.destroy()
            except Exception:
                pass
        buf_pixels = device.create_buffer(size=n * TILE_PX * 4, usage=usage.STORAGE | usage.COPY_DST)
        buf_tpl = device.create_buffer_with_data(
            data=np.ascontiguousarray(PATTERNS_F32.reshape(-1)),
            usage=usage.STORAGE | usage.COPY_DST,
        )
        buf_out = device.create_buffer(size=n * 4, usage=usage.STORAGE | usage.COPY_SRC)
        buf_params = device.create_buffer(size=16, usage=usage.UNIFORM | usage.COPY_DST)
        buf_read = device.create_buffer(size=n * 4, usage=usage.COPY_DST | usage.MAP_READ)
        self._bufs = (buf_pixels, buf_tpl, buf_out, buf_params, buf_read)
        self._bind = device.create_bind_group(
            layout=self.layout,
            entries=[
                {"binding": 0, "resource": {"buffer": buf_pixels}},
                {"binding": 1, "resource": {"buffer": buf_tpl}},
                {"binding": 2, "resource": {"buffer": buf_out}},
                {"binding": 3, "resource": {"buffer": buf_params}},
            ],
        )
        self.capacity = n

    def classify(self, pixels: np.ndarray, n: int) -> np.ndarray:
        """One invocation per tile, 64-wide workgroups. Mirrors docs/lib/gpu.js."""
        if pixels.size != n * TILE_PX:
            raise ValueError(f"pixels length {pixels.size} != n*64 ({n * TILE_PX})")
        if n == 0:
            return np.empty(0, dtype=np.uint8)
        if self.capacity < n:
            self._allocate(n)

        wgpu = self._wgpu
        device = self.device
        buf_pixels, _, buf_out, buf_params, buf_read = self._bufs

        device.queue.write_buffer(buf_pixels, 0, np.ascontiguousarray(pixels, dtype=np.float32))
        device.queue.write_buffer(buf_params, 0, np.array([n, 0, 0, 0], dtype=np.uint32))

        encoder = device.create_command_encoder()
        pass_ = encoder.begin_compute_pass()
        pass_.set_pipeline(self.pipeline)
        pass_.set_bind_group(0, self._bind)
        pass_.dispatch_workgroups((n + 63) // 64)
        pass_.end()
        encoder.copy_buffer_to_buffer(buf_out, 0, buf_read, 0, n * 4)
        device.queue.submit([encoder.finish()])

        buf_read.map_sync(wgpu.MapMode.READ)
        raw = np.frombuffer(buf_read.read_mapped(), dtype=np.uint32).copy()
        buf_read.unmap()
        return raw.astype(np.uint8)

    def close(self) -> None:
        for buf in self._bufs or ():
            try:
                buf.destroy()
            except Exception:
                pass
        self._bufs = None
        self.capacity = 0


# ---------------------------------------------------------------------------
# Benchmark / assertions
# ---------------------------------------------------------------------------
MB = 1024 * 1024
KIB = 1024
SEED = 42


def make_payload(nbytes: int, seed: int = SEED) -> np.ndarray:
    """Deterministic random bytes (fixed seed), independent of global state."""
    rng = np.random.default_rng(seed)
    return rng.integers(0, 256, size=nbytes, dtype=np.uint8)


def fmt_size(nbytes: int) -> str:
    if nbytes >= MB:
        return f"{nbytes // MB} MB"
    return f"{nbytes // KIB} KB"


class Report:
    def __init__(self) -> None:
        self.checks: list[dict] = []

    def check(self, name: str, ok: bool, note: str = "") -> bool:
        self.checks.append({"name": name, "ok": bool(ok), "note": note})
        return bool(ok)

    @property
    def failed(self) -> int:
        return sum(1 for c in self.checks if not c["ok"])

    @property
    def passed(self) -> int:
        return sum(1 for c in self.checks if c["ok"])


def run(quick: bool, as_json: bool) -> int:
    sizes = [100 * KIB, MB] if quick else [100 * KIB, MB, 5 * MB]
    gpu_tiles = 20_000 if quick else 100_000

    device, _, adapter_label = gpu_available()
    gpu_ok = device is not None

    classifier = None
    compile_ms = None
    if gpu_ok:
        t0 = time.perf_counter()
        classifier = GpuClassifier(device)
        compile_ms = (time.perf_counter() - t0) * 1e3

    rep = Report()
    roundtrip_rows = []

    # --- round-trip encode/decode -----------------------------------------
    for size in sizes:
        data = make_payload(size)
        t0 = time.perf_counter()
        digits = encode_bytes(data)
        t_enc = time.perf_counter() - t0

        t0 = time.perf_counter()
        back = decode_bytes(digits)
        t_dec = time.perf_counter() - t0

        exact = bool(back.size == data.size and np.array_equal(back, data))
        enc_mbs = size / MB / t_enc if t_enc > 0 else float("inf")
        dec_mbs = size / MB / t_dec if t_dec > 0 else float("inf")
        roundtrip_rows.append(
            {
                "size": fmt_size(size),
                "bytes": size,
                "encode_ms": round(t_enc * 1e3, 3),
                "decode_ms": round(t_dec * 1e3, 3),
                "encode_mbs": round(enc_mbs, 2),
                "decode_mbs": round(dec_mbs, 2),
                "tiles": int(digits.size),
                "exact": exact,
            }
        )
        rep.check(f"round-trip byte-exact: {fmt_size(size)}", exact, f"{digits.size} tiles")
        rep.check(
            f"digits are integers 0..4: {fmt_size(size)}",
            bool(digits.size == 0 or (digits.min() >= 0 and digits.max() <= 4)),
        )

    # --- decode rejects groups > 255 --------------------------------------
    try:
        decode_bytes(np.array([4, 4, 4, 4], dtype=np.uint8))
        rejected = False
    except ValueError:
        rejected = True
    rep.check("decode rejects 4-digit group > 255 (fff -> 624)", rejected)
    # and 255 itself is valid: 255 -> [2,0,1,0]
    rep.check(
        "byte 255 <-> digits [2,0,1,0]",
        encode_bytes(np.array([255], dtype=np.uint8)).tolist() == [2, 0, 1, 0]
        and int(decode_bytes(np.array([2, 0, 1, 0], dtype=np.uint8))[0]) == 255,
    )

    # --- FEC3X -------------------------------------------------------------
    fec_data = make_payload(2000)
    fec_digits = encode_bytes(fec_data)                 # 8000 digits
    fec = encode_fec3x(fec_digits)                      # 24000 tiles

    rep.check("FEC3X overhead exactly 3x", fec.size == fec_digits.size * 3, f"{fec.size} tiles")

    # 1 corrupted tile per triple -> fully corrected.
    fec1 = fec.copy()
    idx0 = np.arange(0, fec.size, 3)
    fec1[idx0] = (fec1[idx0] + 1 + (np.arange(fec_digits.size) % 4)) % 5
    dec1 = decode_bytes_fec(fec1)
    err1 = int(np.count_nonzero(dec1 != fec_data))
    rep.check("FEC3X corrects 1 corrupted tile per triple", err1 == 0, f"byte errors={err1}")

    # 2 corrupted tiles per triple -> not corrected.
    fec2 = fec.copy()
    idx1 = idx0 + 1
    fec2[idx0] = (fec2[idx0] + 1) % 5
    fec2[idx1] = (fec2[idx1] + 2) % 5
    dec2 = decode_bytes_fec(fec2, lenient=True)
    err2 = int(np.count_nonzero(dec2 != fec_data))
    rep.check(
        "FEC3X fails on 2 corrupted tiles per triple (reported)",
        err2 > 0,
        f"byte errors={err2}/{fec_data.size}",
    )

    # --- classification: render -> GPU vs CPU ------------------------------
    cls_digits = encode_bytes(make_payload(max(gpu_tiles, 1) // 4))
    cls_digits = cls_digits[: gpu_tiles]
    n = int(cls_digits.size)
    pixels = render_tiles(cls_digits)

    rep.check(
        "pixel buffer is finite (no NaN/Inf)",
        bool(np.isfinite(pixels).all()),
        f"{pixels.size} floats",
    )
    rep.check(
        "pixel buffer is float32 of length n*64",
        pixels.dtype == np.float32 and pixels.size == n * TILE_PX,
    )

    t0 = time.perf_counter()
    cpu_classes = classify_cpu(pixels, n)  # warm-up pass (discarded)
    _ = time.perf_counter() - t0
    t0 = time.perf_counter()
    cpu_classes = classify_cpu(pixels, n)
    cpu_ms = (time.perf_counter() - t0) * 1e3

    gpu_ms = float("nan")
    max_mismatch: int | None = None
    gpu_classes = None
    if gpu_ok:
        classifier.classify(pixels, n)  # warm-up pass: allocates buffers + driver state
        t0 = time.perf_counter()
        gpu_classes = classifier.classify(pixels, n)
        gpu_ms = (time.perf_counter() - t0) * 1e3
        max_mismatch = int(np.max(np.abs(gpu_classes.astype(np.int32) - cpu_classes.astype(np.int32))))
        mismatches = int(np.count_nonzero(gpu_classes != cpu_classes))
        rep.check(
            "GPU classes == CPU classes on clean tiles",
            mismatches == 0,
            f"mismatches={mismatches}/{n}, max class mismatch={max_mismatch}",
        )
        rep.check(
            "GPU classes are valid 0..4",
            bool(gpu_classes.size == n and gpu_classes.max() <= 4),
        )
    else:
        rep.check("GPU classes == CPU classes on clean tiles (skipped: CPU fallback)", True, "no adapter")

    # CPU classifier must itself recover the encoded classes exactly.
    rep.check(
        "CPU SSD classes == encoded classes",
        bool(np.array_equal(cpu_classes, cls_digits)),
        f"{int(np.count_nonzero(cpu_classes != cls_digits))} mismatches",
    )

    speedup = (cpu_ms / gpu_ms) if gpu_ok and gpu_ms > 0 else None

    # --- output ------------------------------------------------------------
    wgpu_ver = None
    np_ver = np.__version__
    try:
        import wgpu

        wgpu_ver = getattr(wgpu, "__version__", None)
    except Exception:
        wgpu_ver = None

    result = "PASS" if rep.failed == 0 else "FAIL"

    if as_json:
        payload = {
            "mode": "quick" if quick else "full",
            "python": sys.version.split()[0],
            "numpy": np_ver,
            "wgpu": wgpu_ver,
            "gpu_available": gpu_ok,
            "gpu_adapter": adapter_label,
            "roundtrip": roundtrip_rows,
            "classification": {
                "tiles": n,
                "cpu_ms": round(cpu_ms, 3),
                "gpu_ms": None if not gpu_ok else round(gpu_ms, 3),
                "gpu_compile_ms": None if compile_ms is None else round(compile_ms, 3),
                "speedup": None if speedup is None else round(speedup, 2),
                "max_class_mismatch": max_mismatch,
            },
            "checks": rep.checks,
            "passed": rep.passed,
            "failed": rep.failed,
            "result": result,
        }
        print(json.dumps(payload, indent=2))
        return 0 if rep.failed == 0 else 1

    print("ZVD Lab - Python variant (independent clean-room implementation)")
    print(f"python {sys.version.split()[0]} | numpy {np_ver} | wgpu {wgpu_ver}")
    if gpu_ok:
        print(f"GPU adapter: {adapter_label}")
        print(f"GPU pipeline compile (once, excluded from timings): {compile_ms:.1f} ms")
    else:
        print("GPU: not available (CPU fallback)")
    print()

    hdr = f"{'size':<8}{'encode ms':>10}{'decode ms':>11}{'enc MB/s':>11}{'dec MB/s':>11}   exact"
    print(hdr)
    print("-" * len(hdr))
    for r in roundtrip_rows:
        print(
            f"{r['size']:<8}{r['encode_ms']:>10.2f}{r['decode_ms']:>11.2f}"
            f"{r['encode_mbs']:>11.1f}{r['decode_mbs']:>11.1f}   {'yes' if r['exact'] else 'NO'}"
        )
    print()

    print("classification (SSD vs 5 templates + inverses, clean tiles)")
    print(f"{'tiles':>8}{'CPU ms':>10}{'GPU ms':>10}{'speedup':>10}{'max class mismatch':>20}")
    print("-" * 58)
    print(
        f"{n:>8}{cpu_ms:>10.2f}"
        f"{(f'{gpu_ms:.2f}' if gpu_ok else 'n/a'):>10}"
        f"{(f'{speedup:.2f}x' if speedup is not None else 'n/a'):>10}"
        f"{('0' if max_mismatch == 0 else str(max_mismatch)) if max_mismatch is not None else 'n/a':>20}"
    )
    print()

    for c in rep.checks:
        tag = "PASS" if c["ok"] else "FAIL"
        print(f"[{tag}] {c['name']}" + (f" - {c['note']}" if c["note"] else ""))
    print()
    print(f"RESULT: {result} ({rep.passed}/{len(rep.checks)} checks)")
    return 0 if rep.failed == 0 else 1


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description="ZVD Lab Python variant: base-5 tile codec round-trip + GPU/CPU tile classification."
    )
    ap.add_argument("--quick", action="store_true", help="100 KB + 1 MB round-trip, GPU on 20k tiles")
    ap.add_argument("--json", action="store_true", help="print one JSON object instead of the table")
    args = ap.parse_args(argv)
    return run(quick=args.quick, as_json=args.json)


if __name__ == "__main__":
    raise SystemExit(main())
