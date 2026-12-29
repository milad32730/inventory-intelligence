import test from "node:test";
import assert from "node:assert/strict";
import { demoState, processTransaction, updateSupplierLeadTime, validateState, loadState, STORAGE_KEY, V2_KEY } from "../js/data.js";
import { calculateReplenishment, projectInventory } from "../js/replenishment.js";
import { createOrder, transitionOrder, receiveOrder } from "../js/purchasing.js";
import { demandAnalysis } from "../js/inventory.js";
import { compareScenario } from "../js/scenarios.js";
import { exportCSV, parseCSV, previewCSV, parseBackup } from "../js/import-export.js";

test("central transactions prevent negative stock and preserve reservation balances", () => {
  const s = demoState();
  assert.throws(() => processTransaction(s,{sku:"WH-001",type:"issue",quantity:1}),/negative stock/);
  processTransaction(s,{sku:"RET-001",type:"reservation",quantity:5,reason:"order allocation"});
  assert.equal(s.products.find(p=>p.sku==="RET-001").reserved,5);
  assert.throws(() => processTransaction(s,{sku:"RET-001",type:"issue",quantity:31}),/negative stock/);
  processTransaction(s,{sku:"RET-001",type:"release",quantity:2});
  assert.equal(s.products.find(p=>p.sku==="RET-001").reserved,3);
  assert.equal(validateState(s),true);
});

test("duplicate transaction identifiers are rejected without changing balances", () => {
  const s=demoState(),input={id:"TX-fixed",sku:"RET-001",type:"receipt",quantity:2};
  processTransaction(s,input);
  const stock=s.products[0].stock;
  assert.throws(()=>processTransaction(s,input),/Duplicate transaction ID/);
  assert.equal(s.products[0].stock,stock);
});

test("replenishment includes inbound supply in position, but projection honors delivery date", () => {
  const s=demoState(),p=s.products.find(x=>x.sku==="RET-001");
  s.orders.push({id:"PO-test",supplier:p.supplier,sku:p.sku,quantity:30,received:0,cost:p.cost,orderDate:"2026-01-01",
    expectedDate:"2099-12-31",actualDate:"",status:"ordered",reference:"",notes:""});
  const result=calculateReplenishment(p,s.suppliers[0],s.orders);
  assert.equal(result.incoming,30);
  assert.equal(result.inventoryPosition,result.available+30);
  assert.ok(projectInventory(p,s.orders,20).deliveries[0].day>20);
  assert.equal(projectInventory(p,s.orders,20).timeline.length,21);
});

test("partial and full purchase receipts create ledger entries and reject overreceipt", () => {
  const s=demoState(),p=s.products[0];
  const order=createOrder(s,{sku:p.sku,supplier:p.supplier,quantity:10});
  transitionOrder(s,order.id,"approve");transitionOrder(s,order.id,"order");
  receiveOrder(s,order.id,4);
  assert.equal(order.status,"partially-received");assert.equal(order.quantity-order.received,6);
  assert.equal(s.transactions[0].type,"po-receipt");
  assert.throws(()=>receiveOrder(s,order.id,7),/between 1 and 6/);
  receiveOrder(s,order.id,6);
  assert.equal(order.status,"received");assert.equal(order.received,10);
  assert.equal(validateState(s),true);
});

test("replenishment applies MOQ and order multiple with explainable arithmetic", () => {
  const p={sku:"X",stock:4,reserved:0,demand:2,safety:2,lead:3,review:4,cost:5,moq:5,multiple:4};
  const r=calculateReplenishment(p,{lead:3},[]);
  assert.equal(r.reorderPoint,8);
  assert.equal(r.targetStock,16);
  assert.equal(r.suggested,12);
  assert.match(r.explanation,/reorder point/);
});

test("supplier lead-time updates flow through products inheriting that standard", () => {
  const s=demoState(),p=s.products.find(x=>x.sku==="RET-001");
  p.lead=s.suppliers.find(x=>x.id===p.supplier).lead;
  const before=calculateReplenishment(p,s.suppliers[0],s.orders).reorderPoint;
  const updated=updateSupplierLeadTime(s,"S1",9);
  const after=calculateReplenishment(p,s.suppliers[0],s.orders).reorderPoint;
  assert.equal(updated,1);
  assert.equal(p.lead,9);
  assert.ok(after>before);
});

test("purchase orders retain historical supplier references independently of the current primary supplier", () => {
  const s=demoState(),p=s.products.find(x=>x.sku==="RET-001");
  const order=createOrder(s,{sku:p.sku,supplier:p.supplier,quantity:3});
  p.supplier="S2";
  assert.equal(validateState(s),true);
  assert.equal(s.orders[0].supplier,"S1");
  assert.throws(()=>createOrder(s,{sku:p.sku,supplier:"S1",quantity:1}),/primary supplier/);
  assert.equal(order.status,"draft");
});

test("demand intelligence counts only explicitly recorded demand issues", () => {
  const s=demoState();
  processTransaction(s,{sku:"RET-001",type:"issue",quantity:3,customerDemand:true});
  processTransaction(s,{sku:"RET-001",type:"issue",quantity:9});
  assert.equal(demandAnalysis(s,"RET-001").total,3);
  assert.equal(s.demandHistory.length,1);
});

test("scenario calculations do not mutate inventory or orders", () => {
  const s=demoState(),before=JSON.stringify(s);
  const results=compareScenario(s,{demandIncrease:50,leadIncrease:2,safetyAdjustment:5,deliveryDelay:3,reviewAdjustment:2});
  assert.ok(results.some(x=>x.adjusted.suggested!==x.base.suggested||x.adjusted.reorderPoint!==x.base.reorderPoint));
  assert.equal(JSON.stringify(s),before);
});

test("CSV round trip handles semicolon delimiters and European decimals atomically", () => {
  const s=demoState(),csv=exportCSV(s);
  const rows=parseCSV(csv,s);
  assert.equal(rows[0].cost,8.5);
  const applied=previewCSV(s,rows,"merge");
  assert.equal(applied.updated,s.products.length);
  assert.equal(applied.state.products[0].stock,s.products[0].stock);
  assert.throws(()=>previewCSV(s,[...rows,rows[0]],"add"),/duplicate SKUs|already exists/i);
});

test("v2-shaped backup migrates while invalid v3 backup is rejected", () => {
  const v2={products:[{sku:"OLD-1",name:"Legacy item",category:"Legacy",supplier:"S1",stock:4,reserved:0,cost:2,price:3,demand:1,safety:0,review:7}],
    suppliers:[{id:"S1",name:"Legacy supplier",lead:4}],movements:[{sku:"OLD-1",type:"receive",qty:4,before:0,after:4,reason:"opening"}],orders:[]};
  const migrated=parseBackup(v2);
  assert.equal(migrated.migrated,true);assert.equal(migrated.state.products[0].sku,"OLD-1");
  assert.equal(migrated.state.transactions[0].reference,"");
  assert.deepEqual(migrated.summary.warnings,[]);
  assert.throws(()=>parseBackup({schemaVersion:3,products:[]}),/required collections/);
});

test("v2 reserved balances migrate as active reservation allocations with a warning", () => {
  const v2={products:[{sku:"OLD-R",name:"Reserved item",category:"Legacy",supplier:"S1",stock:10,reserved:3,cost:1,price:2,demand:1,safety:0,review:1}],
    suppliers:[{id:"S1",name:"Legacy supplier",lead:3}],movements:[],orders:[]};
  const result=parseBackup(v2);
  assert.equal(result.state.products[0].reserved,3);
  assert.equal(result.state.reservations.reduce((n,r)=>n+r.quantity,0),3);
  assert.equal(validateState(result.state),true);
  assert.equal(result.summary.warnings.length,1);
});

test("v2 migration preserves historical PO supplier and movement reference after master changes", () => {
  const v2={products:[{sku:"OLD-PO",name:"Legacy item",category:"Legacy",supplier:"S2",stock:8,reserved:0,cost:1,price:2,demand:1,safety:0,review:1}],
    suppliers:[{id:"S1",name:"Original supplier",lead:4},{id:"S2",name:"Current supplier",lead:3}],
    movements:[{sku:"OLD-PO",type:"receive",qty:5,before:0,after:5,reason:"PO-OLD-1"}],
    orders:[{id:"PO-OLD-1",sku:"OLD-PO",supplier:"S1",qty:5,status:"received",cost:1}]};
  const result=parseBackup(v2);
  assert.equal(result.state.orders[0].supplier,"S1");
  assert.equal(result.state.products[0].supplier,"S2");
  assert.equal(result.state.transactions[0].reference,"PO-OLD-1");
});

test("JSON backup and restore preserve complete validated application state", () => {
  const s=demoState();
  processTransaction(s,{sku:"RET-001",type:"reservation",quantity:2,reference:"QA"});
  processTransaction(s,{sku:"RET-001",type:"issue",quantity:1,customerDemand:true});
  const order=createOrder(s,{sku:"RET-001",supplier:"S1",quantity:6});
  transitionOrder(s,order.id,"approve");
  transitionOrder(s,order.id,"order");
  receiveOrder(s,order.id,2);
  s.settings.currency="USD";
  const restored=parseBackup(JSON.parse(JSON.stringify(s)));
  assert.equal(restored.migrated,false);
  assert.deepEqual(restored.state,s);
  assert.equal(validateState(restored.state),true);
});

test("comma-delimited CSV accepts quoted European decimal commas", () => {
  const s=demoState();
  const row=["CSV-EU","European decimal","Quoted fields","Testing","each","North Supply","2,5","4,75","7","0","1","0,5","5","7","1","1","active"]
    .map(v=>`"${v}"`).join(",");
  const imported=parseCSV(`sku,name,description,category,unit,supplier,cost,price,stock,reserved,safety,demand,lead,review,moq,multiple,status\n${row}`,s);
  assert.equal(imported[0].cost,2.5);
  assert.equal(imported[0].price,4.75);
  assert.equal(imported[0].demand,0.5);
});

test("legacy local storage migrates once and leaves the v2 key intact", () => {
  const legacy={products:[{sku:"OLD-2",name:"Legacy item",category:"Legacy",supplier:"S1",stock:2,reserved:0,cost:1,price:2,demand:1,safety:0,review:1}],
    suppliers:[{id:"S1",name:"Legacy supplier",lead:3}],movements:[],orders:[]};
  const values=new Map([[V2_KEY,JSON.stringify(legacy)]]);
  const storage={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value)};
  const migrated=loadState(storage);
  assert.equal(migrated.migrated,true);
  assert.equal(values.has(V2_KEY),true);
  assert.equal(JSON.parse(values.get(STORAGE_KEY)).products[0].sku,"OLD-2");
  assert.equal(loadState(storage).migrated,false);
});
