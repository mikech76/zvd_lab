# ZVD Lab

Independent browser research demo that audits the «5-symbol visual codec» claim
(8×8 tiles, 5 states, «2.65× denser than QR») and reconstructs the 120-sector
geodesic router V32.4. No npm, no build, no CDN. The public shell loads
GoatCounter analytics; the demos themselves do not need it.

## Layout

```
develop/zvd_lab/
  README.md            ← this file
  AAE_LOG.md           ← hypothesis → prediction → measurement → keep/discard log (RU)
  results.tsv          ← measured variant table (V0..V4)
  GATE.md              ← result-confirmation checklist with measured numbers
  docs/
    index.html         ← tabbed shell: codec + router
    codec.html         ← 5-symbol codec audit (RU default, EN toggle)
    router.html        ← ZVD-120D geodesic router reconstruction
    lib/               ← tiles, codec, bench, gpu, i18n, ui
    test/selftest.html ← GPU vs CPU classifier self-test
    tools/             ← headless-check.mjs, node-test.mjs
    package.json       ← {"type":"module"} so Node imports the .js modules as ESM
  python/
    zvd_lab.py         ← clean-room Python/numpy codec + wgpu classifier (CLI)
    README.md          ← how to run the Python variant
```

## Quick start

```bash
cd docs
node tools/headless-check.mjs
node tools/node-test.mjs

# Python variant (clean-room reimplementation, GPU via wgpu)
cd ../..
python develop/zvd_lab/python/zvd_lab.py --quick
python develop/zvd_lab/python/zvd_lab.py            # full run

# browser demo
cd develop/zvd_lab/docs
python -m http.server 8000 --directory .
```

Open `http://localhost:8000/` and `http://localhost:8000/test/selftest.html`.

## What it shows

1. **Verdict** — exact numbers: raw 0.03125, FEC3X 0.010417, QR@8px 0.011782;
   2.65× is true only against QR v40 printed at 8×8 px/module; with FEC3X it is 0.884×.
   334 bytes cannot store a file (2^2672 vs 2^8388608 states for 1 MB).
2. **Live codec** — paste/upload, encode preview, decode, bit-exact badge.
3. **Camera lab** — blur 0..3 × noise 0..30%, error rate per setting.
4. **Benchmarks** — 100 KB..5 MB, random/text/PDF-like/PNG-like, table + charts.
5. **Variants (AAE)** — V0..V4 table, bits/px chart, KEEP/DISCARD verdicts.
   Predictions are pre-registered: a variant that misses its pre-registered
   threshold is recorded as DISCARD even if it shows a smaller real gain, to
   avoid post-hoc goalpost moving (stricter than plain metric-based keep/discard).
   V3 stays DISCARD by pre-registration: real gain +14.3% vs V0, pre-registered
   +25% missed — not because the variant is useless.
6. **Method & limits**, plus links.

## Result summary (measured, Node)

- Digital round-trip: bit-exact for 100 KB / 1 MB / 5 MB; 5 MB encode ≈ 43 ms.
- Encode ≈ 101–116 MB/s, decode ≈ 93–106 MB/s (warmed, random payloads).
- Variants: `V0 KEEP`, `V1 KEEP`, `V2 KEEP`, `V3 DISCARD`, `V4 DISCARD`.
  Predictions are pre-registered, so a variant that misses its pre-registered
  threshold is DISCARD even with a smaller real gain (avoids post-hoc goalpost
  moving). V3: real gain +14.3% vs V0, pre-registered +25% missed, DISCARD by
  pre-registration — not because the variant is useless.
- No existing NumFast files were modified; only `develop/zvd_lab/**` was created.
