// ZVD Lab — 5 canonical 8x8 binary tile patterns.
//
// Pixel value 1 = ink (black), 0 = paper (white).
// Class 0 = solid black.
// Class 1 = triangle up, 2 = right, 3 = down, 4 = left (clockwise chain).
//
// Every pattern is symmetric about its horizontal and vertical midlines, so
// each has exactly four distinct rotations (no rotational symmetry of order 3).
// The four triangles are rotations of one another by construction: the chain
// 1 -> 2 -> 3 -> 4 -> 1 is produced by rotate90(). Class 0 is solid and is
// rotationally invariant by design (it is the "background" symbol).
//
// ASCII art ('#' = ink, '.' = paper):
//
//   class 0 solid   class 1 up   class 2 right   class 3 down   class 4 left
//   ########        ...##...     ##......        ########       ......##
//   ########        ...##...     ####....        ########       ....####
//   ########        ..####..     ######..        .######.       ..######
//   ########        ..####..     ########        .######.       ########
//   ########        .######.     ########        ..####..       ########
//   ########        .######.     ######..        ..####..       ..######
//   ########        ########     ####....        ...##...       ....####
//   ########        ########     ##......        ...##...       ......##
//
// The authoritative art is generated from UP_ART + rotate90(); use
// patternArt(PATTERNS[c]) to print any pattern.

export const TILE_SIZE = 8;
export const TILE_PX = TILE_SIZE * TILE_SIZE; // 64 pixels per tile
export const TILE_COUNT = 5;

// Base triangle pointing up, 40/64 pixels black (area-balanced).
const UP_ART = [
  '00011000',
  '00011000',
  '00111100',
  '00111100',
  '01111110',
  '01111110',
  '11111111',
  '11111111',
];

function artToGrid(art) {
  const g = new Uint8Array(TILE_PX);
  for (let y = 0; y < TILE_SIZE; y++) {
    const row = art[y];
    if (row.length !== TILE_SIZE) {
      throw new Error(`pattern row ${y} has length ${row.length}, expected ${TILE_SIZE}`);
    }
    for (let x = 0; x < TILE_SIZE; x++) g[y * TILE_SIZE + x] = row[x] === '1' ? 1 : 0;
  }
  return g;
}

// Clockwise 90-degree rotation: dst(y, x) = src(7 - x, y).
export function rotate90(grid) {
  const out = new Uint8Array(TILE_PX);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      out[y * TILE_SIZE + x] = grid[(TILE_SIZE - 1 - x) * TILE_SIZE + y];
    }
  }
  return out;
}

export function patternArt(grid) {
  const rows = [];
  for (let y = 0; y < TILE_SIZE; y++) {
    let s = '';
    for (let x = 0; x < TILE_SIZE; x++) s += grid[y * TILE_SIZE + x] ? '#' : '.';
    rows.push(s);
  }
  return rows.join('\n');
}

const solid = new Uint8Array(TILE_PX).fill(1);
const up = artToGrid(UP_ART);
const right = rotate90(up);
const down = rotate90(right);
const left = rotate90(down);

export const PATTERNS = [solid, up, right, down, left];

// Flat float32 copy (class-major, 5 * 64) for the WebGPU classifier.
export const PATTERNS_F32 = (() => {
  const f = new Float32Array(TILE_COUNT * TILE_PX);
  for (let c = 0; c < TILE_COUNT; c++) {
    for (let p = 0; p < TILE_PX; p++) f[c * TILE_PX + p] = PATTERNS[c][p];
  }
  return f;
})();

export const PATTERN_NAMES = ['solid', 'up', 'right', 'down', 'left'];
