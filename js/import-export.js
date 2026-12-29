import { importState, validateState, processTransaction } from "./data.js";
const csvFields = ["sku", "name", "description", "category", "unit", "supplier", "cost", "price", "stock", "reserved", "safety", "demand", "lead", "review", "moq", "multiple", "status"];
const quote = v => `"${String(v ?? "").replaceAll('"', '""')}"`;
export function exportCSV(state, delimiter = ";") {
  return "\uFEFF" + [csvFields.join(delimiter), ...state.products.map(p => csvFields.map(k => {
    let v = k === "supplier" ? (state.suppliers.find(s => s.id === p.supplier)?.name || p.supplier) : p[k];
    if (typeof v === "number" && delimiter === ";") v = String(v).replace(".", ",");
    return quote(v);
  }).join(delimiter))].join("\r\n");
}
function parseRows(text, delimiter) {
  const rows = []; let row = [], cell = "", quoteOpen = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoteOpen) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoteOpen = false; else cell += c; }
    else if (c === '"') quoteOpen = true;
    else if (c === delimiter) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (quoteOpen) throw new Error("CSV contains an unclosed quoted field.");
  if (cell || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
  return rows;
}
export function parseCSV(text, state) {
  const firstLine = text.replace(/^\uFEFF/, "").split(/\r?\n/)[0];
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows = parseRows(text, delimiter);
  if (!rows.length) throw new Error("CSV is empty.");
  const headers = rows.shift().map(x => x.trim().toLowerCase());
  if (headers.join("|") !== csvFields.join("|")) throw new Error(`Expected columns: ${csvFields.join(", ")}.`);
  const suppliers = [...state.suppliers];
  const products = rows.filter(r => r.some(x => x.trim())).map((r, index) => {
    if (r.length !== headers.length) throw new Error(`Row ${index + 2} has an invalid number of columns.`);
    const raw = Object.fromEntries(headers.map((h, i) => [h, r[i].trim()]));
    let supplier = suppliers.find(s => s.id === raw.supplier || s.name.toLowerCase() === raw.supplier.toLowerCase());
    if (!supplier) throw new Error(`Row ${index + 2}: supplier "${raw.supplier}" was not found.`);
    const number = key => {
      const normalized = raw[key].includes(",") && !raw[key].includes(".") ? raw[key].replace(",", ".") : raw[key];
      if (!/^(?:\d+\.?\d*|\.\d+)$/.test(normalized)) throw new Error(`Row ${index + 2}: invalid ${key}.`);
      return Number(normalized);
    };
    const reserved = number("reserved");
    if (reserved !== 0) throw new Error(`Row ${index + 2}: CSV cannot create active reservations; import a JSON backup or reserve stock in the application.`);
    return { sku: raw.sku, name: raw.name, description: raw.description, category: raw.category, unit: raw.unit, supplier: supplier.id,
      cost: number("cost"), price: number("price"), stock: number("stock"), reserved, safety: number("safety"),
      demand: number("demand"), lead: number("lead"), review: number("review"), moq: number("moq"), multiple: number("multiple"), status: raw.status };
  });
  if (!products.length) throw new Error("CSV contains no product records.");
  if (new Set(products.map(p => p.sku.toLowerCase())).size !== products.length) throw new Error("CSV contains duplicate SKUs.");
  return products;
}
export function previewCSV(state, products, mode) {
  const next = structuredClone(state);
  const replace = mode === "replace";
  if (replace && (state.orders.length || state.transactions.length || state.reservations.length))
    throw new Error("Replace All is unsafe while transactions, reservations, or purchase orders reference products. Use Update or Merge.");
  if (replace) next.products = [];
  let added = 0, updated = 0;
  for (const p of products) {
    const i = next.products.findIndex(x => x.sku.toLowerCase() === p.sku.toLowerCase());
    if (i < 0) {
      const importedStock = p.stock;
      p.stock = 0;
      next.products.push(p);
      if (importedStock) processTransaction(next,{sku:p.sku,type:"receipt",quantity:importedStock,reason:"CSV import opening balance",reference:"CSV import"});
      added++;
    } else if (mode === "update" || mode === "merge") {
      const existing = next.products[i];
      if (mode === "update" && p.stock < existing.reserved) throw new Error(`SKU ${p.sku}: imported stock is below active reservations.`);
      if (mode === "update" && existing.stock !== p.stock)
        processTransaction(next,{sku:existing.sku,type:"adjustment",targetStock:p.stock,quantity:1,reason:"CSV import stock adjustment",reference:"CSV import"});
      next.products[i] = { ...p, sku:existing.sku, stock:existing.stock, reserved:existing.reserved, status:existing.status };
      updated++;
    } else throw new Error(`SKU ${p.sku} already exists. Choose Update, Merge, or Replace All.`);
  }
  if (new Set(next.products.map(p => p.sku.toLowerCase())).size !== next.products.length) throw new Error("Import contains duplicate SKUs.");
  validateState(next);
  return { state: next, added, updated };
}
export function parseBackup(raw) { return importState(raw); }
