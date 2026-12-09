import { describe, expect, it } from "vitest";
import { pricePlot } from "./priceBars";

const inside = (prices: number[]) => {
  const { bars } = pricePlot(prices);
  for (const b of bars) {
    expect(b.height).toBeGreaterThan(0);
    expect(b.bottom).toBeGreaterThanOrEqual(0);
    expect(b.bottom + b.height).toBeLessThanOrEqual(100.0001);
  }
  return bars;
};

describe("pricePlot: all positive (the classic look, unchanged)", () => {
  it("zero line at the bottom, tallest bar fills the plot, minimum stub kept", () => {
    const plot = pricePlot([1, 0.5, 0]);
    expect(plot.hasNegative).toBe(false);
    expect(plot.zeroAt).toBe(0);
    expect(plot.bars[0]).toEqual({ height: 100, bottom: 0, negative: false });
    expect(plot.bars[1]!.height).toBeCloseTo(6 + 0.5 * 94);
    expect(plot.bars[2]!.height).toBe(6);
  });

  it("all zero prices still get visible stubs", () => {
    expect(pricePlot([0, 0]).bars.every((b) => b.height === 6 && b.bottom === 0)).toBe(true);
  });

  it("no bars, no crash", () => {
    expect(pricePlot([])).toEqual({ bars: [], zeroAt: 0, hasNegative: false });
  });
});

describe("pricePlot: mixed positive and negative", () => {
  it("negative bars hang below the zero line, positive stand on it, one shared scale", () => {
    const plot = pricePlot([1, -1, 0.5]);
    expect(plot.hasNegative).toBe(true);
    const [up, down, half] = plot.bars;
    expect(up!.bottom).toBeCloseTo(plot.zeroAt);
    expect(up!.bottom + up!.height).toBeCloseTo(100);
    expect(down!.negative).toBe(true);
    expect(down!.bottom + down!.height).toBeCloseTo(plot.zeroAt);
    expect(down!.bottom).toBeCloseTo(0);
    // Half the price, half the height above the line (same scale both ways).
    expect(half!.height).toBeCloseTo(up!.height / 2);
    inside([1, -1, 0.5]);
  });

  it("a barely negative hour is still a visible bar below the line", () => {
    const plot = pricePlot([2, -0.01, 1.5]);
    const down = plot.bars[1]!;
    expect(down.height).toBeGreaterThanOrEqual(6);
    expect(down.bottom + down.height).toBeCloseTo(plot.zeroAt);
    expect(plot.zeroAt).toBeGreaterThan(6);
    inside([2, -0.01, 1.5]);
  });

  it("a barely positive hour next to deep negatives stays inside the plot", () => {
    const plot = pricePlot([-1, 0.01]);
    const up = plot.bars[1]!;
    expect(up.height).toBeGreaterThan(0);
    expect(up.bottom + up.height).toBeLessThanOrEqual(100.0001);
    inside([-1, 0.01]);
  });

  it("a zero price is a tick on the zero line", () => {
    const plot = pricePlot([1, 0, -1]);
    const tick = plot.bars[1]!;
    expect(tick.height).toBeGreaterThan(0);
    expect(tick.bottom).toBeLessThan(plot.zeroAt);
    expect(tick.bottom + tick.height).toBeGreaterThan(plot.zeroAt);
  });
});

describe("pricePlot: all negative", () => {
  it("zero line at the top, deepest bar fills the plot, shallow ones hang from the line", () => {
    const plot = pricePlot([-0.2, -1, -0.05]);
    expect(plot.hasNegative).toBe(true);
    expect(plot.zeroAt).toBeCloseTo(100);
    const [mid, deep, shallow] = plot.bars;
    expect(deep!.bottom).toBeCloseTo(0);
    expect(deep!.height).toBeCloseTo(100);
    for (const b of [mid!, shallow!]) {
      expect(b.negative).toBe(true);
      expect(b.bottom + b.height).toBeCloseTo(100);
      expect(b.height).toBeGreaterThanOrEqual(6);
    }
    expect(mid!.height).toBeGreaterThan(shallow!.height);
    inside([-0.2, -1, -0.05]);
  });

  it("all negative plus a zero price: the tick stays inside the plot", () => {
    inside([-1, 0, -0.5]);
  });
});
