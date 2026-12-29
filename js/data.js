export const STORAGE_KEY = "miladnova-inventory-v3";
export const V2_KEY = "miladnova-inventory-v2";
export const SCHEMA_VERSION = 3;
export const UNITS = ["each", "box", "case", "kg", "g", "L", "m", "roll", "pack"];
export const uid = (prefix = "TX") => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export const demoState = () => ({
  schemaVersion: SCHEMA_VERSION,
  settings: { currency: "EUR", locale: "en-IE" },
  suppliers: [
    { id: "S1", name: "North Supply", contact: "Demo Contact", email: "north@example.com", phone: "+353 1 555 0101", country: "Ireland", lead: 5, moq: 1, multiple: 1, status: "active" },
    { id: "S2", name: "Paper House", contact: "Demo Contact", email: "paper@example.com", phone: "+353 1 555 0102", country: "Ireland", lead: 4, moq: 1, multiple: 1, status: "active" },
    { id: "S3", name: "MetalWorks", contact: "Demo Contact", email: "metal@example.com", phone: "+353 1 555 0103", country: "Ireland", lead: 8, moq: 1, multiple: 1, status: "active" },
    { id: "S4", name: "PackRight", contact: "Demo Contact", email: "pack@example.com", phone: "+353 1 555 0104", country: "Ireland", lead: 6, moq: 1, multiple: 1, status: "active" }
  ],
  products: [
    { sku: "RET-001", name: "Reusable Water Bottle", description: "Insulated stainless-steel bottle", category: "Retail", unit: "each", supplier: "S1", cost: 8.5, price: 19.99, stock: 35, reserved: 0, safety: 20, demand: 8, lead: 5, review: 7, moq: 1, multiple: 1, status: "active" },
    { sku: "RET-002", name: "Notebook A5", description: "Recycled paper notebook", category: "Retail", unit: "each", supplier: "S2", cost: 2.2, price: 5.99, stock: 140, reserved: 0, safety: 25, demand: 5, lead: 4, review: 7, moq: 1, multiple: 1, status: "active" },
    { sku: "MFG-001", name: "Steel Bracket", description: "Standard mounting bracket", category: "Manufacturing", unit: "each", supplier: "S3", cost: 4.75, price: 9.5, stock: 18, reserved: 0, safety: 12, demand: 3, lead: 8, review: 7, moq: 1, multiple: 1, status: "active" },
    { sku: "MFG-002", name: "Packaging Carton", description: "Shipping carton, medium", category: "Manufacturing", unit: "each", supplier: "S4", cost: 0.8, price: 1.6, stock: 400, reserved: 0, safety: 60, demand: 18, lead: 6, review: 7, moq: 1, multiple: 1, status: "active" },
    { sku: "WH-001", name: "Safety Gloves Box", description: "Protective work gloves", category: "Warehouse", unit: "box", supplier: "S3", cost: 12, price: 20, stock: 0, reserved: 0, safety: 10, demand: 2, lead: 8, review: 7, moq: 1, multiple: 1, status: "active" },
    { sku: "WH-002", name: "Shipping Labels Roll", description: "Thermal shipping labels", category: "Warehouse", unit: "roll", supplier: "S2", cost: 6.3, price: 12, stock: 90, reserved: 0, safety: 20, demand: 4, lead: 4, review: 7, moq: 1, multiple: 1, status: "active" }
  ],
  transactions: [], reservations: [], orders: [], demandHistory: []
});
const positiveInt = n => Number.isInteger(n) && n >= 0;
const unique = (items, key, caseInsensitive = false) => {
  const values = items.map(x => caseInsensitive ? String(x[key]).toLowerCase() : x[key]);
  return new Set(values).size === values.length;
};
export function validateState(s) {
  if (!s || s.schemaVersion !== SCHEMA_VERSION || !Array.isArray(s.products) || !Array.isArray(s.suppliers) ||
      !Array.isArray(s.transactions) || !Array.isArray(s.reservations) || !Array.isArray(s.orders) ||
      !Array.isArray(s.demandHistory) || !s.settings) throw new Error("Backup data is missing required collections.");
  if (!unique(s.products, "sku", true) || !unique(s.suppliers, "id") || !unique(s.transactions, "id") || !unique(s.orders, "id"))
    throw new Error("Duplicate product, supplier, transaction, or purchase order identifiers.");
  const supplierIds = new Set(s.suppliers.map(x => x.id));
  const productSkus = new Set(s.products.map(x => x.sku));
  for (const p of s.products) {
    if (!p.sku?.trim() || !p.name?.trim() || !supplierIds.has(p.supplier) || !positiveInt(p.stock) ||
        !positiveInt(p.reserved) || p.reserved > p.stock || !UNITS.includes(p.unit) ||
        !["active", "archived"].includes(p.status) ||
        [p.cost, p.price, p.demand, p.safety, p.review, p.lead, p.moq, p.multiple].some(n => !Number.isFinite(n) || n < 0) ||
        !Number.isInteger(p.stock) || !Number.isInteger(p.reserved) || !Number.isInteger(p.safety) ||
        !Number.isInteger(p.review) || !Number.isInteger(p.lead) || !Number.isInteger(p.moq) ||
        !Number.isInteger(p.multiple) || p.multiple < 1) throw new Error(`Invalid product ${p.sku || "(missing SKU)"}.`);
  }
  for (const supplier of s.suppliers) {
    if (!supplier.id || !supplier.name?.trim() || !Number.isInteger(supplier.lead) || supplier.lead < 0 ||
        !Number.isInteger(supplier.moq) || supplier.moq < 0 || !Number.isInteger(supplier.multiple) || supplier.multiple < 1 ||
        !["active", "archived"].includes(supplier.status)) throw new Error(`Invalid supplier ${supplier.id || "(missing ID)"}.`);
  }
  const reservedBySku = new Map();
  for (const r of s.reservations) {
    if (!r.id || !productSkus.has(r.sku) || !positiveInt(r.quantity) || r.quantity < 1)
      throw new Error("Invalid active reservation.");
    reservedBySku.set(r.sku, (reservedBySku.get(r.sku) || 0) + r.quantity);
  }
  if (s.products.some(p => (reservedBySku.get(p.sku) || 0) !== p.reserved))
    throw new Error("Active reservation totals do not match product reserved balances.");
  const statusSet = ["draft", "approved", "ordered", "partially-received", "received", "cancelled"];
  for (const o of s.orders) {
    if (!o.id || !productSkus.has(o.sku) || !supplierIds.has(o.supplier) || !positiveInt(o.quantity) ||
        !positiveInt(o.received) || o.received > o.quantity || !Number.isFinite(o.cost) || o.cost < 0 ||
        !statusSet.includes(o.status))
      throw new Error(`Invalid purchase order ${o.id || "(missing number)"}.`);
    if (o.status === "received" && o.received !== o.quantity)
      throw new Error(`Purchase order ${o.id} has inconsistent receipt status.`);
    if (o.status === "partially-received" && (o.received === 0 || o.received === o.quantity))
      throw new Error(`Purchase order ${o.id} has inconsistent partial receipt quantities.`);
    if (["draft", "approved", "ordered"].includes(o.status) && o.received !== 0)
      throw new Error(`Purchase order ${o.id} has received stock before its lifecycle status allows it.`);
  }
  for (const t of s.transactions) {
    if (!t.id || !productSkus.has(t.sku) || !Number.isFinite(t.quantity) || !t.type ||
        !["receipt", "po-receipt", "issue", "adjustment", "reservation", "release"].includes(t.type) ||
        !Number.isInteger(t.quantity) || !Number.isInteger(t.previousStock) || !Number.isInteger(t.newStock) ||
        !Number.isInteger(t.previousReserved) || !Number.isInteger(t.newReserved) ||
        t.previousStock < 0 || t.newStock < 0 || t.previousReserved < 0 || t.newReserved < 0 ||
        t.previousReserved > t.previousStock || t.newReserved > t.newStock || !t.timestamp)
      throw new Error("Invalid inventory transaction.");
  }
  for (const d of s.demandHistory) {
    if (!productSkus.has(d.sku) || !Number.isFinite(d.quantity) || d.quantity <= 0 || !d.date)
      throw new Error("Invalid demand history record.");
  }
  return true;
}
export function processTransaction(state, input) {
  const p = state.products.find(x => x.sku === input.sku);
  if (!p) throw new Error("Product not found.");
  const quantity = Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0) throw new Error("Quantity must be a positive whole number.");
  const before = p.stock, reservedBefore = p.reserved;
  let stockDelta = 0, reservedDelta = 0;
  if (input.type === "receipt" || input.type === "po-receipt") stockDelta = quantity;
  else if (input.type === "issue") stockDelta = -quantity;
  else if (input.type === "adjustment") {
    const target = Number(input.targetStock);
    if (!Number.isInteger(target) || target < p.reserved || target > 100000000) throw new Error("Adjustment must preserve reservations and nonnegative stock.");
    stockDelta = target - p.stock;
    if (!stockDelta) throw new Error("Adjustment would not change stock.");
  } else if (input.type === "reservation") reservedDelta = quantity;
  else if (input.type === "release") reservedDelta = -quantity;
  else throw new Error("Unsupported transaction type.");
  const after = before + stockDelta, reservedAfter = reservedBefore + reservedDelta;
  if (after < 0 || after > 100000000 || reservedAfter < 0 || reservedAfter > after)
    throw new Error("Transaction would create negative stock or exceed available inventory.");
  const id = input.id || uid();
  if (state.transactions.some(t => t.id === id)) throw new Error("Duplicate transaction ID.");
  if (input.type === "reservation") state.reservations.push({ id: uid("RSV"), sku: p.sku, quantity, reference: input.reference || "", createdAt: new Date().toISOString() });
  if (input.type === "release") {
    let remaining = quantity;
    for (const r of state.reservations.filter(x => x.sku === p.sku)) {
      const released = Math.min(remaining, r.quantity);
      r.quantity -= released; remaining -= released;
      if (!remaining) break;
    }
    if (remaining) throw new Error("Release quantity exceeds recorded reservations.");
    state.reservations = state.reservations.filter(r => r.quantity > 0);
  }
  p.stock = after; p.reserved = reservedAfter;
  const tx = { id, timestamp: new Date().toISOString(), sku: p.sku, type: input.type, quantity: stockDelta || reservedDelta,
    previousStock: before, newStock: after, previousReserved: reservedBefore, newReserved: reservedAfter,
    reason: String(input.reason || "").trim(), reference: String(input.reference || "").trim() };
  state.transactions.unshift(tx);
  if (input.type === "issue" && input.customerDemand) state.demandHistory.unshift({ sku: p.sku, date: tx.timestamp, quantity, source: "recorded-customer-demand", reference: tx.reference });
  return tx;
}
export function updateSupplierLeadTime(state, supplierId, nextLead) {
  const record = state.suppliers.find(x => x.id === supplierId);
  if (!record) throw new Error("Supplier not found.");
  if (!Number.isInteger(nextLead) || nextLead < 0 || nextLead > 3650) throw new Error("Supplier lead time must be a whole number from 0 to 3650.");
  const previousLead = record.lead;
  const inherited = state.products.filter(p => p.supplier === supplierId && p.lead === previousLead);
  inherited.forEach(p => { p.lead = nextLead; });
  record.lead = nextLead;
  return inherited.length;
}
function migrateV2(old) {
  if (!old || !Array.isArray(old.products) || !Array.isArray(old.suppliers)) throw new Error("Unrecognized backup format.");
  const s = demoState();
  s.products = []; s.suppliers = old.suppliers.map(x => ({ id: String(x.id), name: x.name, contact: x.contact || "", email: x.email || "",
    phone: x.phone || "", country: x.country || "", lead: Number(x.lead || 0), moq: 1, multiple: 1, status: "active" }));
  const supplierId = new Map();
  old.suppliers.forEach(x => supplierId.set(String(x.id), String(x.id)));
  for (const x of old.products) {
    const p = { sku: String(x.sku), name: String(x.name), description: "", category: String(x.category || "Uncategorized"),
      unit: "each", supplier: supplierId.get(String(x.supplier)), cost: Number(x.cost || 0), price: Number(x.price || 0),
      stock: Number(x.stock || 0), reserved: Number(x.reserved || 0), safety: Number(x.safety || 0),
      demand: Number(x.demand || 0), lead: Number(x.lead ?? s.suppliers.find(y => y.id === String(x.supplier))?.lead ?? 0),
      review: Number(x.review || 0), moq: 1, multiple: 1, status: x.status === "archived" ? "archived" : "active" };
    s.products.push(p);
  }
  s.reservations = s.products.filter(p => p.reserved > 0).map(p => ({
    id: `V2-RES-${p.sku}`,
    sku: p.sku,
    quantity: p.reserved,
    reference: "Migrated v2 reserved balance; original allocation details unavailable",
    createdAt: new Date().toISOString()
  }));
  s.orders = (old.orders || []).map(o => {
    const qty = Number(o.qty ?? o.quantity), received = o.status === "received" ? qty : Number(o.received || 0);
    return { id: String(o.id), sku: String(o.sku), supplier: String(o.supplier), quantity: qty, received,
      cost: Number(o.cost || 0), orderDate: o.orderDate || new Date().toISOString().slice(0, 10),
      expectedDate: o.expectedDate || "", actualDate: o.actualDate || "", status: o.status === "received" ? "received" :
        o.status === "cancelled" ? "cancelled" : o.status === "draft" ? "draft" : received ? "partially-received" : "ordered",
      reference: o.reference || "", notes: o.notes || "" };
  });
  s.transactions = (old.movements || []).map((m, i) => ({ id: `V2-${i + 1}-${String(m.sku)}`, timestamp: m.timestamp || m.date || new Date().toISOString(),
    sku: String(m.sku), type: m.type === "receive" ? "receipt" : m.type === "issue" ? "issue" : "adjustment",
    quantity: Number(m.qty || 0), previousStock: Number(m.before || 0), newStock: Number(m.after || 0),
    previousReserved: 0, newReserved: 0, reason: m.reason || "Migrated v2 movement",
    reference: m.reference || (old.orders || []).some(o => String(o.id) === String(m.reason)) ? (m.reference || m.reason) : "" }));
  s.demandHistory = [];
  validateState(s);
  return { state: s, warnings: s.reservations.length
    ? ["V2 reserved quantities were preserved as migrated allocations; original reservation references were unavailable."]
    : [] };
}
export function importState(raw) {
  if (raw?.schemaVersion === SCHEMA_VERSION) { validateState(raw); return { state: raw, migrated: false, summary: null }; }
  const { state, warnings } = migrateV2(raw);
  return { state, migrated: true, summary: { products: state.products.length, suppliers: state.suppliers.length, transactions: state.transactions.length, orders: state.orders.length, warnings } };
}
export function loadState(storage = localStorage) {
  const current = storage.getItem(STORAGE_KEY);
  if (current) { const result = importState(JSON.parse(current)); return result; }
  const legacy = storage.getItem(V2_KEY);
  if (legacy) { const result = importState(JSON.parse(legacy)); storage.setItem(STORAGE_KEY, JSON.stringify(result.state)); return result; }
  return { state: demoState(), migrated: false, summary: null, seeded: true };
}
export function saveState(state, storage = localStorage) {
  validateState(state);
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}
