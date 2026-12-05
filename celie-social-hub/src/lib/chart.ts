/**
 * Chart tokens. The categorical order was validated for CVD separation and 3:1 contrast on the
 * cream surface (dataviz validator) - assign in this order, never cycle; fold extras into "Other".
 */
export const SERIES = ["#A0353F", "#2F6DB0", "#A8770F", "#8A4F9E", "#5F7A1F"] as const;

export const CHART = {
  grid: "#EBE3D2",
  axis: "#75655A",
  text: "#392923",
  surface: "#FFFDF8",
  tick: { fill: "#75655A", fontSize: 11 },
  lineWidth: 2,
  barSize: 18,
} as const;

/** Compact y-axis ticks: 0 / 1,000 / 10K. */
export function compactTick(n: number): string {
  if (Math.abs(n) >= 10_000) return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
  return new Intl.NumberFormat("en-US").format(n);
}
