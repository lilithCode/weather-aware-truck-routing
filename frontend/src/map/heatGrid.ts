import type { Heatmap, LayerKey } from "../types";

/** Order of the layers inside each RGBA pixel. */
export const CHANNELS: LayerKey[] = ["risk", "wind", "rain", "snow"];
/** The server sends ten steps per level. Five times that fills most of a byte. */
const BYTES_PER_STEP = 5;
export const BYTES_PER_LEVEL = 10 * BYTES_PER_STEP;
/** Pixels drawn between two neighboring forecast points. */
export const DETAIL = 6;

export interface HeatTexture {
  data: Uint8Array;
  width: number;
  height: number;
  frames: number;
}

/** Turns the sparse grid into smooth images, one per hour, ready for the graphics card. */
export function buildHeatTexture(heatmap: Heatmap): HeatTexture {
  const { rows, cols } = heatmap;
  const width = (cols - 1) * DETAIL + 1;
  const height = (rows - 1) * DETAIL + 1;
  const frames = heatmap.frames.risk.length;
  const data = new Uint8Array(width * height * 4 * frames);
  const gaps = planGaps(heatmap);
  const across = curve(cols);
  const up = curve(rows);
  const grid = new Float32Array(rows * cols);
  const wide = new Float32Array(rows * width);

  CHANNELS.forEach((layer, channel) => {
    for (let frame = 0; frame < frames; frame++) {
      const values = heatmap.frames[layer][frame]!;
      heatmap.cells.forEach((cell, i) => (grid[cell] = values[i]!));
      for (const { cell, from } of gaps) {
        let sum = 0;
        for (const neighbor of from) sum += grid[neighbor]!;
        grid[cell] = sum / from.length;
      }

      for (let row = 0; row < rows; row++) {
        for (let x = 0; x < width; x++) {
          let value = 0;
          for (let k = x * 4; k < x * 4 + 4; k++) {
            value += grid[row * cols + across.index[k]!]! * across.weight[k]!;
          }
          wide[row * width + x] = value;
        }
      }
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let value = 0;
          for (let k = y * 4; k < y * 4 + 4; k++) {
            value += wide[up.index[k]! * width + x]! * up.weight[k]!;
          }
          const pixel = ((frame * height + y) * width + x) * 4 + channel;
          data[pixel] = Math.min(Math.max(Math.round(value * BYTES_PER_STEP), 0), 255);
        }
      }
    }
  });
  return { data, width, height, frames };
}

/** Cells without a forecast copy their neighbors, working outwards from the corridor. */
function planGaps({ rows, cols, cells }: Heatmap): { cell: number; from: number[] }[] {
  const known = new Set(cells);
  const plan: { cell: number; from: number[] }[] = [];
  while (known.size < rows * cols) {
    const ring: typeof plan = [];
    for (let cell = 0; cell < rows * cols; cell++) {
      if (known.has(cell)) continue;
      const from = neighbors(cell, rows, cols).filter((n) => known.has(n));
      if (from.length) ring.push({ cell, from });
    }
    if (!ring.length) break;
    ring.forEach(({ cell }) => known.add(cell));
    plan.push(...ring);
  }
  return plan;
}

function neighbors(cell: number, rows: number, cols: number): number[] {
  const row = Math.floor(cell / cols);
  const col = cell % cols;
  const found: number[] = [];
  for (let r = Math.max(row - 1, 0); r <= Math.min(row + 1, rows - 1); r++) {
    for (let c = Math.max(col - 1, 0); c <= Math.min(col + 1, cols - 1); c++) {
      if (r !== row || c !== col) found.push(r * cols + c);
    }
  }
  return found;
}

/** Catmull-Rom weights. The curve passes exactly through every forecast value. */
function curve(size: number): { index: Uint16Array; weight: Float32Array } {
  const count = (size - 1) * DETAIL + 1;
  const index = new Uint16Array(count * 4);
  const weight = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const base = Math.floor(i / DETAIL);
    const t = (i % DETAIL) / DETAIL;
    const weights = [
      ((2 - t) * t - 1) * t * 0.5,
      ((3 * t - 5) * t * t + 2) * 0.5,
      ((4 - 3 * t) * t + 1) * t * 0.5,
      (t - 1) * t * t * 0.5,
    ];
    weights.forEach((w, k) => {
      index[i * 4 + k] = Math.min(Math.max(base + k - 1, 0), size - 1);
      weight[i * 4 + k] = w;
    });
  }
  return { index, weight };
}
