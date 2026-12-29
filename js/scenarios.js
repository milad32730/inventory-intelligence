import { calculateReplenishment, projectInventory } from "./replenishment.js";
export function compareScenario(state, inputs = {}) {
  return state.products.filter(p => p.status === "active").map(product => {
    const supplier = state.suppliers.find(s => s.id === product.supplier);
    const base = calculateReplenishment(product, supplier, state.orders);
    const adjusted = calculateReplenishment(product, supplier, state.orders, inputs);
    const projected = projectInventory(product, state.orders, 90, Number(inputs.deliveryDelay || 0));
    return { product, base, adjusted, shortageDay: projected.shortageDay,
      difference: adjusted.suggested - base.suggested, riskChanged: adjusted.reorder !== base.reorder };
  });
}
