# ZVD Lab — Python variant

A single-module, clean-room reimplementation of the same 5-symbol codec used by
the browser demo, with a numpy codec and a real GPU tile classifier through
`wgpu` (WebGPU). It exists to check that the JavaScript numbers are not an
artefact of one language or one implementation.

No code from the author's repository was copied. The public idea (8×8 tiles,
5 states, base-5 digits) is reimplemented from scratch and measured
independently.

- One file: `zvd_lab.py` (CLI + codec + classifiers).
- No imports of `numfast`, no network, no installs.
- Uses whichever interpreter already has `wgpu`: the acceptance run uses plain
  `python` (3.11.9, numpy 2.4.6, wgpu 0.33.0).

## Run

```bash
cd C:\App\numfast
python develop/zvd_lab/python/zvd_lab.py --quick   # 100 KB + 1 MB, GPU on 20k tiles
python develop/zvd_lab/python/zvd_lab.py           # + 5 MB, GPU on 100k tiles
python develop/zvd_lab/python/zvd_lab.py --json    # one JSON object instead of tables
```

Exit code is `0` only if every assertion passes; `1` on any failure.

## What it checks

| Assertion | Detail |
|---|---|
| Round-trip byte-exact | 100 KB / 1 MB / 5 MB random bytes, seed 42 |
| Digit range | every encoded value in 0..4 |
| Decode rejects > 255 | group `[4,4,4,4]` = 624 is invalid; `255 <-> [2,0,1,0]` |
| FEC3X overhead | exactly 3× |
| FEC3X correction | 1 corrupted tile per triple → 0 byte errors |
| FEC3X limit | 2 corrupted tiles per triple → non-zero byte errors |
| GPU vs CPU | identical classes on clean tiles, max class mismatch 0 |
| Output sanity | pixel buffer and distances finite (no NaN/Inf) |

## Codec

Byte `b` → four base-5 digits `d0=b//125, d1=(b%125)//25, d2=(b%25)//5, d3=b%5`
→ four tiles. `d0*125 + d1*25 + d2*5 + d3 > 255` is rejected on decode.
FEC3X repeats every tile three times and decodes by majority.

## GPU classification

The WGSL shader is copied verbatim from `docs/lib/gpu.js`: one invocation per
tile, `@workgroup_size(64)`, storage buffers `pixels` / `templates` / `out`, and
a uniform `Params { n: u32 }`. It computes the SSD against the 5 templates and
their inverses and writes the argmin class. The Python side runs it through
`wgpu` 0.33 (`request_adapter_sync` → `request_device_sync` → compute pass).

- Shader compilation and buffer allocation happen once, before timing.
- The reported GPU time is a warmed second pass over the same tiles, so it
  measures dispatch + transfer, not driver warm-up.
- If no adapter exists, the tool prints `GPU: not available (CPU fallback)` and
  the CPU SSD classifier is used; the GPU-equality check is then reported as
  skipped and the run still passes.
- The CPU baseline is a vectorised numpy SSD over the same 5 templates and
  inverses (same tie-break: lowest class wins).

## Example (`--quick`, RTX 2060 via Vulkan)

```
size     encode ms  decode ms   enc MB/s   dec MB/s   exact
100 KB        2.14       1.82       45.7       53.6   yes
1 MB         21.82      20.70       45.8       48.3   yes

   tiles    CPU ms    GPU ms   speedup  max class mismatch
   20000     31.21      2.21    14.12x                   0
```

Numbers vary by machine; the assertions do not.
