/**
 * Bar geometry for the electricity price charts, in percent of the plot height.
 *
 * Prices can be negative (the grid pays you to use power), and a bar scaled
 * from zero at the bottom made those hours invisible: a negative height is
 * not a height at all. So when any price is below zero the plot gets a zero
 * line part-way up: positive bars stand on it, negative bars hang below it,
 * both scaled by the same factor. A small minimum height is reserved below
 * the line so that a barely-negative hour is still a visible bar, not a
 * sliver. With no negative prices the geometry is the old one exactly:
 * zero at the bottom, the tallest bar filling the plot, every bar at
 * least `minPct` tall.
 */
export interface PriceBar {
  /** Height of the bar, percent of the plot height. */
  height: number;
  /** Distance from the bottom of the plot to the bar's bottom edge, percent. */
  bottom: number;
  negative: boolean;
}

export interface PricePlot {
  bars: PriceBar[];
  /** Distance from the bottom of the plot to the zero line, percent (0 when nothing is negative). */
  zeroAt: number;
  hasNegative: boolean;
}

export function pricePlot(prices: number[], minPct = 6): PricePlot {
  const pos = Math.max(0, ...prices);
  const neg = Math.max(0, ...prices.map((p) => -p));
  if (neg === 0) {
    // The classic look: proportional heights on a minimum stub.
    const bars = prices.map((p) => ({
      height: pos > 0 ? minPct + (p / pos) * (100 - minPct) : minPct,
      bottom: 0,
      negative: false,
    }));
    return { bars, zeroAt: 0, hasNegative: false };
  }
  // One shared scale for both directions; `minPct` of the plot is reserved
  // below the zero line so the shallowest negative bar is still visible.
  const scale = (100 - minPct) / (pos + neg);
  const zeroAt = neg * scale + minPct;
  const bars = prices.map((p): PriceBar => {
    if (p < 0) {
      const height = -p * scale + minPct;
      return { height, bottom: zeroAt - height, negative: true };
    }
    if (p === 0) {
      // A tick centred on the zero line, kept inside the plot.
      const height = minPct / 2;
      return { height, bottom: Math.min(Math.max(zeroAt - height / 2, 0), 100 - height), negative: false };
    }
    // Positive bars stand on the zero line. The tallest reaches the top;
    // a tiny one keeps a small stub unless the negatives leave no room.
    const height = Math.min(Math.max(p * scale, minPct / 2), 100 - zeroAt);
    return { height, bottom: zeroAt, negative: false };
  });
  return { bars, zeroAt, hasNegative: true };
}
