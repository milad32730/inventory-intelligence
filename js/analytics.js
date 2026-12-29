import { calculateReplenishment, projectInventory } from "./replenishment.js";
export function analytics(state, filters = {}) {
  const products = state.products.filter(p => (!filters.category || p.category === filters.category) &&
    (!filters.supplier || p.supplier === filters.supplier) && (!filters.sku || p.sku === filters.sku) &&
    (!filters.status || filters.status === "all" || (filters.status === "archived" ? p.status === "archived" :
      filters.status === "out" ? p.stock === 0 : filters.status === "risk" ? calculateReplenishment(p, state.suppliers.find(s => s.id === p.supplier), state.orders).reorder : p.status === "active")));
  const categories = {};
  products.forEach(p => { categories[p.category] = (categories[p.category] || 0) + p.stock * p.cost; });
  const health = { healthy: 0, risk: 0, out: 0 };
  products.forEach(p => { if (!p.stock) health.out++; else if (calculateReplenishment(p, state.suppliers.find(s => s.id === p.supplier), state.orders).reorder) health.risk++; else health.healthy++; });
  const movements = state.transactions.filter(t => {
    const time = new Date(t.timestamp).getTime();
    return (!filters.from || time >= new Date(filters.from).getTime()) && (!filters.to || time <= new Date(`${filters.to}T23:59:59`).getTime()) &&
      (!filters.sku || t.sku === filters.sku);
  });
  const orderStatus = {};
  state.orders.forEach(o => { orderStatus[o.status] = (orderStatus[o.status] || 0) + 1; });
  const exposure = products.filter(p => p.status === "active").map(p => {
    const calc = calculateReplenishment(p, state.suppliers.find(s => s.id === p.supplier), state.orders);
    return { product: p, calc, projection: projectInventory(p, state.orders) };
  }).filter(x => x.calc.reorder || x.projection.shortageDay !== null);
  return { products, categories, health, movements, orderStatus, exposure };
}
