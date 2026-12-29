import { processTransaction, uid } from "./data.js";
export function createOrder(state, input) {
  const p = state.products.find(x => x.sku === input.sku);
  if (!p || p.status !== "active") throw new Error("Choose an active product.");
  if (input.supplier !== p.supplier) throw new Error("Purchase order supplier must match the product's primary supplier.");
  const quantity = Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error("Order quantity must be a positive whole number.");
  const id = input.id || `PO-${Date.now().toString(36).toUpperCase()}`;
  if (state.orders.some(o => o.id.toLowerCase() === id.toLowerCase())) throw new Error("Purchase order number already exists.");
  const order = { id, supplier: p.supplier, sku: p.sku, quantity, received: 0, cost: Number(input.cost ?? p.cost),
    orderDate: input.orderDate || new Date().toISOString().slice(0, 10), expectedDate: input.expectedDate || "",
    actualDate: "", status: "draft", reference: input.reference || "", notes: input.notes || "" };
  state.orders.unshift(order);
  return order;
}
export function transitionOrder(state, id, action) {
  const o = state.orders.find(x => x.id === id);
  if (!o) throw new Error("Purchase order not found.");
  const allowed = { approve: ["draft", "approved"], order: ["approved", "ordered"], cancel: ["draft", "approved", "ordered", "partially-received"] };
  if (action === "receive") throw new Error("Use receiveOrder with a receipt quantity.");
  if (!allowed[action] || o.status !== allowed[action][0]) throw new Error(`Cannot ${action} a ${o.status} order.`);
  o.status = allowed[action][1];
  return o;
}
export function receiveOrder(state, id, quantity) {
  const o = state.orders.find(x => x.id === id);
  if (!o || !["ordered", "partially-received"].includes(o.status)) throw new Error("Only ordered purchase orders can be received.");
  const qty = Number(quantity), outstanding = o.quantity - o.received;
  if (!Number.isInteger(qty) || qty < 1 || qty > outstanding) throw new Error(`Receipt must be between 1 and ${outstanding}.`);
  processTransaction(state, { id: uid("TX"), sku: o.sku, type: "po-receipt", quantity: qty,
    reason: "Purchase order receipt", reference: o.id });
  o.received += qty;
  o.status = o.received === o.quantity ? "received" : "partially-received";
  if (o.status === "received") o.actualDate = new Date().toISOString().slice(0, 10);
  return o;
}
