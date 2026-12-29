import { calculateReplenishment, projectInventory } from "./replenishment.js";
export { calculateReplenishment, projectInventory };
export function demandAnalysis(state, sku, windowDays = 30) {
  const records = state.demandHistory.filter(d => (!sku || d.sku === sku) && Date.now() - new Date(d.date).getTime() <= windowDays * 86400000);
  const total = records.reduce((sum, d) => sum + d.quantity, 0);
  const daily = total / Math.max(1, windowDays);
  const periods = [7, 30, 90].map(days => {
    const amount = state.demandHistory.filter(d => (!sku || d.sku === sku) && Date.now() - new Date(d.date).getTime() <= days * 86400000).reduce((sum, d) => sum + d.quantity, 0);
    return { days, quantity: amount, dailyAverage: amount / days };
  });
  const series = records.map(d => d.quantity);
  const mean = series.length ? series.reduce((a, b) => a + b, 0) / series.length : 0;
  const variability = series.length && mean ? Math.sqrt(series.reduce((a, b) => a + (b - mean) ** 2, 0) / series.length) / mean : null;
  return { total, dailyAverage: daily, records: records.length, periods, variability,
    note: "Recorded customer-demand issue transactions only. General stock issues are excluded unless explicitly marked as customer demand." };
}
