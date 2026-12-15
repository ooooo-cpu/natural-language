const round = n => Number(n.toFixed(4));

// Compute on the full chronological series, before the browser selects a visible range.
export function withIndicators(bars) {
  let fast = bars[0]?.close, slow = fast, signal = 0;
  return bars.map((bar, index) => {
    const window = bars.slice(Math.max(0, index - 19), index + 1);
    function average(period) {
      if (window.length < period) return null;
      return window.slice(-period).reduce((sum, row) => sum + row.close, 0) / period;
    }
    const middle = average(20);
    let boll = null;
    if (middle !== null) {
      const variance = window.reduce((sum, row) => sum + (row.close - middle) ** 2, 0) / 20;
      const width = 2 * Math.sqrt(variance);
      boll = { upper: round(middle + width), middle: round(middle), lower: round(middle - width) };
    }

    fast += (bar.close - fast) * 2 / 13;
    slow += (bar.close - slow) * 2 / 27;
    const dif = fast - slow;
    signal += (dif - signal) * 2 / 10;
    const ma5 = average(5), ma10 = average(10);
    return {
      ...bar, ma5: ma5 === null ? null : round(ma5), ma10: ma10 === null ? null : round(ma10),
      boll, macd: { dif: round(dif), dea: round(signal), histogram: round(2 * (dif - signal)) },
    };
  });
}
