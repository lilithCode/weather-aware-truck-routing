import { describe, expect, it } from "vitest";
import type { Heatmap } from "../types";
import { BYTES_PER_LEVEL, DETAIL, buildHeatTexture } from "./heatGrid";

function heatmap(cells: number[], values: number[]): Heatmap {
  const blank = [cells.map(() => 0)];
  return {
    south: 30,
    west: -100,
    step: 1,
    rows: 3,
    cols: 3,
    corridor_miles: 45,
    cells,
    frames: { risk: [values], wind: blank, rain: blank, snow: blank },
  };
}

describe("buildHeatTexture", () => {
  it("keeps every forecast value exactly at its own grid point", () => {
    const values = [0, 10, 20, 30, 40, 30, 20, 10, 0];
    const { data, width, height } = buildHeatTexture(heatmap([0, 1, 2, 3, 4, 5, 6, 7, 8], values));
    expect([width, height]).toEqual([2 * DETAIL + 1, 2 * DETAIL + 1]);
    values.forEach((value, i) => {
      const x = (i % 3) * DETAIL;
      const y = Math.floor(i / 3) * DETAIL;
      expect(data[(y * width + x) * 4]).toBe((value / 10) * BYTES_PER_LEVEL);
    });
  });

  it("fills cells that have no forecast from their neighbors, not with zero", () => {
    const { data } = buildHeatTexture(heatmap([4], [20]));
    for (let i = 0; i < data.length; i += 4) expect(data[i]).toBe(2 * BYTES_PER_LEVEL);
  });
});
