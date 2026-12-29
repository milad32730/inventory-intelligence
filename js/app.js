import { demoState, loadState, saveState, processTransaction, updateSupplierLeadTime, uid, UNITS, validateState } from "./data.js";
import { calculateReplenishment, projectInventory, demandAnalysis } from "./inventory.js";
import { createOrder, transitionOrder, receiveOrder } from "./purchasing.js";
import { analytics } from "./analytics.js";
import { compareScenario } from "./scenarios.js";
import { exportCSV, parseCSV, parseBackup, previewCSV } from "./import-export.js";

const $ = id => document.getElementById(id);
let state;
let currentPage = "command";
let toastTimer;
let formSubmit;
let csvRows = null;
let backupState = null;
const pageNames = { command:"Command Center",inventory:"Inventory Control",stock:"Stock Operations",replenishment:"Replenishment Intelligence",suppliers:"Supplier Intelligence",purchasing:"Purchase Planning",demand:"Demand Intelligence",scenario:"Scenario Simulator",analytics:"Analytics Studio",data:"Data Management",settings:"Settings" };
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money = value => new Intl.NumberFormat(state.settings.locale || "en-IE", { style:"currency", currency:state.settings.currency || "EUR" }).format(value || 0);
const supplier = id => state.suppliers.find(s => s.id === id);
const product = sku => state.products.find(p => p.sku === sku);
const activeProducts = () => state.products.filter(p => p.status === "active");
function persist() { validateState(state); saveState(state); }
function notify(message, error = false) {
  const toast = $("toast"); toast.textContent = message; toast.classList.remove("hidden");
  toast.style.borderColor = error ? "var(--red)" : "var(--blue)";
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.add("hidden"), 4200);
}
function button(text, action, className = "button secondary") {
  return `<button type="button" class="${className}" data-action="${escapeHTML(action)}">${escapeHTML(text)}</button>`;
}
function stat(label, value, note = "") {
  return `<div class="stat"><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong>${note ? `<small>${escapeHTML(note)}</small>` : ""}</div>`;
}
function barRows(entries, formatter = v => String(v)) {
  const max = Math.max(1, ...entries.map(([, v]) => v));
  if (!entries.length) return `<p class="muted">No recorded data.</p>`;
  return `<div class="bar-list">${entries.map(([label, value]) => `<div class="bar-row"><span title="${escapeHTML(label)}">${escapeHTML(label)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(1, value / max * 100)}%"></div></div><strong>${escapeHTML(formatter(value))}</strong></div>`).join("")}</div>`;
}
function table(headers, rows, empty = "No records yet.") {
  return `<div class="table-wrap"><table><thead><tr>${headers.map(h => `<th>${escapeHTML(h)}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}" class="muted">${escapeHTML(empty)}</td></tr>`}</tbody></table></div>`;
}
function rowActions(items) { return `<div class="row-actions">${items.join("")}</div>`; }
function statusBadge(text, tone = "") { return `<span class="status ${tone}">${escapeHTML(text)}</span>`; }
function calc(p) { return calculateReplenishment(p, supplier(p.supplier), state.orders); }
function pageHeading(title, subtitle, actions = "") {
  return `<div class="page-heading"><div><h2>${escapeHTML(title)}</h2><p>${escapeHTML(subtitle)}</p></div>${actions ? `<div class="toolbar">${actions}</div>` : ""}</div>`;
}
function renderCommand() {
  const active = activeProducts(), open = state.orders.filter(o => ["approved","ordered","partially-received"].includes(o.status));
  const risk = active.filter(p => calc(p).reorder);
  const invValue = active.reduce((sum,p) => sum + p.stock * p.cost,0);
  const availableValue = active.reduce((sum,p) => sum + (p.stock-p.reserved)*p.cost,0);
  const reserved = active.reduce((sum,p) => sum + p.reserved,0);
  const incoming = open.reduce((sum,o) => sum + o.quantity-o.received,0);
  const outstanding = open.reduce((sum,o) => sum + (o.quantity-o.received)*o.cost,0);
  const critical = [...risk].sort((a,b) => calc(a).coverage - calc(b).coverage).slice(0,5);
  const categories = {};
  active.forEach(p => categories[p.category]=(categories[p.category]||0)+p.stock*p.cost);
  const deliveries = open.filter(o => o.expectedDate).sort((a,b)=>a.expectedDate.localeCompare(b.expectedDate)).slice(0,5);
  return `<div class="stats">${stat("Active products",active.length)}${stat("Inventory value",money(invValue))}${stat("Available inventory",money(availableValue))}${stat("Reserved units",reserved)}${stat("Below reorder point",risk.length)}${stat("Out of stock",active.filter(p=>p.stock===0).length)}${stat("Open purchase orders",open.length)}${stat("Outstanding PO value",money(outstanding))}${stat("Incoming units",incoming)}${stat("Shortage exposure",risk.filter(p=>projectInventory(p,state.orders).shortageDay!==null).length)}</div>
    <div class="grid2"><div class="panel"><h3>Inventory health</h3>${barRows([["Healthy",active.filter(p=>!calc(p).reorder&&p.stock>0).length],["At reorder risk",risk.length],["Out of stock",active.filter(p=>p.stock===0).length]])}</div>
    <div class="panel"><h3>Critical products</h3>${critical.length?critical.map(p=>`<div class="insight"><strong>${escapeHTML(p.sku)} · ${escapeHTML(p.name)}</strong><br><span class="muted">${calc(p).available} available · ${calc(p).coverage===null?"No demand estimate":`${calc(p).coverage.toFixed(1)} days coverage`}</span><div class="row-actions">${button("Open inventory","nav:inventory")}${button("Draft purchase order",`po:${p.sku}`,"button primary")}</div></div>`).join(""):`<p class="good">No products currently below reorder point.</p>`}</div></div>
    <div class="grid2"><div class="panel"><h3>Inventory value by category</h3>${barRows(Object.entries(categories),money)}</div><div class="panel"><h3>Upcoming deliveries</h3>${table(["PO","Supplier","SKU","Outstanding","Expected"],deliveries.map(o=>`<tr><td>${escapeHTML(o.id)}</td><td>${escapeHTML(supplier(o.supplier)?.name||"")}</td><td>${escapeHTML(o.sku)}</td><td>${o.quantity-o.received}</td><td>${escapeHTML(o.expectedDate)}</td></tr>`).join(""))}</div></div>
    <div class="panel"><h3>Operational alerts</h3>${risk.length?risk.slice(0,8).map(p=>`<div class="insight">${statusBadge(p.stock===0?"Out of stock":"Reorder",p.stock===0?"bad":"warn")} <strong>${escapeHTML(p.sku)}</strong> · ${escapeHTML(p.name)} · Suggested ${calc(p).suggested} ${escapeHTML(p.unit)} ${button("Review","nav:replenishment")}</div>`).join(""):`<p class="good">No active replenishment alerts.</p>`}</div>`;
}
function renderInventory() {
  const rows = state.products.map(p => {
    const c=calc(p),tone=p.status==="archived"?"":p.stock===0?"bad":c.reorder?"warn":"good";
    return `<tr><td><strong>${escapeHTML(p.sku)}</strong><br>${escapeHTML(p.name)}${p.status==="archived"?" · Archived":""}</td><td>${escapeHTML(p.category)}</td><td>${escapeHTML(supplier(p.supplier)?.name||"Unknown")}</td><td>${p.stock} ${escapeHTML(p.unit)}</td><td>${p.reserved}</td><td>${c.available}</td><td>${c.incoming}</td><td>${money(p.stock*p.cost)}</td><td>${statusBadge(p.status==="archived"?"Archived":p.stock===0?"Out":c.reorder?"Reorder":"Healthy",tone)}</td><td>${rowActions([button("Edit",`edit-product:${p.sku}`),button("Stock",`move:${p.sku}`),button(p.status==="archived"?"Restore":"Archive",`archive-product:${p.sku}`)])}</td></tr>`;
  }).join("");
  return `${pageHeading("Product master","Search, maintain and archive products without removing transaction history.",button("+ Add product","add-product","button primary"))}
    <div class="panel"><div class="toolbar"><input id="productSearch" type="search" placeholder="Search SKU, product or category"><select id="productStatus"><option value="all">All products</option><option value="active">Active</option><option value="archived">Archived</option></select><span class="spacer"></span><small>${state.products.length} product records</small></div><div id="productTable">${table(["SKU / Product","Category","Supplier","On hand","Reserved","Available","Incoming","Value","Status","Actions"],rows)}</div></div>`;
}
function renderStock() {
  const rows=state.transactions.map(t=>`<tr><td>${escapeHTML(new Date(t.timestamp).toLocaleString())}</td><td>${escapeHTML(t.sku)}</td><td>${escapeHTML(t.type)}</td><td>${t.quantity}</td><td>${t.previousStock} → ${t.newStock}</td><td>${t.previousReserved} → ${t.newReserved}</td><td>${escapeHTML(t.reason)}${t.reference?` · ${escapeHTML(t.reference)}`:""}</td></tr>`).join("");
  const reservations=state.reservations.map(r=>`<tr><td>${escapeHTML(r.id)}</td><td>${escapeHTML(r.sku)}</td><td>${r.quantity}</td><td>${escapeHTML(r.reference)}</td><td>${rowActions([button("Release","release:"+r.sku)])}</td></tr>`).join("");
  return `${pageHeading("Stock operations","Every balance change is recorded by the centralized transaction engine.",button("+ Record transaction","add-transaction","button primary"))}
    <div class="panel"><h3>Active reservations</h3>${table(["Reservation","SKU","Quantity","Reference","Action"],reservations,"No active reservations.")}</div>
    <div class="panel"><h3>Inventory transaction history</h3>${table(["Timestamp","SKU","Type","Quantity","Stock before → after","Reserved before → after","Reason / reference"],rows,"No transactions recorded.")}</div>`;
}
function renderReplenishment() {
  const rows=activeProducts().map(p=>{const c=calc(p),projection=projectInventory(p,state.orders);
    return `<tr><td><strong>${escapeHTML(p.sku)}</strong><br>${escapeHTML(p.name)}</td><td>${c.available}</td><td>${c.incoming}</td><td>${p.demand}</td><td>${c.coverage===null?"—":`${c.coverage.toFixed(1)} days`}</td><td>${c.reorderPoint}</td><td>${c.targetStock}</td><td>${c.suggested}</td><td>${money(c.value)}</td><td>${projection.shortageDay===null?"No projected gap":`Day ${projection.shortageDay}`}</td><td>${c.suggested?button("Draft PO",`po:${p.sku}`,"button primary"):"—"}</td></tr>`;
  }).join("");
  return `${pageHeading("Replenishment intelligence","Explainable calculations use available stock, dated inbound supply, lead time and your demand estimates.")}<div class="notice">Reorder point = daily demand × supplier lead time + safety stock. Target stock also includes review-period demand. Incoming orders count in inventory position, not as stock available today.</div><div class="panel">${table(["SKU / Product","Available","Incoming","Daily demand","Coverage","Reorder point","Target stock","Suggested","Order value","Projection","Action"],rows)}</div>`;
}
function supplierPerformance(s) {
  const completed=state.orders.filter(o=>o.supplier===s.id&&o.status==="received"&&o.actualDate&&o.expectedDate);
  if(completed.length<3)return {text:completed.length?`${completed.length} completed delivery record(s); need 3 for on-time rate`:"No recorded delivery performance",tone:""};
  const onTime=completed.filter(o=>o.actualDate<=o.expectedDate).length;
  const leadTimes=completed.filter(o=>o.orderDate&&o.actualDate).map(o=>(new Date(o.actualDate)-new Date(o.orderDate))/86400000);
  return {text:`${Math.round(onTime/completed.length*100)}% on time · avg ${Math.round(leadTimes.reduce((a,b)=>a+b,0)/leadTimes.length)} day lead`,tone:""};
}
function renderSuppliers() {
  const rows=state.suppliers.map(s=>{const supplied=state.products.filter(p=>p.supplier===s.id).length;const open=state.orders.filter(o=>o.supplier===s.id&&["approved","ordered","partially-received"].includes(o.status));const exposure=open.reduce((n,o)=>n+(o.quantity-o.received)*o.cost,0);const perf=supplierPerformance(s);
    return `<tr><td><strong>${escapeHTML(s.name)}</strong><br>${escapeHTML(s.country||"")}</td><td>${escapeHTML(s.contact)}</td><td>${escapeHTML(s.email)}<br>${escapeHTML(s.phone)}</td><td>${s.lead} days</td><td>${supplied}</td><td>${open.length}</td><td>${money(exposure)}</td><td>${statusBadge(perf.text,perf.tone)}</td><td>${rowActions([button("Edit",`edit-supplier:${s.id}`),button(s.status==="archived"?"Restore":"Archive",`archive-supplier:${s.id}`)])}</td></tr>`;
  }).join("");
  return `${pageHeading("Supplier intelligence","Supplier risk and delivery metrics are based only on recorded purchase order data.",button("+ Add supplier","add-supplier","button primary"))}<div class="panel">${table(["Supplier","Contact","Email / Phone","Standard lead","Products","Open POs","Outstanding","Delivery performance","Actions"],rows)}</div>`;
}
function renderPurchasing() {
  const rows=state.orders.map(o=>{const outstanding=o.quantity-o.received;const actions=[];
    if(o.status==="draft")actions.push(button("Edit",`edit-po:${o.id}`),button("Approve",`approve-po:${o.id}`));
    if(o.status==="approved")actions.push(button("Place order",`order-po:${o.id}`));
    if(["ordered","partially-received"].includes(o.status))actions.push(button("Receive",`receive-po:${o.id}`));
    if(!["received","cancelled"].includes(o.status))actions.push(button("Cancel",`cancel-po:${o.id}`,"danger"));
    return `<tr><td><strong>${escapeHTML(o.id)}</strong><br>${escapeHTML(o.orderDate)}</td><td>${escapeHTML(supplier(o.supplier)?.name||"")}</td><td>${escapeHTML(o.sku)}</td><td>${o.quantity}</td><td>${o.received}</td><td>${outstanding}</td><td>${money(o.quantity*o.cost)}</td><td>${escapeHTML(o.expectedDate||"—")}</td><td>${statusBadge(o.status,o.status==="received"?"good":o.status==="cancelled"?"":"warn")}</td><td>${rowActions(actions)}</td></tr>`;
  }).join("");
  return `${pageHeading("Purchase planning","Create and track purchase orders. Orders are not transmitted to suppliers.",button("+ Create purchase order","add-po","button primary"))}<div class="panel">${table(["PO number / date","Supplier","SKU","Ordered","Received","Outstanding","Order value","Expected delivery","Status","Actions"],rows)}</div>`;
}
function renderDemand() {
  const analysis=demandAnalysis(state);
  const demandRows=analysis.periods.map(p=>`<tr><td>Last ${p.days} days</td><td>${p.quantity}</td><td>${p.dailyAverage.toFixed(2)}</td></tr>`).join("");
  const products=activeProducts().map(p=>{const d=demandAnalysis(state,p.sku);return `<tr><td>${escapeHTML(p.sku)} · ${escapeHTML(p.name)}</td><td>${d.records}</td><td>${d.total}</td><td>${d.dailyAverage.toFixed(2)}</td><td>${d.variability===null?"Not enough data":`${(d.variability*100).toFixed(0)}%`}</td><td>${p.demand.toFixed(2)}</td></tr>`}).join("");
  return `${pageHeading("Demand intelligence","Recorded customer-demand stock issues are kept distinct from general operational issues.")}<div class="notice">${escapeHTML(analysis.note)}</div><div class="grid2"><div class="panel"><h3>Recorded demand windows</h3>${table(["Window","Consumed units","Daily average"],demandRows)}</div><div class="panel"><h3>Demand data quality</h3><div class="stat"><span>Explicit customer-demand transactions</span><strong>${state.demandHistory.length}</strong></div><p class="muted">Manual demand estimates remain product planning inputs; this page does not claim predictive accuracy or infer customer demand from all issues.</p></div></div><div class="panel"><h3>By-product consumption</h3>${table(["Product","Demand records","Historical consumption","Recorded daily average","Variability","Manual daily estimate"],products)}</div>`;
}
const scenarioDefaults={demandIncrease:0,leadIncrease:0,safetyAdjustment:0,deliveryDelay:0,reviewAdjustment:0};
function renderScenario() {
  const values=window.scenarioInputs||{...scenarioDefaults};
  const comparisons=compareScenario(state,values);
  const rows=comparisons.map(x=>`<tr><td>${escapeHTML(x.product.sku)}</td><td>${x.base.reorderPoint} → ${x.adjusted.reorderPoint}</td><td>${x.base.targetStock} → ${x.adjusted.targetStock}</td><td>${x.base.coverage===null?"—":x.base.coverage.toFixed(1)} → ${x.adjusted.coverage===null?"—":x.adjusted.coverage.toFixed(1)}</td><td>${x.base.suggested} → ${x.adjusted.suggested}</td><td>${x.shortageDay===null?"No shortage within 90 days":`Day ${x.shortageDay}`}</td><td>${x.riskChanged?"Risk changed":"No risk change"}</td></tr>`).join("");
  const fields=[["demandIncrease","Demand increase (%)","number",values.demandIncrease],["leadIncrease","Supplier lead-time increase (days)","number",values.leadIncrease],["safetyAdjustment","Safety-stock adjustment (units)","number",values.safetyAdjustment],["deliveryDelay","Delivery delay (days)","number",values.deliveryDelay],["reviewAdjustment","Review-period adjustment (days)","number",values.reviewAdjustment]];
  return `${pageHeading("Scenario simulator","Change assumptions to compare a modeled plan with the current base case.",`${button("Run scenario","run-scenario","button primary")}${button("Reset scenario","reset-scenario","button secondary")}`)}<div class="panel"><div class="form-grid">${fields.map(([name,label,type,value])=>`<label>${label}<input type="${type}" name="${name}" value="${value}" min="${name==="safetyAdjustment"?-100000:0}" step="1" data-scenario></label>`).join("")}</div><p class="muted">Scenario inputs are temporary and do not change actual inventory, orders, or settings.</p></div><div class="panel">${table(["SKU","Reorder point base → adjusted","Target base → adjusted","Coverage base → adjusted","Suggested base → adjusted","Projected shortage","Risk change"],rows)}</div>`;
}
function renderAnalytics() {
  const a=analytics(state);
  const movementByDay={};
  a.movements.forEach(t=>{const day=t.timestamp.slice(0,10);movementByDay[day]=(movementByDay[day]||0)+t.quantity;});
  const orderEntries=Object.entries(a.orderStatus);
  const supplierLead=state.suppliers.map(s=>[s.name,s.lead]);
  return `${pageHeading("Analytics studio","Live views from current products, transactions, suppliers and purchase orders.")}<div class="panel"><div class="toolbar"><select id="analyticsProduct"><option value="">All products</option>${state.products.map(p=>`<option value="${escapeHTML(p.sku)}">${escapeHTML(p.sku)} · ${escapeHTML(p.name)}</option>`).join("")}</select><select id="analyticsCategory"><option value="">All categories</option>${[...new Set(state.products.map(p => p.category))].map(x => `<option>${escapeHTML(x)}</option>`).join("")}</select><select id="analyticsSupplier"><option value="">All suppliers</option>${state.suppliers.map(s => `<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)}</option>`).join("")}</select><select id="analyticsStatus"><option value="all">All statuses</option><option value="active">Active</option><option value="archived">Archived</option><option value="out">Out of stock</option><option value="risk">At reorder risk</option></select><label>From <input type="date" id="analyticsFrom"></label><label>To <input type="date" id="analyticsTo"></label><button class="button secondary" data-action="filter-analytics">Apply filters</button></div></div><div id="analyticsResults">${renderAnalyticsResults(a)}</div><div class="grid2"><div class="panel"><h3>PO status overview</h3>${barRows(orderEntries)}</div><div class="panel"><h3>Standard supplier lead times</h3>${barRows(supplierLead,x=>`${x} days`)}</div></div><div class="panel"><h3>Recorded transaction quantity by date</h3>${barRows(Object.entries(movementByDay).sort(([a],[b])=>a.localeCompare(b)).slice(-14))}<p class="muted">No synthetic historical performance is generated.</p></div>`;
}
function renderAnalyticsResults(a) {
  const exposure=a.exposure.slice(0,12);
  return `<div class="grid2"><div class="panel"><h3>Inventory value by category</h3>${barRows(Object.entries(a.categories),money)}</div><div class="panel"><h3>Inventory health</h3>${barRows(Object.entries(a.health))}</div></div><div class="panel"><h3>Replenishment and projected shortage exposure</h3>${table(["SKU","Product","Available","Reorder point","Suggested","Projected shortage"],exposure.map(x=>`<tr><td>${escapeHTML(x.product.sku)}</td><td>${escapeHTML(x.product.name)}</td><td>${x.calc.available}</td><td>${x.calc.reorderPoint}</td><td>${x.calc.suggested}</td><td>${x.projection.shortageDay===null?"None within 60 days":`Day ${x.projection.shortageDay}`}</td></tr>`).join(""))}</div>`;
}
function renderData() {
  return `${pageHeading("Data management","Preview and confirm imports; maintain a separate JSON backup before operational changes.")}<div class="grid2"><div class="panel"><h3>CSV product exchange</h3><p class="muted">Semicolon or comma delimiter, UTF-8, quoted fields, European decimal commas. Supplier must already exist. Imports are validated completely before application.</p><div class="toolbar"><button class="button primary" data-action="import-csv">Import CSV</button><button class="button secondary" data-action="export-csv">Export products CSV</button></div><label>Import mode<select id="csvMode"><option value="add">Add new products only</option><option value="update">Update existing and add new</option><option value="merge">Merge metadata, retain current stock</option><option value="replace">Replace all products (only without transaction history)</option></select></label></div><div class="panel"><h3>Full JSON backup</h3><p class="muted">Backup includes products, suppliers, transactions, reservations, purchase orders, demand history and settings. Restore replaces current data only after validation and confirmation.</p><div class="toolbar"><button class="button primary" data-action="backup-json">Download backup</button><button class="button secondary" data-action="restore-json">Restore / migrate backup</button></div></div></div><div class="panel"><h3>Storage information</h3><p>Current schema: ${state.schemaVersion}. Browser local storage is for demonstration use only and does not synchronize across users or devices. Export regular backups; clearing browser data can permanently remove this local copy.</p><p class="muted">Version 2 JSON backups are migrated into the v3 schema where records validate. Incompatible records reject the entire restore; the original local v2 key is left untouched.</p></div>`;
}
function renderSettings() {
  return `${pageHeading("Settings and configuration","Change display preferences or restore the fictional starter data.")}<div class="panel"><h3>Display</h3><div class="form-grid"><label>Currency<select id="currency">${["EUR","USD","GBP","CAD","AUD"].map(c=>`<option ${state.settings.currency===c?"selected":""}>${c}</option>`).join("")}</select></label><label>Locale<select id="locale">${["en-IE","en-US","en-GB","fr-FR","de-DE"].map(c=>`<option ${state.settings.locale===c?"selected":""}>${c}</option>`).join("")}</select></label></div><div class="toolbar"><button class="button primary" data-action="save-settings">Save settings</button></div></div><div class="panel"><h3>Demo data</h3><p>Reset returns this browser to fictional sample products and suppliers. Existing local changes will be replaced only after confirmation; export a backup first.</p><button class="button danger" data-action="reset-demo">Reset to demo data</button></div>`;
}
function render() {
  $("pageTitle").textContent=pageNames[currentPage];
  document.querySelectorAll("nav [data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===currentPage));
  const renderers={command:renderCommand,inventory:renderInventory,stock:renderStock,replenishment:renderReplenishment,suppliers:renderSuppliers,purchasing:renderPurchasing,demand:renderDemand,scenario:renderScenario,analytics:renderAnalytics,data:renderData,settings:renderSettings};
  $("pageContent").innerHTML=renderers[currentPage]();
}
function field(name,label,value="",type="text",extra={}) {
  return {name,label,value,type,...extra};
}
function openForm(title, fields, onSubmit) {
  $("formTitle").textContent=title; $("formError").textContent=""; $("formFields").replaceChildren();
  for(const f of fields) {
    const label=document.createElement("label"); label.textContent=f.label;
    if(f.type==="checkbox") { label.className="check-field"; const input=document.createElement("input"); input.type="checkbox"; input.name=f.name; input.checked=Boolean(f.value); label.prepend(input); $("formFields").append(label); continue; }
    let input;
    if(f.options) { input=document.createElement("select"); f.options.forEach(o=>{const opt=document.createElement("option");opt.value=o.value;opt.textContent=o.label;input.append(opt);}); }
    else { input=document.createElement(f.type==="textarea"?"textarea":"input"); if(f.type!=="textarea")input.type=f.type; }
    input.name=f.name; input.value=f.value ?? ""; input.required=f.required!==false;
    if(f.min!==undefined)input.min=f.min;if(f.max!==undefined)input.max=f.max;if(f.step!==undefined)input.step=f.step;
    if(f.readOnly)input.readOnly=true;
    label.append(input); if(f.wide)label.className="wide"; $("formFields").append(label);
  }
  formSubmit=onSubmit; $("formDialog").showModal();
}
function num(v,label,{min=0,max=100000000,integer=false}={}) {
  const n=Number(v);
  if(v===""||!Number.isFinite(n)||n<min||n>max||(integer&&!Number.isInteger(n)))throw new Error(`${label} must be ${integer?"a whole number":"a number"} from ${min} to ${max}.`);
  return n;
}
function productFields(p={}) {
  const supplierOpts=state.suppliers.filter(s=>s.status==="active").map(s=>({value:s.id,label:s.name}));
  const fields=[field("sku","SKU",p.sku),field("name","Product name",p.name),field("description","Description",p.description||"","textarea",{wide:true,required:false}),
    field("category","Category",p.category||"General"),field("unit","Unit of measure",p.unit||"each","select",{options:UNITS.map(x=>({value:x,label:x}))}),
    field("supplier","Primary supplier",p.supplier,"select",{options:supplierOpts}),field("cost","Unit cost",p.cost??0,"number",{min:0,step:"0.01"}),
    field("price","Selling price",p.price??0,"number",{min:0,step:"0.01"})];
  if(!p.sku)fields.push(field("stock","Starting stock",0,"number",{integer:true}));
  fields.push(
    field("safety","Safety stock",p.safety??0,"number",{integer:true}),field("demand","Estimated daily demand",p.demand??0,"number",{step:"0.01"}),
    field("lead","Supplier lead time (days)",p.lead??supplier(p.supplier)?.lead??0,"number",{integer:true}),
    field("review","Review period (days)",p.review??7,"number",{integer:true}),field("moq","Minimum order quantity",p.moq??1,"number",{integer:true}),
    field("multiple","Order multiple",p.multiple??1,"number",{min:1,integer:true}));
  return fields;
}
function readProduct(v, existing) {
  const p={sku:v.sku.trim(),name:v.name.trim(),description:v.description.trim(),category:v.category.trim(),unit:v.unit,supplier:v.supplier,
    cost:num(v.cost,"Unit cost"),price:num(v.price,"Selling price"),stock:existing?.stock??0,reserved:existing?.reserved??0,
    safety:num(v.safety,"Safety stock",{integer:true}),demand:num(v.demand,"Daily demand",{max:1000000}),
    lead:num(v.lead,"Lead time",{integer:true,max:3650}),review:num(v.review,"Review period",{integer:true,max:3650}),
    moq:num(v.moq,"Minimum order quantity",{integer:true}),multiple:num(v.multiple,"Order multiple",{min:1,integer:true}),status:existing?.status||"active"};
  if(!p.name||!p.category||!UNITS.includes(p.unit)||!supplier(p.supplier))throw new Error("Complete the required product fields and choose an existing supplier.");
  if(state.products.some(x=>x.sku.toLowerCase()===p.sku.toLowerCase()&&x.sku!==existing?.sku))throw new Error("SKU must be unique.");
  if(existing&&existing.sku!==p.sku&&
    (state.transactions.some(t=>t.sku===existing.sku)||state.demandHistory.some(d=>d.sku===existing.sku)||
     state.reservations.some(r=>r.sku===existing.sku)||state.orders.some(o=>o.sku===existing.sku)))
    throw new Error("SKU cannot be changed while transactions, demand, reservations, or purchase orders refer to it.");
  if(existing&&existing.supplier!==p.supplier&&state.orders.some(o=>o.sku===existing.sku))
    throw new Error("Primary supplier cannot change while purchase order history refers to the current supplier.");
  return p;
}
function editProduct(sku) {
  const old=sku?product(sku):null;
  if(!state.suppliers.some(s=>s.status==="active"))return notify("Create an active supplier before adding products.",true);
  openForm(old?"Edit product":"Add product",productFields(old||{}),v=>{
    const p=readProduct(v,old);
    if(old)Object.assign(old,p);
    else {p.stock=0;p.reserved=0;state.products.push(p);const initial=num(v.stock,"Starting stock",{integer:true});if(initial)processTransaction(state,{sku:p.sku,type:"receipt",quantity:initial,reason:"Opening balance",reference:"Product setup"});}
    persist();render();notify(old?"Product updated.":"Product created.");
  });
}
function editSupplier(id) {
  const old=id? supplier(id):null;
  openForm(old?"Edit supplier":"Add supplier",[
    field("name","Supplier name",old?.name),field("contact","Contact person",old?.contact||""),field("email","Email",old?.email||"","email"),
    field("phone","Phone",old?.phone||""),field("country","Country",old?.country||""),field("lead","Standard lead time (days)",old?.lead??5,"number",{integer:true,max:3650}),
    field("moq","Default minimum order quantity",old?.moq??1,"number",{integer:true}),field("multiple","Default order multiple",old?.multiple??1,"number",{min:1,integer:true})],v=>{
      const s={id:old?.id||uid("SUP"),name:v.name.trim(),contact:v.contact.trim(),email:v.email.trim(),phone:v.phone.trim(),country:v.country.trim(),
        lead:num(v.lead,"Lead time",{integer:true,max:3650}),moq:num(v.moq,"Minimum order",{integer:true}),multiple:num(v.multiple,"Order multiple",{min:1,integer:true}),status:old?.status||"active"};
      if(!s.name)throw new Error("Supplier name is required.");
      if(old){updateSupplierLeadTime(state,old.id,s.lead);Object.assign(old,s);}else state.suppliers.push(s);
      persist();render();notify(old?"Supplier updated.":"Supplier created.");
    });
}
function transactionForm(sku, type="") {
  const options=[["receipt","Stock receipt"],["issue","Stock issue"],["adjustment","Stock adjustment"],["reservation","Reserve stock"],["release","Release reservation"]].map(([value,label])=>({value,label}));
  openForm("Record inventory transaction",[
    field("sku","Product",sku||activeProducts()[0]?.sku,"select",{options:activeProducts().map(p=>({value:p.sku,label:`${p.sku} · ${p.name}`}))}),
    field("type","Transaction type",type||"receipt","select",{options}),
    field("quantity","Quantity (whole units)",1,"number",{min:1,integer:true}),
    field("targetStock","Adjustment target stock",0,"number",{min:0,integer:true,required:false}),
    field("reason","Reason code / note","Manual stock operation"),field("reference","Reference number","","text",{required:false}),
    field("customerDemand","This issue is explicit customer demand",false,"checkbox")],v=>{
      processTransaction(state,{...v,quantity:num(v.quantity,"Quantity",{min:1,integer:true}),targetStock:v.targetStock===""?undefined:num(v.targetStock,"Target stock",{integer:true}),customerDemand:v.customerDemand==="on"});
      persist();render();notify("Inventory transaction recorded.");
    });
}
function newPO(sku, existing) {
  const p=product(sku||existing?.sku)||activeProducts()[0];
  if(!p)return notify("Add an active product first.",true);
  const supp=supplier(p.supplier);
  const formFields=[
    field("sku","Product",existing?.sku||p.sku,"select",{options:activeProducts().map(x=>({value:x.sku,label:`${x.sku} · ${x.name}`}))}),
    field("supplier","Supplier",existing?.supplier||p.supplier,"select",{options:state.suppliers.filter(x=>x.status==="active").map(x=>({value:x.id,label:x.name}))}),
    field("quantity","Order quantity",existing?.quantity??(calc(p).suggested||1),"number",{min:1,integer:true}),
    field("cost","Unit cost",existing?.cost??p.cost,"number",{step:"0.01"}),field("orderDate","Order date",existing?.orderDate||new Date().toISOString().slice(0,10),"date"),
    field("expectedDate","Expected delivery",existing?.expectedDate||new Date(Date.now()+(supp?.lead||0)*86400000).toISOString().slice(0,10),"date"),
    field("reference","Reference",existing?.reference||"","text",{required:false}),field("notes","Notes",existing?.notes||"","textarea",{wide:true,required:false})];
  openForm(existing?"Edit draft purchase order":"Create purchase order",formFields,v=>{
    const qty=num(v.quantity,"Order quantity",{min:1,integer:true}),cost=num(v.cost,"Unit cost");
    const selected=product(v.sku);
    if(!selected||selected.supplier!==v.supplier)throw new Error("Selected supplier must match the product's primary supplier.");
    if(existing){existing.quantity=qty;existing.cost=cost;existing.orderDate=v.orderDate;existing.expectedDate=v.expectedDate;existing.reference=v.reference;existing.notes=v.notes;}
    else createOrder(state,{...v,quantity:qty,cost});
    persist();render();notify(existing?"Draft purchase order updated.":"Draft purchase order created.");
  });
}
function receivePO(id) {
  const o=state.orders.find(x=>x.id===id);if(!o)return;
  openForm(`Receive ${o.id}`,[field("quantity",`Receipt quantity (outstanding ${o.quantity-o.received})`,o.quantity-o.received,"number",{min:1,max:o.quantity-o.received,integer:true})],v=>{
    receiveOrder(state,id,num(v.quantity,"Receipt quantity",{min:1,max:o.quantity-o.received,integer:true}));
    persist();render();notify("Receipt posted and inventory transaction recorded.");
  });
}
function performAction(action) {
  const [name,arg]=action.split(":");
  try {
    if(name==="nav"){currentPage=arg;render();return;}
    if(name==="add-product"){editProduct();return;} if(name==="edit-product"){editProduct(arg);return;}
    if(name==="add-supplier"){editSupplier();return;} if(name==="edit-supplier"){editSupplier(arg);return;}
    if(name==="add-transaction"){transactionForm();return;} if(name==="move"){transactionForm(arg);return;}
    if(name==="release"){transactionForm(arg,"release");return;}
    if(name==="add-po"){newPO();return;} if(name==="po"){newPO(arg);return;} if(name==="edit-po"){newPO(null,state.orders.find(o=>o.id===arg));return;}
    if(name==="receive-po"){receivePO(arg);return;}
    if(name==="archive-product"||name==="archive-supplier"){
      const entity=name==="archive-product"?product(arg):supplier(arg);if(!entity)return;
      const verb=entity.status==="archived"?"restore":"archive";
      if(name==="archive-supplier"&&verb==="archive"&&(
        state.products.some(p=>p.supplier===arg&&p.status==="active")||
        state.orders.some(o=>o.supplier===arg&&!["received","cancelled"].includes(o.status))))
        throw new Error("Cannot archive a supplier with active products or open purchase orders. Reassign or archive those records first.");
      if(!confirm(`${verb[0].toUpperCase()+verb.slice(1)} ${entity.name||entity.sku}? Historical records will be retained.`))return;
      entity.status=entity.status==="archived"?"active":"archived";persist();render();notify(`Record ${entity.status}.`);return;
    }
    if(name==="approve-po")transitionOrder(state,arg,"approve");
    else if(name==="order-po")transitionOrder(state,arg,"order");
    else if(name==="cancel-po"){if(!confirm("Cancel this purchase order? Received stock and history will remain."))return;transitionOrder(state,arg,"cancel");}
    else if(name==="reset-scenario"){window.scenarioInputs={...scenarioDefaults};render();return;}
    if(name==="run-scenario"){window.scenarioInputs={...scenarioDefaults};document.querySelectorAll("[data-scenario]").forEach(i=>window.scenarioInputs[i.name]=Number(i.value)||0);render();return;}
    else if(name==="filter-analytics"){renderFilteredAnalytics();return;}
    else if(name==="export-csv"){download("miladnova-products-v3.csv",exportCSV(state),"text/csv;charset=utf-8");return;}
    else if(name==="import-csv"){ $("fileInput").accept=".csv,text/csv";$("fileInput").dataset.kind="csv";$("fileInput").click();return;}
    else if(name==="backup-json"){download("miladnova-backup-v3.json",JSON.stringify(state,null,2),"application/json");return;}
    else if(name==="restore-json"){ $("fileInput").accept=".json,application/json";$("fileInput").dataset.kind="json";$("fileInput").click();return;}
    else if(name==="save-settings"){state.settings.currency=$("currency").value;state.settings.locale=$("locale").value;persist();render();notify("Settings saved.");return;}
    else if(name==="reset-demo"){if(!confirm("Replace all current local data with fictional demo data? Download a backup first."))return;state=demoState();persist();render();notify("Demo data restored.");return;}
    persist();render();notify("Purchase order updated.");
  } catch(e) { notify(e.message||"Action could not be completed.",true); }
}
function download(filename,content,type) {
  const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement("a");
  a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function renderFilteredAnalytics() {
  const a=analytics(state,{sku:$("analyticsProduct").value,category:$("analyticsCategory").value,supplier:$("analyticsSupplier").value,status:$("analyticsStatus").value,
    from:$("analyticsFrom").value,to:$("analyticsTo").value});
  $("analyticsResults").innerHTML=renderAnalyticsResults(a);
}
function showPreview(title,body,confirmLabel,onConfirm) {
  $("previewTitle").textContent=title;$("previewBody").innerHTML=body;
  const old=$("previewBody").querySelector("[data-confirm-preview]");if(old)old.remove();
  const actions=document.createElement("div");actions.className="dialog-actions";
  const confirmButton=document.createElement("button");confirmButton.type="button";confirmButton.className="button primary";confirmButton.dataset.confirmPreview="";confirmButton.textContent=confirmLabel;confirmButton.addEventListener("click",onConfirm);
  actions.append(confirmButton);$("previewBody").append(actions);$("previewDialog").showModal();
}
async function handleFile(file,kind) {
  if(!file)return;
  if(file.size>5_000_000)throw new Error("File exceeds the 5 MB limit.");
  const text=await file.text();
  if(kind==="csv") {
    csvRows=parseCSV(text,state);
    const mode=$("csvMode")?.value||"add";
    const preview=previewCSV(state,csvRows,mode);
    showPreview("CSV import validation",`<p>${csvRows.length} product rows validated. Mode: <strong>${escapeHTML(mode)}</strong>. ${preview.added} new records and ${preview.updated} existing records will be affected.</p>${table(["SKU","Product","Category","Stock","Supplier"],csvRows.slice(0,20).map(p=>`<tr><td>${escapeHTML(p.sku)}</td><td>${escapeHTML(p.name)}</td><td>${escapeHTML(p.category)}</td><td>${p.stock}</td><td>${escapeHTML(supplier(p.supplier)?.name||"")}</td></tr>`).join(""))}`, "Confirm import",()=>{
      try {const result=previewCSV(state,csvRows,mode);state=result.state;persist();$("previewDialog").close();render();notify(`CSV import applied: ${result.added} added, ${result.updated} updated.`);}
      catch(e){notify(e.message,true);}
    });
  } else {
    const result=parseBackup(JSON.parse(text));backupState=result.state;
    const summary=result.migrated?`Version 2 migration preview: ${result.summary.products} products, ${result.summary.suppliers} suppliers, ${result.summary.transactions} transactions, ${result.summary.orders} purchase orders.`:`Validated v${backupState.schemaVersion} backup. ${backupState.products.length} products, ${backupState.suppliers.length} suppliers, ${backupState.transactions.length} transactions, ${backupState.orders.length} orders.`;
    const warnings=result.summary?.warnings||[];
    showPreview(result.migrated?"Version 2 backup migration":"JSON backup restore",`<p>${escapeHTML(summary)}</p>${warnings.length?`<div class="notice"><strong>Migration warnings</strong><ul>${warnings.map(w=>`<li>${escapeHTML(w)}</li>`).join("")}</ul></div>`:""}<p class="notice">Existing browser data will be replaced only after confirmation.</p>`,"Replace local data",()=>{
      try {state=backupState;persist();backupState=null;$("previewDialog").close();render();notify("Backup restored successfully.");}
      catch(e){notify(e.message,true);}
    });
  }
}
document.addEventListener("click",e=>{
  const nav=e.target.closest("[data-page]");if(nav){currentPage=nav.dataset.page;$("sidebar").classList.remove("open");$("mobileMenu").setAttribute("aria-expanded","false");render();return;}
  const action=e.target.closest("[data-action]");if(action)performAction(action.dataset.action);
  if(e.target.closest("[data-close]"))e.target.closest("dialog").close();
});
document.addEventListener("submit",e=>{
  if(e.target.id!=="entityForm")return;
  e.preventDefault();
  const values=Object.fromEntries(new FormData(e.target).entries());
  e.target.querySelectorAll('input[type="checkbox"]').forEach(x=>values[x.name]=x.checked);
  try{formSubmit(values);$("formDialog").close();}
  catch(error){$("formError").textContent=error.message;}
});
document.addEventListener("input",e=>{
  if(e.target.id==="productSearch"||e.target.id==="productStatus"){
    const q=($("productSearch")?.value||"").toLowerCase().trim(),filter=$("productStatus")?.value||"all";
    const rows=state.products.filter(p=>(filter==="all"||p.status===filter)&&`${p.sku} ${p.name} ${p.category}`.toLowerCase().includes(q)).map(p=>{
      const c=calc(p);return `<tr><td><strong>${escapeHTML(p.sku)}</strong><br>${escapeHTML(p.name)}</td><td>${escapeHTML(p.category)}</td><td>${escapeHTML(supplier(p.supplier)?.name||"")}</td><td>${p.stock} ${escapeHTML(p.unit)}</td><td>${p.reserved}</td><td>${c.available}</td><td>${c.incoming}</td><td>${money(p.stock*p.cost)}</td><td>${statusBadge(p.status==="archived"?"Archived":p.stock===0?"Out":c.reorder?"Reorder":"Healthy")}</td><td>${rowActions([button("Edit",`edit-product:${p.sku}`),button("Stock",`move:${p.sku}`),button(p.status==="archived"?"Restore":"Archive",`archive-product:${p.sku}`)])}</td></tr>`;
    }).join("");$("productTable").innerHTML=table(["SKU / Product","Category","Supplier","On hand","Reserved","Available","Incoming","Value","Status","Actions"],rows,"No products match.");
  }
});
$("fileInput").addEventListener("change",async e=>{
  const file=e.target.files[0],kind=e.target.dataset.kind;e.target.value="";
  try{await handleFile(file,kind);}catch(error){notify(error.message,true);}
});
$("mobileMenu").addEventListener("click",()=>{const open=$("sidebar").classList.toggle("open");$("mobileMenu").setAttribute("aria-expanded",String(open));});
try {
  const loaded=loadState();state=loaded.state;
  if(loaded.seeded)saveState(state);
  if(loaded.migrated) { saveState(state); notify("Version 2 local data migrated and preserved."); }
  render();
} catch(error) {
  $("notice").textContent=`Local inventory data could not be loaded: ${error.message}. Your saved data was not overwritten. Use Data Management to restore a valid backup.`;
  $("notice").classList.remove("hidden");
  state=demoState();render();
}
