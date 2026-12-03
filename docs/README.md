# ZVD Lab — visual codec and geodesic router (research demos)

Two self-contained browser demos: an audit of the claim that an 8×8 / 5-state
visual codec is **2.65× denser than QR**, and a reconstruction of the 120-sector
geodesic router V32.4. No build step, no npm, no CDN. The public shell loads
GoatCounter analytics; the demos themselves do not need it. ES2022 modules only.

## Run

```bash
cd develop/zvd_lab/docs

# headless self-check (Node, no browser)
node tools/headless-check.mjs     # 33 checks, exit 0 = all pass
node tools/node-test.mjs          # 15 edge-case checks

# browser demo (static server required because ES modules do not load from file://)
python -m http.server 8000 --directory .
# then open http://localhost:8000/          (tabbed shell)
#           http://localhost:8000/codec.html  (codec demo)
#           http://localhost:8000/router.html (router demo)
#           http://localhost:8000/test/selftest.html  (WebGPU vs CPU)
```

The Python variant of the same codec lives one level up and is run from the repo
root (uses plain `python` with numpy + wgpu, no installs, no numfast import):

```bash
cd C:\App\numfast
python develop/zvd_lab/python/zvd_lab.py --quick   # 100 KB + 1 MB, GPU on 20k tiles
python develop/zvd_lab/python/zvd_lab.py           # + 5 MB, GPU on 100k tiles
python develop/zvd_lab/python/zvd_lab.py --json    # one JSON object
```

On Windows the Python launcher is `C:\Users\Mikech\AppData\Local\Programs\Python\Python314\python.exe`;
any static server works because everything is local.

## Files

| File | Purpose |
|---|---|
| `index.html` | Tabbed shell: codec + router |
| `codec.html` | 5-symbol codec UI (RU default, EN toggle), canvas charts |
| `router.html` | 120-sector geodesic router reconstruction, six tabs |
| `lib/tiles.js` | 5 canonical 8×8 patterns + `rotate90`, `patternArt` |
| `lib/codec.js` | base-5 encode/decode, FEC3X, density math |
| `lib/bench.js` | generators, hashing, CPU classifiers, benchmark, variants V0..V4 |
| `lib/gpu.js` | WebGPU compute tile classifier (browser only) |
| `lib/i18n.js` | RU/EN strings |
| `lib/ui.js` | DOM wiring, camera lab, charts |
| `test/selftest.html` | GPU vs CPU classification self-test |
| `tools/headless-check.mjs` | required Node test suite |
| `tools/node-test.mjs` | extra edge-case tests |

## Codec

Byte `b` → 4 base-5 digits `d0=⌊b/125⌋, d1=⌊(b%125)/25⌋, d2=⌊(b%25)/5⌋, d3=b%5`
→ 4 tiles. Decode is the inverse and rejects groups > 255.
**FEC3X** repeats each tile 3× and decodes by majority (fixes 1 of 3, not 2).

## Density (computed, never hardcoded)

| Scheme | bits/px |
|---|---|
| raw base-5 (4 tiles/byte) | 0.03125 |
| binary 8×8 cell | 0.015625 |
| FEC3X | 0.0104167 |
| 5-ary full entropy (info) | 0.0362801 |
| QR v40 @ 8×8 px/module | 0.0117822 |

Ratios: raw/binary = **2.00×**; raw/QR = **2.652×** (rounds to the claimed 2.65×);
FEC3X/QR = **0.884×** — with error correction the codec **loses** to QR.

## Variants (AAE discipline)

`V0` baseline, `V1` FEC3X, `V2` 16×16, `V3` base-625 packing, `V4` 7-symbol wildcard.
Each has a written prediction and a KEEP/DISCARD verdict. See
[`../AAE_LOG.md`](../AAE_LOG.md) and [`../results.tsv`](../results.tsv).

## Honest limits

- PDF/PNG payloads in Node are "PNG-like/PDF-like" byte streams (padding / tiling
  of a minimal header), not format round-trips.
- Camera-lab perspective is a simple shear; errors are measured on an axis-aligned grid.
- Camera classification uses normalised (Pearson) SSD; GPU self-test uses plain SSD.
- FEC3X is intentionally weak. A real channel needs stronger coding, which lowers density further.
- This is a research demo, not a product and not a NumFast extension.

## GPU

`lib/gpu.js` classifies tiles with a WebGPU compute shader (`@workgroup_size(64)`,
one invocation per tile, SSD against 5 templates and inverses). If `navigator.gpu`
is unavailable it returns `null`; the UI then shows "WebGPU unavailable" and uses CPU.
