export function calculateReplenishment(product, supplier, orders = [], overrides = {}) {
  const demand = Math.max(0, product.demand * (1 + (overrides.demandIncrease || 0) / 100));
  const lead = Math.max(0, product.lead ?? supplier?.lead ?? 0) + (overrides.leadIncrease || 0);
  const safety = Math.max(0, product.safety + (overrides.safetyAdjustment || 0));
  const review = Math.max(0, product.review + (overrides.reviewAdjustment || 0));
  const available = product.stock - product.reserved;
  const incoming = orders.filter(o => o.sku === product.sku && ["approved", "ordered", "partially-received"].includes(o.status))
    .reduce((sum, o) => sum + o.quantity - o.received, 0);
  const reorderPoint = Math.ceil(demand * lead + safety);
  const targetStock = Math.ceil(demand * (lead + review) + safety);
  const inventoryPosition = available + incoming;
  let suggested = Math.max(0, targetStock - inventoryPosition);
  if (suggested > 0) suggested = Math.max(suggested, product.moq || supplier?.moq || 1);
  const multiple = Math.max(1, product.multiple || supplier?.multiple || 1);
  if (suggested > 0) suggested = Math.ceil(suggested / multiple) * multiple;
  const coverage = demand > 0 ? available / demand : null;
  return { available, incoming, reorderPoint, targetStock, inventoryPosition, suggested,
    value: suggested * product.cost, coverage, demand, lead, safety, review,
    reorder: inventoryPosition <= reorderPoint,
    explanation: `(${demand.toFixed(2)} daily demand × ${lead} lead days) + ${safety} safety stock = ${reorderPoint} reorder point. Target adds ${review} review days. ${available} available + ${incoming} incoming = ${inventoryPosition} inventory position; target gap is ${Math.max(0, targetStock - inventoryPosition)} and order rules round to ${suggested}.` };
}
export function projectInventory(product, orders, horizonDays = 60, delayDays = 0) {
  const events = orders.filter(o => o.sku === product.sku && ["approved", "ordered", "partially-received"].includes(o.status) && o.expectedDate)
    .map(o => ({ day: Math.max(0, Math.ceil((new Date(`${o.expectedDate}T00:00:00`) - new Date(new Date().toISOString().slice(0, 10) + "T00:00:00")) / 86400000)) + delayDays,
      qty: o.quantity - o.received, id: o.id })).sort((a, b) => a.day - b.day);
  let stock = product.stock - product.reserved, shortageDay = stock < 0 ? 0 : null, eventIndex = 0;
  const timeline = [];
  for (let day = 0; day <= horizonDays; day++) {
    while (eventIndex < events.length && events[eventIndex].day <= day) { stock += events[eventIndex++].qty; }
    if (day > 0) stock -= product.demand;
    if (stock < 0 && shortageDay === null) shortageDay = day;
    timeline.push({ day, date: new Date(Date.now() + day * 86400000).toISOString().slice(0, 10), stock: Math.round(stock * 100) / 100 });
  }
  return { timeline, shortageDay, coverageDays: product.demand > 0 ? Math.max(0, (product.stock - product.reserved) / product.demand) : null,
    deliveries: events, estimated: true };
}
